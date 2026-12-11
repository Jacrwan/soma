-- Estimation foundations (2026-12-05, Stage 0 of the extension plan).
--
-- Run in the Supabase SQL editor once:
-- Dashboard → SQL Editor → New query → paste → Run
-- Run it on a development project first: estimation_foundations_check_before.sql,
-- then this, then estimation_foundations_check_after.sql. Undo: estimation_foundations_rollback.sql.
--
-- What it adds (nullable columns and indexes only; no existing row changes,
-- nothing is backfilled or guessed):
--
-- 1. timer_sessions: which Soma task a focus session was for (todo_id), and
--    the Canvas assignment it came from (canvas_host + canvas_course_id +
--    canvas_assignment_id). Canvas ids repeat across schools' Canvas sites,
--    so an assignment is only identified with its host. Until now a session
--    was matched to its task by subject + task title, which merges two tasks
--    with the same name and loses history on a rename. Sessions saved before
--    this stay NULL here and keep being matched by title.
-- 2. active_timer: the task a running timer is for (todo_id), so a timer
--    started in the extension and stopped in the app keeps it.
-- 3. todos: the Canvas site and course an assignment task came from, and the
--    ORIGINAL estimate, kept apart from estimated_minutes (which stays the
--    live planning length the scheduler uses and the student edits):
--      original_estimate_low_minutes / _high_minutes   the range first shown
--      original_estimate_planning_minutes              the single length first planned with
--      estimate_method                                 which estimator made it, e.g. 'history-v1'
--      estimated_at                                    when
--    Written once when a task is created with an estimate (the app and the
--    extension only set them while original_estimate_planning_minutes is
--    NULL); tasks created before this stay NULL.
--
-- Row-level security: these are new columns on tables that already have it;
-- the existing per-user policies cover them. No policy changes here.
-- Until this runs, the app and extension save exactly as before (they retry
-- without the new columns).

-- ── 1. timer_sessions ────────────────────────────────────────────────────
ALTER TABLE timer_sessions ADD COLUMN IF NOT EXISTS todo_id UUID;
ALTER TABLE timer_sessions ADD COLUMN IF NOT EXISTS canvas_host TEXT;
ALTER TABLE timer_sessions ADD COLUMN IF NOT EXISTS canvas_course_id BIGINT;
ALTER TABLE timer_sessions ADD COLUMN IF NOT EXISTS canvas_assignment_id BIGINT;

COMMENT ON COLUMN timer_sessions.todo_id IS 'The Soma task (todos.id) this session was for. NULL for sessions saved before 2026-12-05 or with no single matching task; those are matched by subject_id + task_text. No foreign key: history outlives a deleted task.';
COMMENT ON COLUMN timer_sessions.canvas_host IS 'Canvas site of the assignment, e.g. "school.instructure.com". Canvas ids are only unique per site.';
COMMENT ON COLUMN timer_sessions.canvas_course_id IS 'Canvas course id on canvas_host.';
COMMENT ON COLUMN timer_sessions.canvas_assignment_id IS 'Canvas assignment id on canvas_host.';

CREATE INDEX IF NOT EXISTS timer_sessions_user_todo_idx
  ON timer_sessions (user_id, todo_id) WHERE todo_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS timer_sessions_user_assignment_idx
  ON timer_sessions (user_id, canvas_host, canvas_assignment_id) WHERE canvas_assignment_id IS NOT NULL;

-- ── 2. active_timer ──────────────────────────────────────────────────────
ALTER TABLE active_timer ADD COLUMN IF NOT EXISTS todo_id UUID;
COMMENT ON COLUMN active_timer.todo_id IS 'The Soma task the running timer is for, when known. Copied to timer_sessions.todo_id on stop.';

-- ── 3. todos ─────────────────────────────────────────────────────────────
ALTER TABLE todos ADD COLUMN IF NOT EXISTS canvas_host TEXT;
ALTER TABLE todos ADD COLUMN IF NOT EXISTS canvas_course_id BIGINT;
ALTER TABLE todos ADD COLUMN IF NOT EXISTS original_estimate_low_minutes INTEGER;
ALTER TABLE todos ADD COLUMN IF NOT EXISTS original_estimate_high_minutes INTEGER;
ALTER TABLE todos ADD COLUMN IF NOT EXISTS original_estimate_planning_minutes INTEGER;
ALTER TABLE todos ADD COLUMN IF NOT EXISTS estimate_method TEXT;
ALTER TABLE todos ADD COLUMN IF NOT EXISTS estimated_at TIMESTAMPTZ;

COMMENT ON COLUMN todos.canvas_host IS 'Canvas site of assignment_id, e.g. "school.instructure.com". NULL for tasks created before 2026-12-05 or not from Canvas.';
COMMENT ON COLUMN todos.canvas_course_id IS 'Canvas course id on canvas_host.';
COMMENT ON COLUMN todos.original_estimate_low_minutes IS 'Low end of the estimate range first shown for this task. Set once; never overwritten.';
COMMENT ON COLUMN todos.original_estimate_high_minutes IS 'High end of the estimate range first shown. Set once.';
COMMENT ON COLUMN todos.original_estimate_planning_minutes IS 'The single length first planned with. Set once. estimated_minutes is the live (remaining) planning length.';
COMMENT ON COLUMN todos.estimate_method IS 'Which estimator made the original estimate, e.g. history-v1.';
COMMENT ON COLUMN todos.estimated_at IS 'When the original estimate was made.';

-- Sane values only; every existing row is NULL here, so these hold at once.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'todos_original_estimate_valid') THEN
    ALTER TABLE todos ADD CONSTRAINT todos_original_estimate_valid CHECK (
      (original_estimate_low_minutes IS NULL OR original_estimate_low_minutes > 0)
      AND (original_estimate_high_minutes IS NULL OR original_estimate_high_minutes > 0)
      AND (original_estimate_planning_minutes IS NULL OR original_estimate_planning_minutes > 0)
      AND (original_estimate_low_minutes IS NULL OR original_estimate_high_minutes IS NULL
           OR original_estimate_low_minutes <= original_estimate_high_minutes)
    );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS todos_user_canvas_assignment_idx
  ON todos (user_id, canvas_host, assignment_id) WHERE assignment_id IS NOT NULL;

-- Make the new columns visible to the API at once.
NOTIFY pgrst, 'reload schema';
