-- Run this in your Supabase SQL editor:
-- Dashboard → SQL Editor → New query → paste → Run
--
-- Setup step "How did you hear about Soma?" and the email list, 2026-12-05
-- (src/lib/signupAnswers.ts, src/lib/emailPreferences.ts).
-- 1. Two new, empty columns on signup_attribution for the answer. A student
--    may now fill in those two columns on their own row, and nothing else:
--    the link tag saved at sign-in still can't be changed.
-- 2. A new table, email_preferences: whether the student wants study tips,
--    new features and perks by email, with when they opted in or out. One row
--    per student, changed from Settings → Profile → Emails (unsubscribe).
--
-- Additive, safe to run twice. Run it before merging the PR: until it runs,
-- the setup step's answers aren't saved (setup still works).

ALTER TABLE signup_attribution
  ADD COLUMN IF NOT EXISTS heard_from TEXT
    CHECK (heard_from IN ('instagram', 'tiktok', 'reddit', 'friend', 'search', 'other')),
  ADD COLUMN IF NOT EXISTS heard_from_other TEXT
    CHECK (char_length(heard_from_other) <= 100);

-- Only the answer columns can be updated, only on your own row.
REVOKE UPDATE ON signup_attribution FROM authenticated, anon;
GRANT UPDATE (heard_from, heard_from_other) ON signup_attribution TO authenticated;
DROP POLICY IF EXISTS "Answer own signup question" ON signup_attribution;
CREATE POLICY "Answer own signup question" ON signup_attribution FOR UPDATE
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS email_preferences (
  user_id          UUID        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  marketing_opt_in BOOLEAN     NOT NULL,
  opted_in_at      TIMESTAMPTZ,
  opted_out_at     TIMESTAMPTZ,
  source           TEXT        NOT NULL CHECK (source IN ('onboarding', 'settings')),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE email_preferences ENABLE ROW LEVEL SECURITY;

-- A student reads and changes only their own row.
DROP POLICY IF EXISTS "Read own email preferences" ON email_preferences;
CREATE POLICY "Read own email preferences" ON email_preferences FOR SELECT
  USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Insert own email preferences" ON email_preferences;
CREATE POLICY "Insert own email preferences" ON email_preferences FOR INSERT
  WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Update own email preferences" ON email_preferences;
CREATE POLICY "Update own email preferences" ON email_preferences FOR UPDATE
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE ON email_preferences TO authenticated;

-- Let the API see the new columns and table right away.
NOTIFY pgrst, 'reload schema';

-- Later, the mailing list (only students who said yes):
--   SELECT u.email, p.opted_in_at
--   FROM email_preferences p JOIN auth.users u ON u.id = p.user_id
--   WHERE p.marketing_opt_in;
