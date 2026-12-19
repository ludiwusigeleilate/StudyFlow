-- Read-only checks: run after studyflow_supabase.sql in Supabase SQL Editor.
-- Expected: 7 tables with RLS, no anon access; only snapshots/history user access.
SELECT c.relname,c.relrowsecurity AS rls_enabled,
 has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS anon_direct_access,
 has_table_privilege('authenticated',c.oid,'SELECT') AS user_select,
 has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE') AS user_write
FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('studyflow_snapshots','studyflow_snapshot_history',
 'studyflow_square_posts','studyflow_square_comments','studyflow_square_likes','studyflow_square_blocks','studyflow_square_reports')
ORDER BY c.relname;

-- Expected: 8 native UUID auth foreign keys, all cascading on account deletion.
SELECT c.conrelid::regclass AS studyflow_table,a.attname AS owner_column,
 pg_catalog.format_type(a.atttypid,a.atttypmod) AS owner_type,
 (a.atttypid='uuid'::regtype AND owner_id.atttypid='uuid'::regtype AND c.confdeltype='c') AS uuid_and_cascade_ok
FROM pg_catalog.pg_constraint c
JOIN pg_catalog.pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
JOIN pg_catalog.pg_attribute owner_id ON owner_id.attrelid=c.confrelid AND owner_id.attnum=c.confkey[1]
WHERE c.contype='f' AND c.confrelid='auth.users'::regclass
 AND c.conrelid IN ('public.studyflow_snapshots'::regclass,'public.studyflow_snapshot_history'::regclass,
 'public.studyflow_square_posts'::regclass,'public.studyflow_square_comments'::regclass,
 'public.studyflow_square_likes'::regclass,'public.studyflow_square_blocks'::regclass,'public.studyflow_square_reports'::regclass)
ORDER BY c.conrelid::regclass::text,a.attname;

-- Expected: 3 functions with fixed paths and no PUBLIC/anon execution.
-- Only studyflow_square is executable by authenticated. History is SECURITY DEFINER.
SELECT p.proname,p.prosecdef AS security_definer,p.proconfig,
 coalesce(p.proconfig @> ARRAY['search_path=pg_catalog, pg_temp'],false) AS fixed_search_path,
 has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
 EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
   WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute,
 has_function_privilege('authenticated',p.oid,'EXECUTE') AS user_execute
FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN ('studyflow_square','studyflow_snapshot_revision','studyflow_record_snapshot_history')
ORDER BY p.proname;

-- Expected: both revision/history triggers are enabled.
SELECT t.tgname,(t.tgenabled IN ('O','A')) AS trigger_enabled
FROM pg_catalog.pg_trigger t WHERE t.tgrelid='public.studyflow_snapshots'::regclass
 AND NOT t.tgisinternal AND t.tgname IN ('studyflow_snapshot_revision','studyflow_snapshot_history_insert')
ORDER BY t.tgname;

-- Expected: 4 own-snapshot policies and 1 own-history SELECT policy.
SELECT tablename,policyname,roles,cmd,qual,with_check
FROM pg_catalog.pg_policies WHERE schemaname='public'
 AND tablename IN ('studyflow_snapshots','studyflow_snapshot_history')
ORDER BY tablename,policyname;
