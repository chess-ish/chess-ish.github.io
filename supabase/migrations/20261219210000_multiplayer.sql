-- Online games, matchmaking and invitations. See docs/ARCHITECTURE.md section 5.
--
-- Only moves need the chess engine, so only moves go through the "game" Edge
-- Function. Everything else is decided here, in one transaction each.
-- Refusals are raised as short codes, which the app turns into text.

create extension if not exists pg_cron;

alter table public.games
  add column seat_a_rating integer,
  add column seat_b_rating integer,
  add column seat_a_delta  integer,     -- rating change, once a rated game has ended
  add column seat_b_delta  integer;

-- ---------- helpers ----------

create function private.me() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

create function private.seat_of(g public.games, p_user uuid) returns text
language sql immutable set search_path = '' as $$
  select case p_user when g.seat_a then 'A' when g.seat_b then 'B' end;
$$;

create function private.other(p_seat text) returns text
language sql immutable set search_path = '' as $$
  select case p_seat when 'A' then 'B' when 'B' then 'A' end;
$$;

-- Time left for a seat at this moment. Only the clock of the seat to move runs.
create function private.time_left(g public.games, p_seat text) returns integer
language sql volatile set search_path = '' as $$
  select greatest(0, case p_seat when 'A' then g.seat_a_ms else g.seat_b_ms end
    - case when g.status = 'active' and g.state ->> 'turn' = p_seat
        then (extract(epoch from clock_timestamp() - g.turn_started_at) * 1000)::bigint
        else 0 end)::integer;
$$;

-- Locks a game the caller plays in, so that everything that changes it takes turns.
create function private.lock_my_game(p_game uuid) returns public.games
language plpgsql set search_path = '' as $$
declare
  g public.games;
begin
  select * into g from public.games
    where id = p_game and private.me() in (seat_a, seat_b) for update;
  if g.id is null then
    raise exception 'game_not_found';
  end if;
  return g;
end $$;

-- What the players are shown. Times are durations, so device clocks do not matter.
create function private.game_json(g public.games) returns jsonb
language sql volatile set search_path = '' as $$
  select jsonb_build_object(
    'id', g.id, 'version', g.version, 'mode', g.mode, 'rated', g.rated,
    'status', g.status, 'reason', g.reason, 'state', g.state,
    'players', jsonb_build_object(
      'A', jsonb_build_object('id', g.seat_a, 'name', g.seat_a_name,
        'rating', g.seat_a_rating, 'delta', g.seat_a_delta),
      'B', jsonb_build_object('id', g.seat_b, 'name', g.seat_b_name,
        'rating', g.seat_b_rating, 'delta', g.seat_b_delta)),
    'clocks', jsonb_build_object('A', private.time_left(g, 'A'), 'B', private.time_left(g, 'B')),
    'drawOfferBy', private.seat_of(g, g.draw_offer_by));
$$;

create function private.move_json(m public.game_moves) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'ply', m.ply, 'move', m.move, 'events', m.events, 'notation', m.notation);
$$;

-- Realtime only speeds things up. Browsers notice lost messages by the version.
create function private.notify_game(p_game uuid, p_ply integer default null) returns void
language plpgsql set search_path = '' as $$
declare
  g public.games;
  m public.game_moves;
begin
  select * into g from public.games where id = p_game;
  select * into m from public.game_moves where game_id = p_game and ply = p_ply;
  perform realtime.send(
    private.game_json(g) || case when m.ply is null then '{}'
      else jsonb_build_object('move', private.move_json(m)) end,
    'game', 'game:' || p_game, true);
end $$;

-- Tells a player that their invitations or games have changed.
create function private.notify_user(p_user uuid) returns void
language sql set search_path = '' as $$
  select realtime.send('{}', 'lobby', 'user:' || p_user, true) where p_user is not null;
$$;

-- ---------- starting a game ----------

