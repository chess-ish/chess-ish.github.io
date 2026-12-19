-- Game history and profiles. Statistics were counted when each game ended
-- (private.count_stats and save_bot_game); these functions only read.

-- A player's public profile, or the caller's own without a name. Null if unknown.
create function public.get_profile(p_username text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'username', p.username, 'avatar', p.avatar, 'rating', p.rating,
    'ratedGames', p.rated_games, 'memberSince', p.created_at,
    'stats', coalesce((select jsonb_agg(jsonb_build_object(
        'mode', s.mode, 'wins', s.wins, 'losses', s.losses, 'draws', s.draws,
        'durationMs', s.total_duration_ms, 'sentinelMoves', s.sentinel_moves,
        'piecesFrozen', s.pieces_frozen, 'piecesDisabled', s.pieces_disabled) order by s.mode)
      from public.player_stats s where s.user_id = p.id), '[]'))
  from (select private.me() as me) caller
  join public.profiles p on case when p_username is null then p.id = caller.me
    else lower(p.username) = lower(trim(p_username)) end;
$$;

-- The caller's finished games, newest first, 20 at a time. The next page starts
-- after the last game of the previous one, so new games never shift it.
create function public.get_history(p_before timestamptz default null, p_before_id uuid default null)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with caller as materialized (select private.me() as me), mine as (
    select g.id, g.mode::text as mode, private.seat_of(g, c.me) as seat,
      case c.me when g.seat_a then g.seat_b_name else g.seat_a_name end as opponent,
      null::text as level, g.result, g.reason, g.ply,
      (extract(epoch from g.finished_at - g.created_at) * 1000)::bigint as duration_ms,
      g.finished_at as ended_at,
      case c.me when g.seat_a then g.seat_a_delta else g.seat_b_delta end as delta
    from caller c join public.games g on c.me in (g.seat_a, g.seat_b)
    where g.status = 'finished'
    union all
    select b.id, 'bot', upper(b.user_seat), null, b.level::text, b.result, b.reason, b.ply,
      b.duration_ms, b.created_at, null
    from caller c join public.bot_games b on b.user_id = c.me
  ), page as (
    select * from mine
    where p_before is null or (ended_at, id) < (p_before, p_before_id)
    order by ended_at desc, id desc limit 20
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'mode', mode, 'seat', seat, 'opponent', opponent, 'level', level,
    'result', case when result = 'draw' then 'draw'
      when result::text = 'seat_' || lower(seat) then 'win' else 'loss' end,
    'reason', reason, 'ply', ply, 'durationMs', duration_ms, 'endedAt', ended_at, 'delta', delta)
    order by ended_at desc, id desc), '[]')
  from page;
$$;

-- ---------- privileges ----------

do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('get_profile', 'get_history')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
