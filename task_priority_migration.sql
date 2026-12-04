-- Run this in your Supabase SQL editor:
-- Dashboard → SQL Editor → New query → paste → Run
--
-- The priority a student sets on the Tasks page. Empty means automatic: Soma
-- works it out from the due date and the kind of work. Adds one column; no
-- row changes. Until this runs, priorities show but can't be changed.

ALTER TABLE todos ADD COLUMN IF NOT EXISTS priority TEXT CHECK (priority IN ('high', 'medium', 'low'));

NOTIFY pgrst, 'reload schema';
