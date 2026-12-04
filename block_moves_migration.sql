-- Run this in your Supabase SQL editor:
-- Dashboard → SQL Editor → New query → paste → Run
--
-- 2026-11-30: one record of every block Soma moved, and why, so the student
-- can see "What changed" and undo it on any device; and the student's skips
-- ("I'm skipping CS lecture") and pinned times kept on their account instead
-- of one browser.
--
-- New tables only; no existing row is touched. Until this runs, the log,
-- skips and pins stay in each browser, as before.

CREATE TABLE IF NOT EXISTS block_moves (
  id          UUID        PRIMARY KEY,
  user_id     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id  UUID,
  todo_id     UUID,
  title       TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  from_start  TIMESTAMPTZ,
  from_end    TIMESTAMPTZ,
  to_start    TIMESTAMPTZ,
  to_end      TIMESTAMPTZ,
  -- scheduler | calendar | reclaim | overrun | catch-up | hours | chat | drag | connector
  trigger     TEXT        NOT NULL CHECK (char_length(trigger) <= 20),
  reason      TEXT        NOT NULL CHECK (char_length(reason) <= 300),
  -- moved | needs-you | undone
  status      TEXT        NOT NULL DEFAULT 'moved' CHECK (status IN ('moved', 'needs-you', 'undone')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS block_moves_user_idx ON block_moves (user_id, created_at DESC);

ALTER TABLE block_moves ENABLE ROW LEVEL SECURITY;

-- Safe to run again: the policy is replaced, not duplicated.
DROP POLICY IF EXISTS "Users can manage own block moves" ON block_moves;
CREATE POLICY "Users can manage own block moves"
  ON block_moves FOR ALL
  USING  (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Skipped calendar events and pinned block times, per account.
-- kind 'skip': key = "<event id>@<date>"; kind 'pin': key = "<todo id>@<date>T<HH:mm>".
CREATE TABLE IF NOT EXISTS user_marks (
  user_id     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind        TEXT        NOT NULL CHECK (kind IN ('skip', 'pin')),
  key         TEXT        NOT NULL CHECK (char_length(key) <= 300),
  on_date     DATE        NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, kind, key)
);

ALTER TABLE user_marks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage own marks" ON user_marks;
CREATE POLICY "Users can manage own marks"
  ON user_marks FOR ALL
  USING  (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Tell the API about the new tables now, instead of within a few minutes.
NOTIFY pgrst, 'reload schema';
