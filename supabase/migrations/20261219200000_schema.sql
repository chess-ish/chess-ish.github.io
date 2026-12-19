-- Tables, privileges and row level security. Design notes: docs/ARCHITECTURE.md.
--
-- Principle: browsers read through RLS and write almost nothing directly.
-- Game, friend and matchmaking writes go through RPCs or Edge Functions.

create schema if not exists private;   -- not exposed through the Data API
revoke all on schema private from public, anon, authenticated;

create type public.game_mode     as enum ('random', 'friend');
create type public.game_status   as enum ('active', 'finished', 'aborted');
create type public.game_result   as enum ('seat_a', 'seat_b', 'draw');
create type public.end_reason    as enum (
  'checkmate', 'stalemate', 'dead_position', 'fifty_move', 'repetition',
  'agreement', 'resignation', 'timeout', 'abandonment', 'aborted');
create type public.request_status as enum
  ('pending', 'accepted', 'declined', 'cancelled', 'expired');
create type public.bot_level     as enum ('easy', 'medium', 'hard', 'expert');

-- ---------- identity (private) ----------

-- One row per username/password account. id is the OIDC "sub" claim.
create table private.accounts (
  id             uuid primary key default gen_random_uuid(),
  username       text not null check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  password_hash  text not null,              -- Argon2id, encoded with its parameters
  user_id        uuid unique references auth.users (id) on delete cascade,
  created_at     timestamptz not null default now(),
  password_changed_at timestamptz not null default now()
);
create unique index accounts_username_key on private.accounts (lower(username));

-- One-time recovery codes: password reset without email.
create table private.recovery_codes (
  id          bigint generated always as identity primary key,
  account_id  uuid not null references private.accounts (id) on delete cascade,
  code_hash   text not null,
  used_at     timestamptz
);
create index recovery_codes_account_idx on private.recovery_codes (account_id);

-- Throttles login, registration and recovery. key is a hash, never a raw IP.
create table private.rate_limits (
  key           text not null,
  window_start  timestamptz not null,
  hits          integer not null default 1,
  primary key (key, window_start)
);

-- ---------- profiles ----------

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  username    text not null check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  avatar      text not null default 'pawn' check (avatar in
    ('pawn', 'knight', 'bishop', 'rook', 'queen', 'king', 'sentinel')),
  rating      integer not null default 1200 check (rating between 100 and 4000),
  rated_games integer not null default 0 check (rated_games >= 0),
  created_at  timestamptz not null default now()
);
create unique index profiles_username_key on public.profiles (lower(username));
create index profiles_username_prefix on public.profiles (lower(username) text_pattern_ops);

create table public.user_settings (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  settings    jsonb not null default '{}' check (pg_column_size(settings) < 8192),
  tutorial    jsonb not null default '{}' check (pg_column_size(tutorial) < 8192),
  updated_at  timestamptz not null default now()
);

-- Separate from profiles so only friends can read it.
create table public.user_activity (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  last_seen  timestamptz not null default now()
);

-- ---------- friends ----------

create table public.friend_requests (
  id            uuid primary key default gen_random_uuid(),
  from_user     uuid not null references public.profiles (id) on delete cascade,
  to_user       uuid not null references public.profiles (id) on delete cascade,
  status        public.request_status not null default 'pending',
  created_at    timestamptz not null default now(),
  responded_at  timestamptz,
  check (from_user <> to_user)
);
-- One open request per pair, whichever direction it was sent.
create unique index friend_requests_one_pending on public.friend_requests
  (least(from_user, to_user), greatest(from_user, to_user)) where status = 'pending';
create index friend_requests_to_idx on public.friend_requests (to_user) where status = 'pending';

-- One row per pair, smaller id first.
create table public.friendships (
  user_low    uuid not null references public.profiles (id) on delete cascade,
  user_high   uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_low, user_high),
  check (user_low < user_high)
);
create index friendships_high_idx on public.friendships (user_high);

-- ---------- online games ----------

create table public.games (
  id               uuid primary key default gen_random_uuid(),
  mode             public.game_mode not null,
  rated            boolean not null,
  -- Seats are people and never change. Colours live in state and change on rotation.
  seat_a           uuid references public.profiles (id) on delete set null,
  seat_b           uuid references public.profiles (id) on delete set null,
  seat_a_name      text not null,
  seat_b_name      text not null,
  state            jsonb not null,            -- serialized GameState
  engine_version   text not null,
  version          integer not null default 0, -- +1 on every write; optimistic lock
  ply              integer not null default 0 check (ply >= 0),
  status           public.game_status not null default 'active',
  result           public.game_result,
  reason           public.end_reason,
  draw_offer_by    uuid,
  initial_ms       integer not null check (initial_ms > 0),
  increment_ms     integer not null check (increment_ms >= 0),
  seat_a_ms        integer not null,
  seat_b_ms        integer not null,
  turn_started_at  timestamptz not null default now(),
  seat_a_seen      timestamptz not null default now(),
  seat_b_seen      timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  finished_at      timestamptz,
  check (seat_a <> seat_b),
  check ((status = 'active') = (finished_at is null)),
  check ((status = 'finished') = (result is not null))
);
create index games_seat_a_idx on public.games (seat_a, created_at desc);
create index games_seat_b_idx on public.games (seat_b, created_at desc);
create index games_active_idx on public.games (turn_started_at) where status = 'active';

