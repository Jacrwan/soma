-- Usernames stay put (2026-12-30). Until now a student could change their
-- username as often as they liked, so a friend who knew them by the old one
-- couldn't find them, and someone else could take it. Now it can't be changed,
-- except with Soma Premium, once every 3 months. The name friends see and the
-- sharing choice can still be changed at any time.
--
-- Run once in the Supabase SQL editor. It adds one column (when the username
-- was picked) and replaces two functions from friends_migration.sql. No
-- username changes. Running it twice does nothing more. Until it's run, the
-- app shows no way to change a username.

ALTER TABLE friend_profiles ADD COLUMN IF NOT EXISTS username_at TIMESTAMPTZ;
UPDATE friend_profiles SET username_at = created_at WHERE username_at IS NULL;
ALTER TABLE friend_profiles ALTER COLUMN username_at SET DEFAULT NOW(), ALTER COLUMN username_at SET NOT NULL;

-- When this student may next change their username, or 'plan' when their plan
-- doesn't include it. Premium means paying: Stripe says active, or their
-- free week from inviting friends is running (paidFreeWeek, api/_trial.ts).
CREATE OR REPLACE FUNCTION public.friend_rename(p_user UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT CASE WHEN EXISTS (
      SELECT 1 FROM public.subscriptions s WHERE s.user_id = p_user AND s.stripe_subscription_id IS NOT NULL
        AND (s.status = 'active' OR (s.status = 'trialing' AND s.free_week_until >= NOW() - INTERVAL '1 day')))
    THEN to_char((p.username_at + INTERVAL '3 months') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') ELSE 'plan' END
  FROM public.friend_profiles p WHERE p.user_id = p_user;
$$;

-- As before, and `me` also says when the username may change.
CREATE OR REPLACE FUNCTION public.friends_home()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := public.friend_me();
BEGIN
  RETURN (
    WITH ties AS (
      SELECT CASE WHEN f.asker = v_me THEN f.other ELSE f.asker END AS who, f.asker = v_me AS mine, f.state, f.created_at
      FROM public.friendships f WHERE v_me IN (f.asker, f.other)
    ),
    people AS (
      SELECT t.*, p.username, p.name,
        (SELECT w.school FROM public.school_waitlist w WHERE w.user_id = t.who ORDER BY w.joined_at DESC LIMIT 1) AS school,
        CASE WHEN p.sharing AND t.state = 'friends' THEN (
          SELECT jsonb_build_object(
            'subject', left(COALESCE(a.subject_name, ''), 80),
            'seconds', LEAST(86400, GREATEST(0, a.accumulated_seconds) + GREATEST(0, EXTRACT(EPOCH FROM NOW() - a.start_time)))::int)
          FROM public.active_timer a
          WHERE a.user_id = t.who AND NOT a.is_paused
            AND a.start_time BETWEEN NOW() - INTERVAL '4 hours' AND NOW() + INTERVAL '5 minutes') END AS studying
      FROM ties t JOIN public.friend_profiles p ON p.user_id = t.who
    ),
    me AS (SELECT p.username, p.name, p.sharing, public.friend_rename(v_me) AS rename FROM public.friend_profiles p WHERE p.user_id = v_me)
    SELECT jsonb_build_object(
      'me', (SELECT to_jsonb(m) FROM me m),
      -- Without a username of their own, a student only learns who invited them.
      'invited', CASE WHEN EXISTS (SELECT 1 FROM me) THEN '[]' ELSE
        (SELECT COALESCE(jsonb_agg(p.name ORDER BY p.created_at), '[]') FROM people p WHERE p.state = 'friends') END,
      'friends', CASE WHEN EXISTS (SELECT 1 FROM me) THEN
        (SELECT COALESCE(jsonb_agg(jsonb_build_object('username', p.username, 'name', p.name, 'school', p.school, 'studying', p.studying)
                 ORDER BY p.studying IS NULL, lower(p.name), p.username), '[]') FROM people p WHERE p.state = 'friends') ELSE '[]' END,
      'asks', (SELECT COALESCE(jsonb_agg(jsonb_build_object('username', p.username, 'name', p.name, 'school', p.school) ORDER BY p.created_at DESC), '[]')
               FROM people p WHERE p.state = 'asked' AND NOT p.mine),
      -- An ignored request still reads as waiting to whoever sent it.
      'sent', (SELECT COALESCE(jsonb_agg(jsonb_build_object('username', p.username, 'name', p.name) ORDER BY p.created_at DESC), '[]')
               FROM people p WHERE p.state IN ('asked', 'ignored') AND p.mine),
      -- Friends by invite link who haven't picked a username yet: a number, nothing else.
      'unnamed', (SELECT count(*) FROM ties t WHERE t.state = 'friends' AND NOT EXISTS (SELECT 1 FROM public.friend_profiles p WHERE p.user_id = t.who)),
      'blocked', (SELECT COALESCE(jsonb_agg(jsonb_build_object('username', p.username, 'name', p.name) ORDER BY b.created_at DESC), '[]')
                  FROM public.friend_blocks b JOIN public.friend_profiles p ON p.user_id = b.blocked_id WHERE b.user_id = v_me)));
END;
$$;

-- As before, and a username that differs from the one they have needs friend_rename's yes.
CREATE OR REPLACE FUNCTION public.friend_save(p_username TEXT, p_name TEXT, p_sharing BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me    UUID := public.friend_me();
  v_user  TEXT := ltrim(lower(btrim(COALESCE(p_username, ''))), '@');
  v_name  TEXT := btrim(regexp_replace(COALESCE(p_name, ''), '\s+', ' ', 'g'));
  v_plain TEXT := translate(v_user, '._', '');
  v_had   TEXT := (SELECT p.username FROM public.friend_profiles p WHERE p.user_id = v_me);
  v_next  TEXT;
BEGIN
  IF NOT public.friend_try(v_me) THEN RETURN jsonb_build_object('result', 'slow'); END IF;
  -- The username they have stays allowed as it is: only a new one is checked.
  IF v_had IS DISTINCT FROM v_user THEN
    IF v_had IS NOT NULL THEN
      v_next := public.friend_rename(v_me);
      IF v_next = 'plan' THEN RETURN jsonb_build_object('result', 'plan'); END IF;
      IF v_next::timestamptz > NOW() THEN RETURN jsonb_build_object('result', 'not_yet'); END IF;
    END IF;
    IF v_user !~ '^[a-z][a-z0-9._]{2,19}$' OR char_length(v_plain) < 3 THEN RETURN jsonb_build_object('result', 'bad_username'); END IF;
    IF NOT public.friend_word_ok(v_user) THEN RETURN jsonb_build_object('result', 'not_available'); END IF;
    IF v_plain ~ '^(soma|somastudy|the)?(admin|administrator|support|help|helpdesk|staff|team|official|moderator|mod|security|billing|founder|owner|developer)[0-9]*$'
       OR v_plain ~ '^(soma|somastudy|somaapp|somaai|berkeley|ucberkeley|stanford|stanforduniversity|everyone|anonymous|deleted|unknown|null|undefined)$' THEN
      RETURN jsonb_build_object('result', 'not_available');
    END IF;
  END IF;
  -- No addresses, links, or characters that can't be seen.
  IF char_length(v_name) NOT BETWEEN 1 AND 30 OR v_name ~ '[[:cntrl:]<>@/\\:\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]' THEN
    RETURN jsonb_build_object('result', 'bad_name');
  END IF;
  IF NOT public.friend_word_ok(v_name) THEN RETURN jsonb_build_object('result', 'bad_name'); END IF;
  BEGIN
    INSERT INTO public.friend_profiles AS p (user_id, username, name, sharing) VALUES (v_me, v_user, v_name, COALESCE(p_sharing, TRUE))
    ON CONFLICT (user_id) DO UPDATE SET username = EXCLUDED.username, name = EXCLUDED.name, sharing = EXCLUDED.sharing,
      username_at = CASE WHEN p.username = EXCLUDED.username THEN p.username_at ELSE NOW() END;
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('result', 'not_available');
  END;
  RETURN jsonb_build_object('result', 'saved', 'home', public.friends_home());
END;
$$;

REVOKE ALL ON FUNCTION public.friend_rename(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.friends_home() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.friend_save(TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.friends_home() TO authenticated;
GRANT EXECUTE ON FUNCTION public.friend_save(TEXT, TEXT, BOOLEAN) TO authenticated;
