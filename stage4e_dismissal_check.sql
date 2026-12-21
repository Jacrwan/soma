-- Read-only: Stage 4E Phase B state (run before and after stage4e_dismissal_migration.sql).
SELECT 'todos.dismissed_at' AS item, count(*) AS present
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'todos' AND column_name = 'dismissed_at'
UNION ALL
SELECT 'canvas_snapshots_guard trigger', count(*)
FROM pg_trigger WHERE tgname = 'canvas_snapshots_guard' AND NOT tgisinternal
UNION ALL
SELECT 'dismissed tasks (yours, if run as a user; all, as owner)', count(*)
FROM todos WHERE to_jsonb(todos) ? 'dismissed_at' AND (to_jsonb(todos)->>'dismissed_at') IS NOT NULL;