-- The same position as createGame() in the engine. A test compares the two.
create function private.new_game_state(p_sentinel integer) returns jsonb
language sql immutable set search_path = '' as $$
  with squares as (
    select s, s % 8 as file, s / 8 as rank,
      (array['rook','knight','bishop','queen','king','bishop','knight','rook'])[s % 8 + 1] as back
    from generate_series(0, 63) s
  ), pieces as (
    select s, file,
      case when rank in (0, 7) then back when rank in (1, 6) then 'pawn' end as type,
      case when rank < 2 then 'A' else 'B' end as owner
    from squares
  )
  select jsonb_build_object(
    'schema', 1,
    'board', (select jsonb_agg(case
        when s = p_sentinel then '"sentinel"'::jsonb
        when type is null then 'null'::jsonb
        else jsonb_build_object(
          'id', owner || '-' || type || '-' || substr('abcdefgh', file + 1, 1),
          'type', type, 'owner', owner,
          'color', case owner when 'A' then 'white' else 'black' end)
      end order by s) from pieces),
    'seats', '{"white": "A", "black": "B"}'::jsonb,
    'turn', 'A',
    'ply', 0,
    'castling', '{"A": {"short": true, "long": true}, "B": {"short": true, "long": true}}'::jsonb,
    'enPassant', null,
    'halfmoveClock', 0,
    'sentinelActive', false,
    'disabled', null,
    'captured', '[]'::jsonb,
    'repetition', jsonb_build_object(
      'RNBQKBNRPPPPPPPP' || overlay(repeat('.', 32) placing '+' from p_sentinel - 15)
        || 'pppppppprnbqkbnr|A|1111|-|-', 1),
    'outcome', null);
$$;

-- Colours and the Sentinel's square are drawn from secure random bytes.
create function private.create_game(p_one uuid, p_two uuid, p_mode public.game_mode) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_random bytea := uuid_send(gen_random_uuid());
  v_swap boolean := get_byte(v_random, 0) % 2 = 1;
  a public.profiles;
  b public.profiles;
  v_id uuid;
begin
  select * into strict a from public.profiles where id = case when v_swap then p_two else p_one end;
  select * into strict b from public.profiles where id = case when v_swap then p_one else p_two end;
  insert into public.games (mode, rated, seat_a, seat_b, seat_a_name, seat_b_name,
      seat_a_rating, seat_b_rating, state, engine_version, initial_ms, increment_ms, seat_a_ms, seat_b_ms)
    values (p_mode, p_mode = 'random', a.id, b.id, a.username, b.username, a.rating, b.rating,
      private.new_game_state((array[27, 28, 35, 36])[get_byte(v_random, 1) % 4 + 1]),
      '1', 600000, 5000, 600000, 600000)
    returning id into v_id;
  delete from public.matchmaking_queue where user_id in (p_one, p_two);
  perform private.notify_user(p_one);
  perform private.notify_user(p_two);
  return v_id;
end $$;

-- ---------- ending a game ----------

create function private.elo_change(p_own integer, p_other integer, p_score numeric, p_games integer)
returns integer
language sql immutable set search_path = '' as $$
  select round(case when p_games < 30 then 40 else 20 end
    * (p_score - 1 / (1 + power(10::numeric, (p_other - p_own) / 400.0))))::integer;
$$;

-- The caller holds the lock on the game. p_winner is null for a draw.
-- Games that end before both players have moved are void and count for nothing.
create function private.end_game(p_game uuid, p_winner text, p_reason text) returns void
language plpgsql set search_path = '' as $$
declare
  g public.games;
  a public.profiles;
  b public.profiles;
  v_score numeric := case p_winner when 'A' then 1 when 'B' then 0 else 0.5 end;
  v_delta_a integer;
  v_delta_b integer;
