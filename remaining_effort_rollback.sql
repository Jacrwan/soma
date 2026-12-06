-- Undo remaining_effort_migration.sql. Loses any "how much is left" answers saved since.
ALTER TABLE todos DROP CONSTRAINT IF EXISTS todos_remaining_minutes_range;
ALTER TABLE todos DROP CONSTRAINT IF EXISTS todos_remaining_basis_range;
ALTER TABLE todos DROP CONSTRAINT IF EXISTS todos_remaining_deferred_len;
ALTER TABLE todos DROP COLUMN IF EXISTS remaining_minutes;
ALTER TABLE todos DROP COLUMN IF EXISTS remaining_basis_minutes;
ALTER TABLE todos DROP COLUMN IF EXISTS remaining_set_at;
ALTER TABLE todos DROP COLUMN IF EXISTS remaining_deferred;
