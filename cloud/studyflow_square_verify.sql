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
