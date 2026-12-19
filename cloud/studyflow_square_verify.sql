-- Read-only installation verification in the CloudBase SQL editor.
SELECT c.relname,c.relrowsecurity AS rls_enabled,
 has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS anon_direct_access,
 has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS user_direct_access
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('studyflow_square_posts','studyflow_square_comments','studyflow_square_likes','studyflow_square_blocks','studyflow_square_reports')
ORDER BY c.relname;
SELECT p.proname,p.prosecdef AS security_definer,p.proconfig
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='studyflow_square';

-- Six account foreign keys should match auth.users.id and cascade on deletion.
SELECT c.conrelid::regclass AS square_table,a.attname AS column_name,
 pg_catalog.format_type(a.atttypid,a.atttypmod) AS user_id_type,
 pg_catalog.format_type(owner_id.atttypid,owner_id.atttypmod) AS auth_user_id_type,
 (a.atttypid=owner_id.atttypid AND c.confdeltype='c') AS type_and_cascade_ok
FROM pg_catalog.pg_constraint c
JOIN pg_catalog.pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
JOIN pg_catalog.pg_attribute owner_id ON owner_id.attrelid=c.confrelid AND owner_id.attnum=c.confkey[1]
WHERE c.contype='f' AND c.confrelid='auth.users'::regclass
 AND c.conrelid IN ('public.studyflow_square_posts'::regclass,'public.studyflow_square_comments'::regclass,
 'public.studyflow_square_likes'::regclass,'public.studyflow_square_blocks'::regclass,'public.studyflow_square_reports'::regclass)
ORDER BY c.conrelid::regclass::text,a.attname;
