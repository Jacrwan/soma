-- Read-only: which remaining-effort columns exist on todos (run before and after remaining_effort_migration.sql).
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'todos'
  AND column_name IN ('remaining_minutes', 'remaining_basis_minutes', 'remaining_set_at', 'remaining_deferred')
ORDER BY column_name;
