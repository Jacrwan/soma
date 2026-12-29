-- Run this in your Supabase SQL editor:
-- Dashboard → SQL Editor → New query → paste → Run
--
-- The school-team waitlist, 2026-12-28 (somastudy.app/team). Anyone can join
-- with a school email, signed in or not. Soma emails a 6-digit code, and the
-- row is only saved once the code comes back, so every row is a real inbox.
--
-- school_waitlist        one row per email: its school (the email's domain),
--                        whether it has a Soma account, utm_source, the ?ref=
--                        code, and when it joined.
-- school_waitlist_codes  codes waiting to be typed in. Only a keyed hash of
--                        the code is kept; rows go away after a day.
--
-- Two new tables and three functions; nothing existing changes. Safe to run
-- twice. Until it runs, the page says the waitlist isn't open yet and the
-- app's button stays hidden. Read the counts with school_waitlist_counts.sql.

CREATE TABLE IF NOT EXISTS school_waitlist (
  email         TEXT        PRIMARY KEY CHECK (email = lower(email) AND char_length(email) <= 254),
  school        TEXT        NOT NULL CHECK (school ~ '^[a-z0-9.-]{3,253}$'),
  user_id       UUID        REFERENCES auth.users(id) ON DELETE CASCADE,
  has_account   BOOLEAN     NOT NULL DEFAULT false,
  utm_source    TEXT        CHECK (utm_source    ~ '^[a-z0-9._-]{1,64}$'),
  referral_code TEXT        CHECK (referral_code ~ '^[a-z0-9._-]{1,64}$'),
  joined_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS school_waitlist_school_idx ON school_waitlist (school);
CREATE INDEX IF NOT EXISTS school_waitlist_user_idx ON school_waitlist (user_id);

CREATE TABLE IF NOT EXISTS school_waitlist_codes (
  email        TEXT        PRIMARY KEY,
  code_hash    TEXT        NOT NULL,
  expires_at   TIMESTAMPTZ NOT NULL,
  attempts     INT         NOT NULL DEFAULT 0,
  sends        INT         NOT NULL DEFAULT 1,
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE school_waitlist       ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_waitlist_codes ENABLE ROW LEVEL SECURITY;

-- The server (service role) does every write. A signed-in student can read
-- their own row, so the app knows they've joined. Codes: nobody.
REVOKE ALL ON school_waitlist, school_waitlist_codes FROM anon, authenticated;
GRANT SELECT ON school_waitlist TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON school_waitlist, school_waitlist_codes TO service_role;
DROP POLICY IF EXISTS "Read own waitlist row" ON school_waitlist;
CREATE POLICY "Read own waitlist row" ON school_waitlist FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- Asks to send a code. 'send' = saved, email it; 'wait' = one went out in the
-- last minute; 'limit' = 6 already sent to this address today; 'busy' = 500
-- addresses in the last hour, so nobody can use the form to flood inboxes.
CREATE OR REPLACE FUNCTION public.school_waitlist_start(p_email TEXT, p_code_hash TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sends INT;
BEGIN
  DELETE FROM public.school_waitlist_codes WHERE last_sent_at < NOW() - INTERVAL '1 day';
  IF (SELECT count(*) FROM public.school_waitlist_codes WHERE last_sent_at > NOW() - INTERVAL '1 hour') >= 500 THEN
    RETURN 'busy';
  END IF;
  INSERT INTO public.school_waitlist_codes AS c (email, code_hash, expires_at)
  VALUES (p_email, p_code_hash, NOW() + INTERVAL '10 minutes')
  ON CONFLICT (email) DO UPDATE
    SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at,
        attempts = 0, sends = c.sends + 1, last_sent_at = NOW()
    WHERE c.last_sent_at <= NOW() - INTERVAL '1 minute' AND c.sends < 6;
  IF FOUND THEN RETURN 'send'; END IF;
  SELECT sends INTO v_sends FROM public.school_waitlist_codes WHERE email = p_email;
  RETURN CASE WHEN v_sends >= 6 THEN 'limit' ELSE 'wait' END;
END;
$$;

-- Checks a code and joins. Each code works for 10 minutes and 5 tries, counted
-- here in one statement so guesses sent at once can't slip past.
-- 'joined', 'wrong' or 'expired'. Joining again keeps the first row.
CREATE OR REPLACE FUNCTION public.school_waitlist_finish(
  p_email TEXT, p_code_hash TEXT, p_school TEXT, p_user_id UUID, p_utm_source TEXT, p_referral_code TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ok   BOOLEAN;
  v_user UUID := p_user_id;
BEGIN
  UPDATE public.school_waitlist_codes SET attempts = attempts + 1
    WHERE email = p_email AND attempts < 5 AND expires_at > NOW()
    RETURNING code_hash = p_code_hash INTO v_ok;
  IF NOT FOUND THEN RETURN 'expired'; END IF;
  IF NOT v_ok THEN RETURN 'wrong'; END IF;

  -- Signed out, but this inbox already has a Soma account.
  IF v_user IS NULL THEN
    SELECT u.id INTO v_user FROM auth.users u
      WHERE lower(u.email) = p_email AND u.email_confirmed_at IS NOT NULL LIMIT 1;
  END IF;
  INSERT INTO public.school_waitlist AS w (email, school, user_id, has_account, utm_source, referral_code)
  VALUES (p_email, p_school, v_user, v_user IS NOT NULL, p_utm_source, p_referral_code)
  ON CONFLICT (email) DO UPDATE
    SET user_id = COALESCE(w.user_id, EXCLUDED.user_id), has_account = w.has_account OR EXCLUDED.has_account;
  UPDATE public.school_waitlist_codes SET expires_at = NOW() WHERE email = p_email;
  RETURN 'joined';
END;
$$;

-- Schools with at least 10 people, for the landing page. Numbers only.
CREATE OR REPLACE FUNCTION public.school_waitlist_counts()
RETURNS TABLE (school TEXT, people INT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT w.school, count(*)::int FROM public.school_waitlist w
  GROUP BY w.school HAVING count(*) >= 10 ORDER BY 2 DESC, 1;
$$;

REVOKE ALL ON FUNCTION public.school_waitlist_start(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.school_waitlist_finish(TEXT, TEXT, TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.school_waitlist_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.school_waitlist_start(TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.school_waitlist_finish(TEXT, TEXT, TEXT, UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.school_waitlist_counts() TO service_role;

-- Let the API see the new tables right away.
NOTIFY pgrst, 'reload schema';
