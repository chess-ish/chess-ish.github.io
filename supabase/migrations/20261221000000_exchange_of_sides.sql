-- The players now exchange armies after every fifth move (RULES.md 3), so a
-- piece's id no longer tells who owns it. A frozen piece is an enemy piece when
-- its first owner differs from the mover after an even number of exchanges, and
-- equals the mover after an odd number. Move m.ply follows floor((m.ply - 1) / 5)
-- exchanges. Otherwise the same as in 20261219210000_multiplayer.sql.
create or replace function private.count_stats(p_game uuid) returns void
language sql set search_path = '' as $$
  with g as (
    select * from public.games where id = p_game
  ), seats as (
    select 'A' as seat, g.seat_a as user_id from g where g.seat_a is not null
    union all select 'B', g.seat_b from g where g.seat_b is not null
  ), events as (
    select case m.ply % 2 when 1 then 'A' else 'B' end as mover,
      ((m.ply - 1) / 5) % 2 = 1 as exchanged, e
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
        where mover = s.seat and e ->> 'type' = 'freezeChanged' and (left(f, 1) = s.seat) = exchanged),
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

-- The engine's repetition key now also names the colour to move, because the
-- same colour moves twice at an exchange. Otherwise as in the multiplayer migration.
create or replace function private.new_game_state(p_sentinel integer) returns jsonb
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
        || 'pppppppprnbqkbnr|w|A|1111|-|-', 1),
    'outcome', null);
$$;