begin
  select * into strict g from public.games where id = p_game;
  if g.status <> 'active' then
    raise exception 'game_over';
  end if;

  if g.ply < 2 then
    update public.games set status = 'aborted', reason = 'aborted', finished_at = now(),
        version = version + 1, draw_offer_by = null,
        seat_a_ms = private.time_left(g, 'A'), seat_b_ms = private.time_left(g, 'B')
      where id = p_game;
  else
    if g.rated then
      -- Always in the same order, so two games ending together cannot deadlock.
      perform 1 from public.profiles where id in (g.seat_a, g.seat_b) order by id for update;
      select * into a from public.profiles where id = g.seat_a;
      select * into b from public.profiles where id = g.seat_b;
      if a.id is not null and b.id is not null then
        v_delta_a := greatest(100, least(4000, a.rating
          + private.elo_change(a.rating, b.rating, v_score, a.rated_games))) - a.rating;
        v_delta_b := greatest(100, least(4000, b.rating
          + private.elo_change(b.rating, a.rating, 1 - v_score, b.rated_games))) - b.rating;
        update public.profiles set rating = rating + v_delta_a, rated_games = rated_games + 1 where id = a.id;
        update public.profiles set rating = rating + v_delta_b, rated_games = rated_games + 1 where id = b.id;
      end if;
    end if;
    update public.games set status = 'finished', finished_at = now(), version = version + 1,
        result = (case p_winner when 'A' then 'seat_a' when 'B' then 'seat_b' else 'draw' end)::public.game_result,
        reason = p_reason::public.end_reason, draw_offer_by = null,
        seat_a_ms = private.time_left(g, 'A'), seat_b_ms = private.time_left(g, 'B'),
        seat_a_delta = v_delta_a, seat_b_delta = v_delta_b,
        state = jsonb_set(state, '{outcome}', jsonb_build_object('winner', p_winner, 'reason', p_reason))
      where id = p_game;
    perform private.count_stats(p_game);
  end if;
  perform private.notify_user(g.seat_a);
  perform private.notify_user(g.seat_b);
end $$;

