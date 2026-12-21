-- Undo stage4e_dismissal_migration.sql.
-- Dismissed tasks become ordinary tasks again (they reappear in Tasks and the
-- plan) unless you delete them first; to delete them instead, run first:
--   DELETE FROM todos WHERE dismissed_at IS NOT NULL;
DROP TRIGGER IF EXISTS canvas_snapshots_guard ON canvas_snapshots;
DROP FUNCTION IF EXISTS canvas_snapshots_guard();
ALTER TABLE todos DROP COLUMN IF EXISTS dismissed_at;
