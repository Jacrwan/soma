-- Remaining effort (2026-12-06, Stage 4C: continuous replanning).
--
-- NOT run anywhere yet. Run in the Supabase SQL editor once, on a development
-- project first: remaining_effort_check.sql before and after, this in
-- between. Undo: remaining_effort_rollback.sql.
--
-- What it adds (nullable columns only; no existing row changes, nothing is
-- backfilled or guessed):
--
-- todos: what the student said is LEFT on a task, kept apart from both the
-- original estimate (original_estimate_*, never changed) and the length the
-- student set (estimated_minutes, a manual override):
--   remaining_minutes        how much the student said is left
--   remaining_basis_minutes  the task's progress (max of Focus logged and
--                            checked-off sittings) when they said it; only
--                            work after that counts against it, so time
--                            already done is never subtracted twice
--   remaining_set_at         when; a later answer wins, an older one is
--                            refused (cross-device)
--   remaining_deferred       the question the student answered "Later" to
--                            (a short revision key), so it isn't asked again
--                            on any device until something changes
--
-- Row-level security: new columns on a table that already has it; the
-- existing per-user policies cover them. Until this runs, the app works as
-- before: "how much is left" answers can't be saved (the app says so) and
-- "Later" is remembered on this device only.

ALTER TABLE todos ADD COLUMN IF NOT EXISTS remaining_minutes INTEGER;
ALTER TABLE todos ADD COLUMN IF NOT EXISTS remaining_basis_minutes INTEGER;
ALTER TABLE todos ADD COLUMN IF NOT EXISTS remaining_set_at TIMESTAMPTZ;
ALTER TABLE todos ADD COLUMN IF NOT EXISTS remaining_deferred TEXT;

DO $$ BEGIN
  ALTER TABLE todos ADD CONSTRAINT todos_remaining_minutes_range CHECK (remaining_minutes IS NULL OR remaining_minutes BETWEEN 0 AND 6000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE todos ADD CONSTRAINT todos_remaining_basis_range CHECK (remaining_basis_minutes IS NULL OR remaining_basis_minutes BETWEEN 0 AND 100000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE todos ADD CONSTRAINT todos_remaining_deferred_len CHECK (remaining_deferred IS NULL OR char_length(remaining_deferred) <= 120);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
