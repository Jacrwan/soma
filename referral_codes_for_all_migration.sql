-- Run this in your Supabase SQL editor:
-- Dashboard → SQL Editor → New query → paste → Run
--
-- Every account has an invite link, 2026-12-29. Until now a code was made
-- when a student first saw their invite card, usually at the end of sign-up,
-- so anyone who left before that had none (37 of 44 accounts).
--
-- 1. Accounts without a code get one now. Codes already shared stay the same.
-- 2. A new account gets one the moment it is made. If that ever fails, the
--    sign-up still goes through, and the invite card makes the code as before.
--
-- Two functions and one trigger; no table or existing row changes. Safe to
-- run twice. Needs referrals_support_migration.sql. Read who invited whom
-- with referral_signups.sql.
--
-- To remove it: DROP TRIGGER give_referral_code ON auth.users;

BEGIN;
SET LOCAL lock_timeout = '5s';

-- Same letters as newCode() in api/_referrals.ts: none that look alike.
CREATE OR REPLACE FUNCTION public.make_referral_code(p_user UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  FOR i IN 1..5 LOOP
    INSERT INTO public.referral_codes (user_id, code)
      SELECT p_user, string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + floor(random() * 31)::int, 1), '')
      FROM generate_series(1, 8)
      ON CONFLICT DO NOTHING;
    -- Nothing saved: the account has a code already, or this one was taken.
    EXIT WHEN EXISTS (SELECT 1 FROM public.referral_codes c WHERE c.user_id = p_user);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.give_referral_code()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.make_referral_code(NEW.id);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'give_referral_code: %', SQLSTATE;  -- a sign-up never fails over this
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.make_referral_code(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.give_referral_code() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER give_referral_code AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.give_referral_code();

SELECT public.make_referral_code(u.id) FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.referral_codes c WHERE c.user_id = u.id);

COMMIT;
