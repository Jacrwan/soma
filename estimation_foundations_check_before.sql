-- BEFORE estimation_foundations_migration.sql. Read-only: changes nothing.
-- Run the whole file in the Supabase SQL editor; it returns one table.
-- After the migration, run estimation_foundations_check_after.sql.
--
-- What to look for:
--   column  todos.id should be uuid; assignment_id / canvas_course_id integer types.
--   rls     rls_on = true for todos, timer_sessions and active_timer.
--   policy  each one limits rows to auth.uid() = user_id (plus the restrictive
--           "Not for connected apps"). Anything else, send it to Claude.

SELECT 'column' AS kind, table_name || '.' || column_name AS name, data_type AS detail, NULL AS extra
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (table_name, column_name) IN (('todos','id'), ('todos','assignment_id'), ('subjects','canvas_course_id'),
                                    ('timer_sessions','id'), ('timer_sessions','user_id'), ('active_timer','user_id'))
UNION ALL
SELECT 'rls', c.relname, 'rls_on = ' || c.relrowsecurity, 'forced = ' || c.relforcerowsecurity
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN ('todos', 'timer_sessions', 'active_timer')
UNION ALL
SELECT 'policy', tablename || ': ' || policyname, cmd || ' ' || permissive || ' to ' || array_to_string(roles, ','),
       'using ' || coalesce(qual, '-') || ' / check ' || coalesce(with_check, '-')
FROM pg_policies
WHERE schemaname = 'public' AND tablename IN ('todos', 'timer_sessions', 'active_timer')
ORDER BY 1, 2;
