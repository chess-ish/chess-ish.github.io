-- Saving finished games against the bot. Only the "bot-game" Edge Function may
-- call this, after replaying the game with the engine.

-- Returns null on success or the code of a refusal. Saving the same game twice
-- is harmless, so the browser may repeat a request whose answer was lost.
create function public.save_bot_game(
  p_id uuid, p_user uuid, p_level public.bot_level, p_seat text, p_winner text,
  p_reason public.end_reason, p_record jsonb, p_ply integer, p_duration_ms integer,
  p_sentinel_moves integer, p_pieces_frozen integer, p_pieces_disabled integer
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid;
begin
  -- One game per player at a time, so that the limit below cannot be raced.
  perform 1 from public.profiles where id = p_user for update;

  select user_id into v_owner from public.bot_games where id = p_id;
  if found then
    return case when v_owner = p_user then null else 'invalid_request' end;
  end if;
  if (select count(*) from public.bot_games
      where user_id = p_user and created_at > now() - interval '1 day') >= 100 then
    return 'too_many_attempts';
  end if;

  insert into public.bot_games (id, user_id, level, user_seat, result, reason, record, ply, duration_ms)
    values (p_id, p_user, p_level, lower(p_seat),
      case p_winner when 'A' then 'seat_a' when 'B' then 'seat_b' else 'draw' end::public.game_result,
      p_reason, p_record, p_ply, p_duration_ms);

  insert into public.player_stats as p (user_id, mode, wins, losses, draws,
      total_duration_ms, sentinel_moves, pieces_frozen, pieces_disabled)
    values (p_user, 'bot', (p_winner is not null and p_winner = p_seat)::integer,
      (p_winner is not null and p_winner <> p_seat)::integer, (p_winner is null)::integer,
      p_duration_ms, p_sentinel_moves, p_pieces_frozen, p_pieces_disabled)
  on conflict (user_id, mode) do update set
    wins = p.wins + excluded.wins, losses = p.losses + excluded.losses,
    draws = p.draws + excluded.draws,
    total_duration_ms = p.total_duration_ms + excluded.total_duration_ms,
    sentinel_moves = p.sentinel_moves + excluded.sentinel_moves,
    pieces_frozen = p.pieces_frozen + excluded.pieces_frozen,
    pieces_disabled = p.pieces_disabled + excluded.pieces_disabled;
  return null;
end $$;

revoke execute on function public.save_bot_game(uuid, uuid, public.bot_level, text, text,
  public.end_reason, jsonb, integer, integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.save_bot_game(uuid, uuid, public.bot_level, text, text,
  public.end_reason, jsonb, integer, integer, integer, integer, integer) to service_role;
