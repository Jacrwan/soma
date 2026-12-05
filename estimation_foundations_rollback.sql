-- Undo estimation_foundations_migration.sql (recovery).
--
-- Drops only what that migration added. No column that existed before is
-- touched, so the app and extension keep working (they retry without the new
-- columns). What is lost: task and Canvas links on focus sessions saved after
-- the migration, and original estimates. Those sessions keep their subject and
-- title, so they still count toward history by title, as before.
--
-- To keep the data while undoing, first export it:
--   SELECT id, todo_id, canvas_host, canvas_course_id, canvas_assignment_id
--     FROM timer_sessions WHERE todo_id IS NOT NULL OR canvas_assignment_id IS NOT NULL;
--   SELECT id, canvas_host, canvas_course_id, original_estimate_low_minutes, original_estimate_high_minutes,
--          original_estimate_planning_minutes, estimate_method, estimated_at
--     FROM todos WHERE canvas_host IS NOT NULL OR original_estimate_planning_minutes IS NOT NULL;

DROP INDEX IF EXISTS timer_sessions_user_todo_idx;
DROP INDEX IF EXISTS timer_sessions_user_assignment_idx;
DROP INDEX IF EXISTS todos_user_canvas_assignment_idx;
ALTER TABLE todos DROP CONSTRAINT IF EXISTS todos_original_estimate_valid;

ALTER TABLE timer_sessions
  DROP COLUMN IF EXISTS todo_id,
  DROP COLUMN IF EXISTS canvas_host,
  DROP COLUMN IF EXISTS canvas_course_id,
  DROP COLUMN IF EXISTS canvas_assignment_id;
ALTER TABLE active_timer DROP COLUMN IF EXISTS todo_id;
ALTER TABLE todos
  DROP COLUMN IF EXISTS canvas_host,
  DROP COLUMN IF EXISTS canvas_course_id,
  DROP COLUMN IF EXISTS original_estimate_low_minutes,
  DROP COLUMN IF EXISTS original_estimate_high_minutes,
  DROP COLUMN IF EXISTS original_estimate_planning_minutes,
  DROP COLUMN IF EXISTS estimate_method,
  DROP COLUMN IF EXISTS estimated_at;

NOTIFY pgrst, 'reload schema';
