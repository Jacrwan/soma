-- Stage 4E Phase B (2026-12-06): dismissed Canvas work + snapshot freshness guard.
--
-- NOT run anywhere yet. Production is not authorized. Run on a development
-- project first: stage4e_dismissal_check.sql before and after, this in
-- between. Undo: stage4e_dismissal_rollback.sql.
--
-- 1. todos.dismissed_at (nullable). Set when the student deletes a task that
--    is linked to a Canvas assignment: the row stays as a tombstone, so
--    adoption and sync (website or extension) see the assignment is already
--    handled and never recreate it. It is NOT completion: status is untouched,
--    and Focus sessions and estimates on the row are kept. Adding the same
--    assignment again (Plan it, extension Add) clears it. Tasks with no
--    assignment are still deleted as before. Nothing is backfilled.
--
-- 2. canvas_snapshots_guard (BEFORE UPDATE trigger). A snapshot row only moves
--    forward: an update whose synced_at is not newer than the stored one is
--    skipped (no error, the row is unchanged), and a row can't change its
--    user or site. This protects both writers: the website's upsert and the
--    extension's direct upload (Stage 4E). It never inserts a row, so a site
--    is still connected only by the student saying yes on the website. The
--    Canvas-student check stays in the clients' conditional writes, because
--    the website legitimately changes a site's student when the student
--    reconnects it.
--
-- Row-level security: the column is on a table that already has per-user
-- policies; the trigger runs as the caller (SECURITY INVOKER) and adds
-- restrictions only.

ALTER TABLE todos ADD COLUMN IF NOT EXISTS dismissed_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION canvas_snapshots_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.host IS DISTINCT FROM OLD.host THEN
    RAISE EXCEPTION 'canvas snapshot identity cannot change' USING ERRCODE = '42501';
  END IF;
  IF NEW.synced_at IS NULL OR NEW.synced_at <= OLD.synced_at THEN
    RETURN NULL;  -- stale: keep the newer row, silently
  END IF;
  IF jsonb_typeof(NEW.payload) IS DISTINCT FROM 'object'
     OR (NEW.payload ? 'host' AND lower(NEW.payload->>'host') IS DISTINCT FROM lower(NEW.host)) THEN
    RAISE EXCEPTION 'canvas snapshot payload does not match its site' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS canvas_snapshots_guard ON canvas_snapshots;
CREATE TRIGGER canvas_snapshots_guard BEFORE UPDATE ON canvas_snapshots
  FOR EACH ROW EXECUTE FUNCTION canvas_snapshots_guard();