-- Adds a finished game to both players' statistics. pieces_frozen counts enemy
-- pieces frozen by one's own moves, pieces_disabled one's own disabled pieces.
create function private.count_stats(p_game uuid) returns void
language sql set search_path = '' as $$
  with g as (
    select * from public.games where id = p_game
  ), seats as (
    select 'A' as seat, g.seat_a as user_id from g where g.seat_a is not null
    union all select 'B', g.seat_b from g where g.seat_b is not null
  ), events as (
    select case m.ply % 2 when 1 then 'A' else 'B' end as mover, e
    from public.game_moves m, jsonb_array_elements(m.events) e where m.game_id = p_game
  )
  insert into public.player_stats as p (user_id, mode, wins, losses, draws,
      total_duration_ms, sentinel_moves, pieces_frozen, pieces_disabled)
    select s.user_id, g.mode::text,
      (g.state #>> '{outcome,winner}' is not distinct from s.seat)::integer,
      (g.state #>> '{outcome,winner}' is not distinct from private.other(s.seat))::integer,
      (g.result = 'draw')::integer,
      (extract(epoch from g.finished_at - g.created_at) * 1000)::bigint,
      (select count(*) from events where mover = s.seat
        and e ->> 'type' = 'moved' and e ->> 'piece' = 'sentinel'),
      (select count(*) from events, jsonb_array_elements_text(e -> 'frozen') f
        where mover = s.seat and e ->> 'type' = 'freezeChanged' and left(f, 1) <> s.seat),
      (select count(*) from events where e ->> 'type' = 'disabled' and e ->> 'owner' = s.seat)
    from seats s, g
  on conflict (user_id, mode) do update set
    wins = p.wins + excluded.wins, losses = p.losses + excluded.losses,
    draws = p.draws + excluded.draws,
    total_duration_ms = p.total_duration_ms + excluded.total_duration_ms,
    sentinel_moves = p.sentinel_moves + excluded.sentinel_moves,
    pieces_frozen = p.pieces_frozen + excluded.pieces_frozen,
    pieces_disabled = p.pieces_disabled + excluded.pieces_disabled;
$$;

-- Ends the game if the seat to move has no time left. As timeOut() in the engine:
-- a win for the opponent, or a draw if the opponent has only a king.
create function private.end_if_out_of_time(g public.games) returns boolean
language plpgsql set search_path = '' as $$
declare
  v_opponent text := private.other(g.state ->> 'turn');
begin
  if g.status <> 'active' or private.time_left(g, g.state ->> 'turn') > 0 then
    return false;
  end if;
  perform private.end_game(g.id, case when exists (
      select 1 from jsonb_array_elements(g.state -> 'board') p
      where p ->> 'owner' = v_opponent and p ->> 'type' <> 'king') then v_opponent end, 'timeout');
  return true;
end $$;

-- ---------- moves (trusted backend only) ----------

-- The Edge Function has checked the move against the position after p_ply moves.
-- If that is no longer the current position, nothing is written.
create function public.commit_move(
  p_game uuid, p_user uuid, p_ply integer, p_client_move_id uuid,
  p_move jsonb, p_events jsonb, p_notation text, p_state jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g public.games;
  v_seat text;
  v_left integer;
  v_error text;
begin
  select * into g from public.games where id = p_game for update;
  v_seat := private.seat_of(g, p_user);
  if v_seat is null then
    raise exception 'game_not_found';
  end if;

  if exists (select 1 from public.game_moves
      where game_id = p_game and client_move_id = p_client_move_id) then
    v_error := null;   -- a repeated request: the move has already been made
  elsif g.status <> 'active' then
    v_error := 'game_over';
  elsif g.ply <> p_ply then
    v_error := 'out_of_date';
  elsif g.state ->> 'turn' <> v_seat then
    v_error := 'not_your_turn';
  elsif private.end_if_out_of_time(g) then
    perform private.notify_game(p_game);
    v_error := 'out_of_time';
  else
    v_left := private.time_left(g, v_seat);
    insert into public.game_moves (game_id, ply, client_move_id, move, events, notation, spent_ms)
      values (p_game, p_ply + 1, p_client_move_id, p_move, p_events, p_notation,
        case v_seat when 'A' then g.seat_a_ms else g.seat_b_ms end - v_left);
    update public.games set
        state = p_state, ply = p_ply + 1, version = version + 1, turn_started_at = clock_timestamp(),
        seat_a_ms = case v_seat when 'A' then v_left + increment_ms else seat_a_ms end,
        seat_b_ms = case v_seat when 'B' then v_left + increment_ms else seat_b_ms end,
        seat_a_seen = case v_seat when 'A' then now() else seat_a_seen end,
        seat_b_seen = case v_seat when 'B' then now() else seat_b_seen end,
        -- Moving instead of answering declines the opponent's offer.
        draw_offer_by = case when draw_offer_by = p_user then draw_offer_by end
      where id = p_game;
    if p_state -> 'outcome' <> 'null' then
      perform private.end_game(p_game, p_state #>> '{outcome,winner}', p_state #>> '{outcome,reason}');
    end if;
    perform private.notify_game(p_game, p_ply + 1);
  end if;

  select * into g from public.games where id = p_game;
  return jsonb_build_object('error', v_error, 'game', private.game_json(g) || coalesce((
    select jsonb_build_object('move', private.move_json(m)) from public.game_moves m
    where m.game_id = p_game and m.ply = g.ply), '{}'));
end $$;

-- ---------- during a game ----------

create function public.get_game(p_game uuid) returns jsonb
language sql volatile security definer set search_path = '' as $$
  select private.game_json(g) || jsonb_build_object('moves', coalesce((
    select jsonb_agg(private.move_json(m) order by m.ply)
    from public.game_moves m where m.game_id = g.id), '[]'))
  from public.games g where g.id = p_game and private.me() in (g.seat_a, g.seat_b);
$$;

-- Every open game screen calls this every few seconds. It shows the opponent that
-- the player is there, ends the game when time runs out, and reveals by the
-- version whether the browser has missed anything.
create function public.game_heartbeat(p_game uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g public.games := private.lock_my_game(p_game);
  v_seat text := private.seat_of(g, private.me());
begin
  if g.status = 'active' then
    update public.games set
        seat_a_seen = case v_seat when 'A' then now() else seat_a_seen end,
        seat_b_seen = case v_seat when 'B' then now() else seat_b_seen end
      where id = p_game returning * into g;
    if private.end_if_out_of_time(g) then
      perform private.notify_game(p_game);
      select * into g from public.games where id = p_game;
    end if;
  end if;
  return jsonb_build_object('version', g.version, 'opponentAwayMs',
    (extract(epoch from now() - case v_seat when 'A' then g.seat_b_seen else g.seat_a_seen end) * 1000)::bigint);
end $$;

create function public.resign_game(p_game uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  g public.games := private.lock_my_game(p_game);
begin
  if not private.end_if_out_of_time(g) then
    perform private.end_game(p_game, private.other(private.seat_of(g, private.me())), 'resignation');
  end if;
  perform private.notify_game(p_game);
end $$;

-- Offers a draw, or accepts the opponent's offer.
create function public.offer_draw(p_game uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  g public.games := private.lock_my_game(p_game);
begin
  if g.status <> 'active' then
    raise exception 'game_over';
  elsif private.end_if_out_of_time(g) then
    null;
  elsif g.draw_offer_by <> private.me() then
    perform private.end_game(p_game, null, 'agreement');
  elsif g.draw_offer_by is null then
    if g.ply < 2 then
      raise exception 'too_early';
    end if;
    if not public.consume_rate_limit('draw:' || p_game || ':' || private.me(), 3, 300) then
      raise exception 'too_many_attempts';
    end if;
    update public.games set draw_offer_by = private.me(), version = version + 1 where id = p_game;
  end if;
  perform private.notify_game(p_game);
end $$;

create function public.decline_draw(p_game uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  g public.games := private.lock_my_game(p_game);
begin
  if g.draw_offer_by <> private.me() then
    update public.games set draw_offer_by = null, version = version + 1 where id = p_game;
    perform private.notify_game(p_game);
  end if;
end $$;

-- Browsers slow down hidden tabs to about one request a minute, so a player
-- counts as gone only after 90 seconds.
create function public.claim_abandoned(p_game uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  g public.games := private.lock_my_game(p_game);
  v_seat text := private.seat_of(g, private.me());
begin
  if not private.end_if_out_of_time(g) then
    if (case v_seat when 'A' then g.seat_b_seen else g.seat_a_seen end) > now() - interval '90 seconds' then
      raise exception 'opponent_present';
    end if;
    perform private.end_game(p_game, v_seat, 'abandonment');
  end if;
  perform private.notify_game(p_game);
end $$;

-- ---------- matchmaking ----------

-- Joins the queue, or stays in it: call it every few seconds while waiting.
-- Returns the id of the game once there is one, and null until then. A player has
-- one random game at a time, so this also leads back to an unfinished one.
create function public.find_match() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.me();
  v_game uuid;
  v_own public.matchmaking_queue;
  v_opponent uuid;
begin
  -- One at a time. Otherwise two players could pick each other, or a third, at once.
  perform pg_advisory_xact_lock(hashtext('chess-ish matchmaking'));

  select id into v_game from public.games
    where status = 'active' and mode = 'random' and v_me in (seat_a, seat_b) limit 1;
  if v_game is not null then
    return v_game;
  end if;

  delete from public.matchmaking_queue where heartbeat_at < now() - interval '15 seconds';
  insert into public.matchmaking_queue as q (user_id, rating)
    select id, rating from public.profiles where id = v_me
    on conflict (user_id) do update set heartbeat_at = now()
    returning * into v_own;

  -- The accepted rating gap grows with the longer of the two waits: 100 at first,
  -- 10 more each second, and anyone after a minute.
  select q.user_id into v_opponent from public.matchmaking_queue q,
    lateral (select extract(epoch from now() - least(q.joined_at, v_own.joined_at)) as waited) w
    where q.user_id <> v_me
      and (w.waited >= 60 or abs(q.rating - v_own.rating) <= 100 + 10 * w.waited)
    order by abs(q.rating - v_own.rating), q.joined_at
    limit 1;
  if v_opponent is null then
    return null;
  end if;
  return private.create_game(v_me, v_opponent, 'random');
end $$;

-- Returns the game if one was found just before the player cancelled.
create function public.leave_queue() returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('chess-ish matchmaking'));
  delete from public.matchmaking_queue where user_id = private.me();
  return (select id from public.games
    where status = 'active' and mode = 'random' and private.me() in (seat_a, seat_b) limit 1);
end $$;

-- ---------- invitations ----------

create function public.send_invitation(p_username text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.me();
  v_to uuid;
  v_id uuid;
begin
  -- Counts only invitations that are sent: a refusal below undoes the count.
  if not public.consume_rate_limit('invite:' || v_me, 20, 600) then
    raise exception 'too_many_attempts';
  end if;
  select id into v_to from public.profiles where lower(username) = lower(p_username);
  if v_to is null then
    raise exception 'player_not_found';
  elsif v_to = v_me then
    raise exception 'cannot_invite_yourself';
  end if;
  update public.game_invitations set status = 'expired'
    where status = 'pending' and expires_at < now() and v_me in (from_user, to_user);
  if exists (select 1 from public.game_invitations
      where from_user = v_to and to_user = v_me and status = 'pending') then
    raise exception 'already_invited_you';
  end if;
  insert into public.game_invitations (from_user, to_user) values (v_me, v_to)
    on conflict (from_user, to_user) where status = 'pending' do nothing returning id into v_id;
  if v_id is null then
    raise exception 'already_invited';
  end if;
  perform private.notify_user(v_to);
  return v_id;
end $$;

-- Returns the new game's id if the invitation was accepted.
create function public.respond_invitation(p_invitation uuid, p_accept boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  i public.game_invitations;
  v_game uuid;
begin
  select * into i from public.game_invitations
    where id = p_invitation and to_user = private.me() for update;
  if i.id is null or i.status not in ('pending', 'accepted') or
      (i.status = 'pending' and i.expires_at < now()) then
    raise exception 'invitation_gone';
  elsif i.status = 'accepted' then
    return i.game_id;   -- a repeated request
  end if;
  if p_accept then
    v_game := private.create_game(i.from_user, i.to_user, 'friend');
  end if;
  update public.game_invitations set game_id = v_game,
      status = (case when p_accept then 'accepted' else 'declined' end)::public.request_status
    where id = i.id;
  perform private.notify_user(i.from_user);
  return v_game;
end $$;

create function public.cancel_invitation(p_invitation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_to uuid;
begin
  update public.game_invitations set status = 'cancelled'
    where id = p_invitation and from_user = private.me() and status = 'pending'
    returning to_user into v_to;
  if v_to is null then
    raise exception 'invitation_gone';
  end if;
  perform private.notify_user(v_to);
end $$;

-- Open games and invitations of the caller.
create function public.get_lobby() returns jsonb
language sql volatile security definer set search_path = '' as $$
  select jsonb_build_object(
    'games', coalesce((select jsonb_agg(jsonb_build_object(
        'id', g.id, 'mode', g.mode,
        'opponent', case me when g.seat_a then g.seat_b_name else g.seat_a_name end,
        'yourTurn', g.state ->> 'turn' = private.seat_of(g, me)) order by g.created_at desc)
      from public.games g where g.status = 'active' and me in (g.seat_a, g.seat_b)), '[]'),
    'received', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'player', p.username)
        order by i.created_at)
      from public.game_invitations i join public.profiles p on p.id = i.from_user
      where i.to_user = me and i.status = 'pending' and i.expires_at > now()), '[]'),
    'sent', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'player', p.username)
        order by i.created_at)
      from public.game_invitations i join public.profiles p on p.id = i.to_user
      where i.from_user = me and i.status = 'pending' and i.expires_at > now()), '[]'))
  from (select private.me() as me) caller;
$$;

-- ---------- housekeeping ----------

-- Ends games whose time ran out while nobody was looking.
create function private.sweep() returns void
language plpgsql set search_path = '' as $$
declare
  g public.games;
begin
  for g in select * from public.games
    where status = 'active'
      and turn_started_at < now() - make_interval(secs => least(seat_a_ms, seat_b_ms) / 1000.0)
    for update skip locked
  loop
    if private.end_if_out_of_time(g) then
      perform private.notify_game(g.id);
    end if;
  end loop;
  update public.game_invitations set status = 'expired' where status = 'pending' and expires_at < now();
  delete from public.matchmaking_queue where heartbeat_at < now() - interval '15 seconds';
end $$;

select cron.schedule('chess-ish sweep', '* * * * *', 'select private.sweep()');

-- ---------- privileges ----------

-- Functions are executable by everyone unless revoked.
revoke execute on all functions in schema private from public, anon, authenticated;
do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('commit_move', 'get_game', 'game_heartbeat', 'resign_game', 'offer_draw',
      'decline_draw', 'claim_abandoned', 'find_match', 'leave_queue', 'send_invitation',
      'respond_invitation', 'cancel_invitation', 'get_lobby')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to %s', f,
      case when f::text like '%commit_move%' then 'service_role' else 'authenticated' end);
  end loop;
end $$;
