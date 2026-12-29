-- Run this in your Supabase SQL editor:
-- Dashboard → SQL Editor → New query → paste → Run
--
-- The school-team waitlist, 2026-12-29: a spot belongs to the account that was
-- signed in when the code was typed. Before, an address that had joined once
-- stayed tied to its first account for good, so joining again from another
-- account of the same student left that one looking as if it hadn't joined.
-- Typing the code proves the inbox is theirs, so the newest account wins.
-- Joining signed out never takes a spot away from an account.
--
-- Replaces one function; no table or row changes. Safe to run twice. Needs
-- school_waitlist_migration.sql.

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
    SET user_id = COALESCE(p_user_id, w.user_id, EXCLUDED.user_id), has_account = w.has_account OR EXCLUDED.has_account;
  UPDATE public.school_waitlist_codes SET expires_at = NOW() WHERE email = p_email;
  RETURN 'joined';
END;
$$;

REVOKE ALL ON FUNCTION public.school_waitlist_finish(TEXT, TEXT, TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.school_waitlist_finish(TEXT, TEXT, TEXT, UUID, TEXT, TEXT) TO service_role;
