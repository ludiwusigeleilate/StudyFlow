-- Read-only deployment verification: execute after the V1.5 migration.
-- Each expected result should read 'OK'. No user study data is displayed.
SELECT 'snapshot delete RLS' AS check_name,
  CASE WHEN EXISTS (SELECT 1 FROM pg_policies
       WHERE schemaname='public' AND tablename='studyflow_snapshots'
       AND policyname='studyflow_delete_own') THEN 'OK' ELSE 'MISSING' END AS result
UNION ALL
SELECT 'history select RLS',
  CASE WHEN EXISTS (SELECT 1 FROM pg_policies
       WHERE schemaname='public' AND tablename='studyflow_snapshot_history'
       AND policyname='studyflow_history_select_own') THEN 'OK' ELSE 'MISSING' END
UNION ALL
SELECT 'atomic history trigger',
  CASE WHEN EXISTS (SELECT 1 FROM pg_trigger
       WHERE tgname='studyflow_snapshot_history_insert' AND NOT tgisinternal)
       THEN 'OK' ELSE 'MISSING' END
UNION ALL
SELECT 'account delete cascades snapshot',
  CASE WHEN EXISTS (SELECT 1 FROM pg_constraint
       WHERE conname='studyflow_snapshot_owner_fk' AND confdeltype='c')
       THEN 'OK' ELSE 'MISSING' END
UNION ALL
SELECT 'account delete cascades history',
  CASE WHEN EXISTS (SELECT 1 FROM pg_constraint
       WHERE conname='studyflow_history_owner_fk' AND confdeltype='c')
       THEN 'OK' ELSE 'MISSING' END;
