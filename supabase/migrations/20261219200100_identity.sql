-- Username accounts. Only the "identity" Edge Function calls these, using the
-- service role. Passwords and recovery codes arrive here already hashed.

-- A first sign-in creates an auth user; this connects it to its account and
-- creates the public profile. Only identities issued by our own provider count.
create function private.on_identity_created() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  account private.accounts;
begin
  if new.provider <> 'custom:chess-ish' then
    return new;
  end if;
  update private.accounts set user_id = new.user_id
    where id = new.provider_id::uuid and user_id is null
    returning * into account;
  if account.id is null then
    raise exception 'No unclaimed account for this identity';
  end if;
  insert into public.profiles (id, username) values (new.user_id, account.username);
  insert into public.user_settings (user_id) values (new.user_id);
  insert into public.user_activity (user_id) values (new.user_id);
  return new;
end $$;

create trigger chess_ish_identity_created after insert on auth.identities
  for each row execute function private.on_identity_created();

create function public.identity_register(
  p_username text, p_password_hash text, p_code_hashes text[]
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into private.accounts (username, password_hash)
    values (p_username, p_password_hash) returning id into v_id;
  insert into private.recovery_codes (account_id, code_hash)
    select v_id, unnest(p_code_hashes);
  return v_id;
end $$;

create function public.identity_find(p_username text)
returns table (id uuid, password_hash text)
language sql stable security definer set search_path = '' as $$
  select a.id, a.password_hash from private.accounts a
  where lower(a.username) = lower(p_username);
$$;

-- Ends every session of the account, so a stolen one stops being renewable.
create function private.end_sessions(p_account uuid) returns void
language sql security definer set search_path = '' as $$
  delete from auth.sessions s using private.accounts a
  where a.id = p_account and s.user_id = a.user_id;
$$;

create function public.identity_set_password(p_account uuid, p_password_hash text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  update private.accounts
    set password_hash = p_password_hash, password_changed_at = now()
    where id = p_account;
  perform private.end_sessions(p_account);
end $$;

create function public.identity_replace_codes(p_account uuid, p_code_hashes text[])
returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.recovery_codes where account_id = p_account;
  insert into private.recovery_codes (account_id, code_hash)
    select p_account, unnest(p_code_hashes);
end $$;

-- Uses up one code and sets the password, or returns null and changes nothing.
create function public.identity_recover(
  p_username text, p_code_hash text, p_password_hash text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_account uuid;
begin
  update private.recovery_codes c set used_at = now()
    from private.accounts a
    where a.id = c.account_id and lower(a.username) = lower(p_username)
      and c.code_hash = p_code_hash and c.used_at is null
    returning a.id into v_account;
  if v_account is not null then
    perform public.identity_set_password(v_account, p_password_hash);
  end if;
  return v_account;
end $$;

-- Counts one attempt in a fixed window. Returns false once the limit is passed.
create function public.consume_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_start timestamptz := to_timestamp(
    floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
begin
  insert into private.rate_limits as r (key, window_start) values (p_key, v_start)
    on conflict (key, window_start) do update set hits = r.hits + 1
    returning hits into v_hits;
  if v_hits = 1 then
    delete from private.rate_limits where window_start < now() - interval '1 day';
  end if;
  return v_hits <= p_limit;
end $$;

-- Functions are executable by everyone unless revoked.
revoke execute on all functions in schema private from public, anon, authenticated;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and (p.proname like 'identity\_%' or p.proname = 'consume_rate_limit')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
