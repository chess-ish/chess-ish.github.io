-- Friends: requests, list, search and online status. Players change nothing
-- directly; every function below acts for the signed-in caller only.

-- Finds names by their beginning without reading the whole table.
create index profiles_username_search on public.profiles (lower(username) collate "C");

-- Changes between the same two players happen one after the other.
create function private.lock_pair(p_one uuid, p_two uuid) returns void
language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('friends ' || least(p_one, p_two) || greatest(p_one, p_two), 0));
$$;

create function private.are_friends(p_one uuid, p_two uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.friendships
    where user_low = least(p_one, p_two) and user_high = greatest(p_one, p_two));
$$;

-- Ends the open request between two players by making them friends.
create function private.make_friends(p_one uuid, p_two uuid) returns void
language plpgsql set search_path = '' as $$
begin
  update public.friend_requests set status = 'accepted', responded_at = now()
    where status = 'pending' and least(from_user, to_user) = least(p_one, p_two)
      and greatest(from_user, to_user) = greatest(p_one, p_two);
  insert into public.friendships (user_low, user_high) values (least(p_one, p_two), greatest(p_one, p_two))
    on conflict do nothing;
  perform private.notify_user(p_one);
  perform private.notify_user(p_two);
end $$;

-- ---------- search ----------

-- Up to ten players whose name begins with the text, shortest match first.
create function public.search_users(p_query text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me uuid := private.me();
  v_query text := lower(trim(p_query));
begin
  if v_query is null or length(v_query) not between 2 and 20 then
    return '[]';
  end if;
  if not public.consume_rate_limit('search:' || v_me, 60, 60) then
    raise exception 'too_many_attempts';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'avatar', p.avatar, 'rating', p.rating)
      order by lower(p.username) collate "C")
    from (select * from public.profiles
      where starts_with(lower(username) collate "C", v_query) and id <> v_me
      order by lower(username) collate "C" limit 10) p), '[]');
end $$;

-- ---------- requests ----------

-- Returns 'sent', or 'friends' if the other player had already asked the caller.
create function public.send_friend_request(p_username text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.me();
  v_to uuid;
  v_id uuid;
begin
  -- Counts only requests that are sent: a refusal below undoes the count.
  if not public.consume_rate_limit('friend:' || v_me, 30, 3600) then
    raise exception 'too_many_attempts';
  end if;
  select id into v_to from public.profiles where lower(username) = lower(trim(p_username));
  if v_to is null then
    raise exception 'player_not_found';
  elsif v_to = v_me then
    raise exception 'cannot_befriend_yourself';
  end if;
  perform private.lock_pair(v_me, v_to);
  if private.are_friends(v_me, v_to) then
    raise exception 'already_friends';
  end if;
  if exists (select 1 from public.friend_requests
      where status = 'pending' and from_user = v_to and to_user = v_me) then
    perform private.make_friends(v_me, v_to);
    return 'friends';
  end if;
  -- A declined player has to wait, so that nobody can be pestered.
  if exists (select 1 from public.friend_requests where status = 'declined'
      and from_user = v_me and to_user = v_to and responded_at > now() - interval '1 day') then
    raise exception 'asked_recently';
  end if;
  insert into public.friend_requests (from_user, to_user) values (v_me, v_to)
    on conflict (least(from_user, to_user), greatest(from_user, to_user)) where status = 'pending'
    do nothing returning id into v_id;
  if v_id is null then
    raise exception 'already_requested';
  end if;
  perform private.notify_user(v_to);
  return 'sent';
end $$;

create function public.respond_friend_request(p_request uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.me();
  v_from uuid;
  v_status public.request_status;
begin
  select from_user into v_from from public.friend_requests where id = p_request and to_user = v_me;
  if v_from is null then
    raise exception 'request_gone';
  end if;
  perform private.lock_pair(v_me, v_from);
  select status into v_status from public.friend_requests where id = p_request for update;
  if v_status = 'accepted' and p_accept and private.are_friends(v_me, v_from) then
    return;   -- a repeated request
  elsif v_status <> 'pending' then
    raise exception 'request_gone';
  elsif p_accept then
    perform private.make_friends(v_me, v_from);
  else
    update public.friend_requests set status = 'declined', responded_at = now() where id = p_request;
    perform private.notify_user(v_from);
  end if;
end $$;

create function public.cancel_friend_request(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_to uuid;
begin
  update public.friend_requests set status = 'cancelled', responded_at = now()
    where id = p_request and from_user = private.me() and status = 'pending'
    returning to_user into v_to;
  if v_to is null then
    raise exception 'request_gone';
  end if;
  perform private.notify_user(v_to);
end $$;

-- Harmless if they are no longer friends. Running games continue.
create function public.remove_friend(p_friend uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.me();
begin
  perform private.lock_pair(v_me, p_friend);
  delete from public.friendships
    where user_low = least(v_me, p_friend) and user_high = greatest(v_me, p_friend);
  if found then
    perform private.notify_user(p_friend);
  end if;
end $$;

-- ---------- list and online status ----------

-- Every open page calls this about every 45 seconds, hidden ones about every minute.
create function public.report_online() returns void
language sql security definer set search_path = '' as $$
  update public.user_activity set last_seen = now() where user_id = private.me();
$$;

-- Called when logging out, so that friends see it at once.
create function public.report_offline() returns void
language sql security definer set search_path = '' as $$
  update public.user_activity set last_seen = now() - interval '1 hour' where user_id = private.me();
$$;

create function public.get_friends() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'friends', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'username', p.username, 'avatar', p.avatar, 'rating', p.rating,
        'online', coalesce(a.last_seen > now() - interval '100 seconds', false))
        order by lower(p.username) collate "C")
      from public.friendships f
      join public.profiles p on p.id = case me when f.user_low then f.user_high else f.user_low end
      left join public.user_activity a on a.user_id = p.id
      where me in (f.user_low, f.user_high)), '[]'),
    'received', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'player', p.username) order by r.created_at)
      from public.friend_requests r join public.profiles p on p.id = r.from_user
      where r.to_user = me and r.status = 'pending'), '[]'),
    'sent', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'player', p.username) order by r.created_at)
      from public.friend_requests r join public.profiles p on p.id = r.to_user
      where r.from_user = me and r.status = 'pending'), '[]'))
  from (select private.me() as me) caller;
$$;

-- ---------- privileges ----------

revoke execute on all functions in schema private from public, anon, authenticated;
do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('search_users', 'send_friend_request', 'respond_friend_request', 'cancel_friend_request',
      'remove_friend', 'report_online', 'report_offline', 'get_friends')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
