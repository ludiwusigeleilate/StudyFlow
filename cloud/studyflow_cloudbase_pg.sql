-- StudyFlow / Tencent CloudBase PostgreSQL (PG mode)
-- Run this schema in your CloudBase environment's PostgreSQL SQL editor.
-- CloudBase auth.uid() is TEXT; auth.users.id is varchar(64), not UUID.

CREATE TABLE IF NOT EXISTS public.studyflow_snapshots (
  user_id varchar(64) PRIMARY KEY,
  payload jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.studyflow_snapshots ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.studyflow_snapshots FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.studyflow_snapshots TO authenticated;

DROP POLICY IF EXISTS studyflow_select_own ON public.studyflow_snapshots;
DROP POLICY IF EXISTS studyflow_insert_own ON public.studyflow_snapshots;
DROP POLICY IF EXISTS studyflow_update_own ON public.studyflow_snapshots;
DROP POLICY IF EXISTS studyflow_delete_own ON public.studyflow_snapshots;

CREATE POLICY studyflow_select_own ON public.studyflow_snapshots
  FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE POLICY studyflow_insert_own ON public.studyflow_snapshots
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

CREATE POLICY studyflow_update_own ON public.studyflow_snapshots
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY studyflow_delete_own ON public.studyflow_snapshots
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- V1.5 migration: retain recent versions atomically on every cloud write.
-- Safe to re-run after the previous V1.4 table was created.
CREATE TABLE IF NOT EXISTS public.studyflow_snapshot_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id varchar(64) NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS studyflow_history_user_recent_idx
  ON public.studyflow_snapshot_history (user_id, created_at DESC, id DESC);

ALTER TABLE public.studyflow_snapshot_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studyflow_snapshot_history FROM anon;
GRANT SELECT, DELETE ON public.studyflow_snapshot_history TO authenticated;
DROP POLICY IF EXISTS studyflow_history_select_own ON public.studyflow_snapshot_history;
DROP POLICY IF EXISTS studyflow_history_delete_own ON public.studyflow_snapshot_history;
CREATE POLICY studyflow_history_select_own ON public.studyflow_snapshot_history
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY studyflow_history_delete_own ON public.studyflow_snapshot_history
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- Runs with the table owner's permission, never trusts client-supplied UID.
CREATE OR REPLACE FUNCTION public.studyflow_record_snapshot_history()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.studyflow_snapshot_history (user_id,payload)
  VALUES (NEW.user_id,NEW.payload);
  DELETE FROM public.studyflow_snapshot_history
   WHERE user_id=NEW.user_id AND id NOT IN (
     SELECT id FROM public.studyflow_snapshot_history
     WHERE user_id=NEW.user_id ORDER BY id DESC LIMIT 30
   );
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.studyflow_record_snapshot_history() FROM PUBLIC;
DROP TRIGGER IF EXISTS studyflow_snapshot_history_insert ON public.studyflow_snapshots;
CREATE TRIGGER studyflow_snapshot_history_insert
  AFTER INSERT OR UPDATE ON public.studyflow_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.studyflow_record_snapshot_history();

-- Account deletion is atomic: CloudBase verifies the email code *before*
-- deleting auth.users; successful deletion cascades to both study tables.
-- No record is removed when the email code is invalid.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='studyflow_snapshot_owner_fk') THEN
    ALTER TABLE public.studyflow_snapshots
      ADD CONSTRAINT studyflow_snapshot_owner_fk FOREIGN KEY (user_id)
      REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='studyflow_history_owner_fk') THEN
    ALTER TABLE public.studyflow_snapshot_history
      ADD CONSTRAINT studyflow_history_owner_fk FOREIGN KEY (user_id)
      REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;
END $$;