-- Append-only log. The primary key stops two moves claiming the same ply.
create table public.game_moves (
  game_id         uuid not null references public.games (id) on delete cascade,
  ply             integer not null check (ply > 0),
  client_move_id  uuid not null,              -- makes retries harmless
  move            jsonb not null,             -- {from,to,promotion?}
  events          jsonb not null,             -- rotation, disable outcome, etc.
  notation        text not null,
  spent_ms        integer not null check (spent_ms >= 0),
  created_at      timestamptz not null default now(),
  primary key (game_id, ply),
  unique (game_id, client_move_id)
);

create table public.game_invitations (
  id           uuid primary key default gen_random_uuid(),
  from_user    uuid not null references public.profiles (id) on delete cascade,
  to_user      uuid not null references public.profiles (id) on delete cascade,
  status       public.request_status not null default 'pending',
  game_id      uuid references public.games (id) on delete set null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '10 minutes',
  check (from_user <> to_user)
);
create unique index game_invitations_one_pending
  on public.game_invitations (from_user, to_user) where status = 'pending';
create index game_invitations_to_idx on public.game_invitations (to_user) where status = 'pending';

create table public.matchmaking_queue (
  user_id       uuid primary key references public.profiles (id) on delete cascade,
  rating        integer not null,
  joined_at     timestamptz not null default now(),
  heartbeat_at  timestamptz not null default now()
);
create index matchmaking_rating_idx on public.matchmaking_queue (rating, joined_at);

-- ---------- bot games and statistics ----------

-- Played in the browser, replayed by the server for legality before saving.
create table public.bot_games (
  id           uuid primary key,               -- client-generated; makes retries harmless
  user_id      uuid not null references public.profiles (id) on delete cascade,
  level        public.bot_level not null,
  user_seat    char(1) not null check (user_seat in ('a', 'b')),
  result       public.game_result not null,
  reason       public.end_reason not null,
  record       jsonb not null,                 -- start, moves, random outcomes
  ply          integer not null check (ply >= 0),
  duration_ms  integer not null check (duration_ms >= 0),
  created_at   timestamptz not null default now()
);
create index bot_games_user_idx on public.bot_games (user_id, created_at desc);

-- One row per player and mode, updated in the transaction that ends a game.
create table public.player_stats (
  user_id            uuid not null references public.profiles (id) on delete cascade,
  mode               text not null check (mode in ('random', 'friend', 'bot')),
  wins               integer not null default 0,
  losses             integer not null default 0,
  draws              integer not null default 0,
  total_duration_ms  bigint  not null default 0,
  sentinel_moves     integer not null default 0,
  pieces_frozen      integer not null default 0,
  pieces_disabled    integer not null default 0,
  primary key (user_id, mode)
);

-- ---------- row level security ----------

alter table private.accounts         enable row level security;
alter table private.recovery_codes   enable row level security;
alter table private.rate_limits      enable row level security;
alter table public.profiles          enable row level security;
alter table public.user_settings     enable row level security;
alter table public.user_activity     enable row level security;
alter table public.friend_requests   enable row level security;
alter table public.friendships       enable row level security;
alter table public.games             enable row level security;
alter table public.game_moves        enable row level security;
alter table public.game_invitations  enable row level security;
alter table public.matchmaking_queue enable row level security;
alter table public.bot_games         enable row level security;
alter table public.player_stats      enable row level security;

-- Start from nothing, then grant exactly what the browser needs.
revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.user_settings, public.user_activity,
  public.friend_requests, public.friendships, public.games, public.game_moves,
  public.game_invitations, public.matchmaking_queue, public.bot_games,
  public.player_stats to authenticated;
grant update (avatar) on public.profiles to authenticated;
grant insert (user_id, settings, tutorial), update (settings, tutorial, updated_at)
  on public.user_settings to authenticated;
-- The trusted backend role used by Edge Functions.
grant all on all tables in schema public to service_role;
grant usage on schema private to service_role;
grant all on all tables in schema private to service_role;

-- Usernames, avatars and ratings are visible to signed-in players.
create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy stats_read on public.player_stats for select to authenticated using (true);

create policy settings_own on public.user_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy friendships_read_own on public.friendships for select to authenticated
  using ((select auth.uid()) in (user_low, user_high));
create policy friend_requests_read_own on public.friend_requests for select to authenticated
  using ((select auth.uid()) in (from_user, to_user));

create policy activity_read_friends on public.user_activity for select to authenticated
  using (user_id = (select auth.uid()) or exists (
    select 1 from public.friendships f
    where f.user_low  = least(user_activity.user_id, (select auth.uid()))
      and f.user_high = greatest(user_activity.user_id, (select auth.uid()))));

create policy games_read_players on public.games for select to authenticated
  using ((select auth.uid()) in (seat_a, seat_b));
create policy moves_read_players on public.game_moves for select to authenticated
  using (exists (select 1 from public.games g
    where g.id = game_moves.game_id and (select auth.uid()) in (g.seat_a, g.seat_b)));

create policy invitations_read_own on public.game_invitations for select to authenticated
  using ((select auth.uid()) in (from_user, to_user));
create policy queue_read_own on public.matchmaking_queue for select to authenticated
  using (user_id = (select auth.uid()));
create policy bot_games_read_own on public.bot_games for select to authenticated
  using (user_id = (select auth.uid()));

-- Realtime: server messages arrive on private topics "game:<uuid>" and "user:<uuid>".
-- There is no insert policy, so browsers cannot send messages or forge moves.
create policy realtime_read on realtime.messages for select to authenticated
  using (
    realtime.topic() = 'user:' || (select auth.uid())::text
    or exists (select 1 from public.games g
      where realtime.topic() = 'game:' || g.id::text
        and (select auth.uid()) in (g.seat_a, g.seat_b)));
