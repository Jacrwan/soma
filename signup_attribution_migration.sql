-- Run this in your Supabase SQL editor:
-- Dashboard → SQL Editor → New query → paste → Run
--
-- Where sign-ups come from, 2026-12-05. A visit to somastudy.app/?ref=reddit
-- (or with utm_source / utm_medium / utm_campaign) keeps its tag on that
-- browser; when a new account signs in there, the app saves one row here:
-- the tag, the referring site's host (never the full address), the first page
-- and when it was seen (src/lib/signupSource.ts).
--
-- One new table, nothing existing changes. Safe to run twice. Until it runs,
-- the app keeps the tag on the browser and tries again on the next sign-in.
-- Read the breakdown with signup_sources.sql.

CREATE TABLE IF NOT EXISTS signup_attribution (
  user_id       UUID        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  ref           TEXT        CHECK (ref           ~ '^[a-z0-9._-]{1,64}$'),
  utm_source    TEXT        CHECK (utm_source    ~ '^[a-z0-9._-]{1,64}$'),
  utm_medium    TEXT        CHECK (utm_medium    ~ '^[a-z0-9._-]{1,64}$'),
  utm_campaign  TEXT        CHECK (utm_campaign  ~ '^[a-z0-9._-]{1,64}$'),
  referrer_host TEXT        CHECK (char_length(referrer_host) <= 253),
  landing_path  TEXT        CHECK (char_length(landing_path) <= 200),
  first_seen_at TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE signup_attribution ENABLE ROW LEVEL SECURITY;

-- A student writes their own row once (no UPDATE policy: the first write
-- stands) and can read it back. Nobody reads anyone else's.
DROP POLICY IF EXISTS "Insert own signup source" ON signup_attribution;
CREATE POLICY "Insert own signup source" ON signup_attribution FOR INSERT
  WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Read own signup source" ON signup_attribution;
CREATE POLICY "Read own signup source" ON signup_attribution FOR SELECT
  USING (auth.uid() = user_id);

GRANT SELECT, INSERT ON signup_attribution TO authenticated;

-- Let the API see the new table right away.
NOTIFY pgrst, 'reload schema';
