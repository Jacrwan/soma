-- Checks for estimation_foundations_migration.sql. Read-only: changes nothing.
-- Run in the Supabase SQL editor. PART 1 before the migration, PART 2 after.

-- ── PART 1: before. Column types the migration relies on, and RLS. ─────────
-- todos.id should be uuid (timer_sessions.todo_id is UUID, as course_items.todo_id).
-- assignment_id / canvas_course_id should be integer types.
SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (table_name, column_name) IN (('todos','id'), ('todos','assignment_id'), ('subjects','canvas_course_id'),
                                    ('timer_sessions','id'), ('timer_sessions','user_id'), ('active_timer','user_id'))
ORDER BY 1, 2;

-- Row-level security must be on for all three tables, with policies that limit
-- every command to auth.uid() = user_id (plus the restrictive "Not for connected apps").
SELECT c.relname AS table_name, c.relrowsecurity AS rls_on, c.relforcerowsecurity AS rls_forced
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN ('todos', 'timer_sessions', 'active_timer');

SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename IN ('todos', 'timer_sessions', 'active_timer')
ORDER BY tablename, policyname;

-- ── PART 2: after. Every new column is there, nullable, with the right type. ─
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (table_name, column_name) IN (
    ('timer_sessions','todo_id'), ('timer_sessions','canvas_host'), ('timer_sessions','canvas_course_id'), ('timer_sessions','canvas_assignment_id'),
    ('active_timer','todo_id'),
    ('todos','canvas_host'), ('todos','canvas_course_id'), ('todos','original_estimate_low_minutes'), ('todos','original_estimate_high_minutes'),
    ('todos','original_estimate_planning_minutes'), ('todos','estimate_method'), ('todos','estimated_at'))
ORDER BY 1, 2;
-- Expect 12 rows, all is_nullable = YES.

-- Nothing was backfilled: right after the migration these are all 0.
SELECT
  (SELECT count(*) FROM timer_sessions WHERE todo_id IS NOT NULL OR canvas_assignment_id IS NOT NULL) AS linked_sessions,
  (SELECT count(*) FROM todos WHERE original_estimate_planning_minutes IS NOT NULL) AS original_estimates,
  (SELECT count(*) FROM todos WHERE canvas_host IS NOT NULL) AS tasks_with_site;

-- Later: how many new sessions carry their task (should rise to ~all new ones).
SELECT date_trunc('day', start_time) AS day, count(*) AS sessions, count(todo_id) AS with_task, count(canvas_assignment_id) AS with_assignment
FROM timer_sessions WHERE start_time > now() - interval '14 days'
GROUP BY 1 ORDER BY 1 DESC;
