-- Everything that should worry us, and everything players may do, as one JSON
-- document. It only reads the catalog. The test compares it with a fixed list,
-- so a new table or function that is open by accident fails.
with functions as (
  select p.oid, p.proname::text as name, p.prosecdef, p.proconfig, n.nspname
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private')
), tables as (
  select c.oid, n.nspname || '.' || c.relname as name, c.relrowsecurity, n.nspname
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm')
)
select jsonb_build_object(
  'tablesWithoutRowSecurity', (select coalesce(jsonb_agg(name order by name), '[]') from tables where not relrowsecurity),
  'openToVisitors', (select coalesce(jsonb_agg(name order by name), '[]') from (
    select name from functions where nspname = 'public' and has_function_privilege('anon', oid, 'execute')
    union all select name from tables
      where has_any_column_privilege('anon', oid, 'select, insert, update') or has_table_privilege('anon', oid, 'delete, truncate')) o),
  'definersWithoutSearchPath', (select coalesce(jsonb_agg(name order by name), '[]') from functions
    where prosecdef and not coalesce(proconfig::text like '%search_path=%', false)),
  'privateOpen', has_schema_privilege('authenticated', 'private', 'usage') or has_schema_privilege('anon', 'private', 'usage'),
  'playerFunctions', (select coalesce(jsonb_agg(name order by name), '[]') from functions
    where nspname = 'public' and has_function_privilege('authenticated', oid, 'execute')),
  'playerWrites', (select coalesce(jsonb_agg(w order by w), '[]') from (
    select t.name || '.' || a.attname || ' ' || p as w
    from tables t join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped,
      unnest(array['insert', 'update']) p
    where t.nspname = 'public' and has_column_privilege('authenticated', t.oid, a.attnum, p)
    union all
    select t.name || ' ' || p from tables t, unnest(array['delete', 'truncate']) p
    where t.nspname = 'public' and has_table_privilege('authenticated', t.oid, p)) x)
) as audit;
