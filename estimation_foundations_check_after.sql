-- AFTER estimation_foundations_migration.sql. Read-only: changes nothing.
-- Run the whole file in the Supabase SQL editor; it returns one table.
--
-- Expect 12 'column' rows, all nullable = YES, and the three 'count' rows at 0
-- right after the migration (nothing was filled in or guessed).

SELECT 'column' AS kind, table_name || '.' || column_name AS name, data_type AS detail, 'nullable = ' || is_nullable AS extra
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (table_name, column_name) IN (
    ('timer_sessions','todo_id'), ('timer_sessions','canvas_host'), ('timer_sessions','canvas_course_id'), ('timer_sessions','canvas_assignment_id'),
    ('active_timer','todo_id'),
    ('todos','canvas_host'), ('todos','canvas_course_id'), ('todos','original_estimate_low_minutes'), ('todos','original_estimate_high_minutes'),
    ('todos','original_estimate_planning_minutes'), ('todos','estimate_method'), ('todos','estimated_at'))
UNION ALL
SELECT 'count', 'sessions linked to a task or assignment', (SELECT count(*) FROM timer_sessions WHERE todo_id IS NOT NULL OR canvas_assignment_id IS NOT NULL)::text, NULL
UNION ALL
SELECT 'count', 'tasks with an original estimate', (SELECT count(*) FROM todos WHERE original_estimate_planning_minutes IS NOT NULL)::text, NULL
UNION ALL
SELECT 'count', 'tasks with a Canvas site', (SELECT count(*) FROM todos WHERE canvas_host IS NOT NULL)::text, NULL
ORDER BY 1, 2;

-- Later, to see new sessions picking up their task (run on its own):
-- SELECT date_trunc('day', start_time) AS day, count(*) AS sessions, count(todo_id) AS with_task, count(canvas_assignment_id) AS with_assignment
-- FROM timer_sessions WHERE start_time > now() - interval '14 days' GROUP BY 1 ORDER BY 1 DESC;
