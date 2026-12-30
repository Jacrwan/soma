-- Run this in your Supabase SQL editor:
-- Dashboard → SQL Editor → New query → paste → Run
--
-- Friends, 2026-12-29: usernames, friend requests, and who is studying now.
--
-- What a friend can see
--   · Your name, username and school team, and while your timer runs, the
--     subject and how long. Never a task, a grade, your calendar or your email.
--   · Nothing at all until you pick a username yourself, and nothing about
--     studying while "Show friends when I'm studying" is off.
--   · A timer left running stops showing 4 hours after it was last started.
-- How people become friends
--   · By username: one asks, the other accepts. The whole username has to be
--     typed, so nobody can page through who is on Soma. Looking someone up
--     shows their name, not their school or whether they're studying.
--   · By invite link: whoever signs up with it is a friend straight away, and
--     someone already on Soma confirms with one tap.
--   · Ignoring a request is silent. Blocking ends the friendship, and from
--     then on neither can find the other. Someone you removed has to ask
--     again: your invite link no longer makes them a friend by itself.
-- Limits: 60 look-ups, requests and changes an hour, 50 requests waiting, 200
-- friends.
--
-- friend_profiles  a student's username, name and whether they share
-- friendships      one row per pair: asked, ignored, friends or removed
-- friend_blocks    who blocked whom
-- friend_tries     how many look-ups and changes this hour
--
-- Four new tables, nine functions, and one trigger on referrals that makes a
-- friend's sign-up a friendship. No existing row changes. Safe to run twice.
-- Needs referrals_support_migration.sql and school_waitlist_migration.sql.
-- Until it runs, the app shows no Friends page.

CREATE TABLE IF NOT EXISTS friend_profiles (
  user_id    UUID        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username   TEXT        NOT NULL CHECK (username ~ '^[a-z][a-z0-9._]{2,19}$'),
  -- jordan.k, jordan_k and jordank are one username, so nobody can pose as another.
  plain      TEXT        GENERATED ALWAYS AS (translate(username, '._', '')) STORED UNIQUE CHECK (char_length(plain) >= 3),
  name       TEXT        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 30),
  sharing    BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS friendships (
  asker      UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  other      UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  state      TEXT        NOT NULL CHECK (state IN ('asked', 'ignored', 'friends', 'removed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (asker, other),
  CHECK (asker <> other)
);
CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_idx ON friendships (LEAST(asker, other), GREATEST(asker, other));
CREATE INDEX IF NOT EXISTS friendships_other_idx ON friendships (other);

CREATE TABLE IF NOT EXISTS friend_blocks (
  user_id    UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  blocked_id UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, blocked_id)
);
CREATE INDEX IF NOT EXISTS friend_blocks_blocked_idx ON friend_blocks (blocked_id);

CREATE TABLE IF NOT EXISTS friend_tries (
  user_id UUID        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  hour    TIMESTAMPTZ NOT NULL,
  tries   INT         NOT NULL
);

-- Nobody reads or writes these from the app; the functions below do.
ALTER TABLE friend_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE friendships     ENABLE ROW LEVEL SECURITY;
ALTER TABLE friend_blocks   ENABLE ROW LEVEL SECURITY;
ALTER TABLE friend_tries    ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON friend_profiles, friendships, friend_blocks, friend_tries FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON friend_profiles, friendships, friend_blocks, friend_tries TO service_role;

-- Who is asking. Signed in on Soma itself: apps a student connects can't.
CREATE OR REPLACE FUNCTION public.friend_me()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR (auth.jwt() ->> 'client_id') IS NOT NULL THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  RETURN auth.uid();
END;
$$;

-- Counts one try, and says whether it's still under this hour's limit.
CREATE OR REPLACE FUNCTION public.friend_try(p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
SET search_path = ''
AS $$
  INSERT INTO public.friend_tries AS t (user_id, hour, tries) VALUES (p_user, date_trunc('hour', NOW()), 1)
  ON CONFLICT (user_id) DO UPDATE
    SET tries = CASE WHEN t.hour = EXCLUDED.hour THEN t.tries + 1 ELSE 1 END, hour = EXCLUDED.hour
  RETURNING tries <= 60;
$$;

-- Words nobody should be shown as someone's name, also when spelled with
-- numbers. Kept to ones that aren't part of real names.
CREATE OR REPLACE FUNCTION public.friend_word_ok(p_text TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT regexp_replace(translate(lower(p_text), '013457@$', 'oieastas'), '[^a-z]', '', 'g')
    !~ '(fuck|cunt|nigger|nigga|faggot|tranny|retard|rapist|hitler|slut|whore|pedophile)';
$$;

-- Everything the Friends page and the widget show.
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
    me AS (SELECT p.username, p.name, p.sharing FROM public.friend_profiles p WHERE p.user_id = v_me)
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

-- Picks or changes the student's username, name and sharing.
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
BEGIN
  IF NOT public.friend_try(v_me) THEN RETURN jsonb_build_object('result', 'slow'); END IF;
  IF v_user !~ '^[a-z][a-z0-9._]{2,19}$' OR char_length(v_plain) < 3 THEN RETURN jsonb_build_object('result', 'bad_username'); END IF;
  -- No addresses, links, or characters that can't be seen.
  IF char_length(v_name) NOT BETWEEN 1 AND 30 OR v_name ~ '[[:cntrl:]<>@/\\:\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]' THEN
    RETURN jsonb_build_object('result', 'bad_name');
  END IF;
  IF NOT public.friend_word_ok(v_user) THEN RETURN jsonb_build_object('result', 'not_available'); END IF;
  IF NOT public.friend_word_ok(v_name) THEN RETURN jsonb_build_object('result', 'bad_name'); END IF;
  IF v_plain ~ '^(soma|somastudy|the)?(admin|administrator|support|help|helpdesk|staff|team|official|moderator|mod|security|billing|founder|owner|developer)[0-9]*$'
     OR v_plain ~ '^(soma|somastudy|somaapp|somaai|berkeley|ucberkeley|stanford|stanforduniversity|everyone|anonymous|deleted|unknown|null|undefined)$' THEN
    RETURN jsonb_build_object('result', 'not_available');
  END IF;
  BEGIN
    INSERT INTO public.friend_profiles AS p (user_id, username, name, sharing) VALUES (v_me, v_user, v_name, COALESCE(p_sharing, TRUE))
    ON CONFLICT (user_id) DO UPDATE SET username = EXCLUDED.username, name = EXCLUDED.name, sharing = EXCLUDED.sharing;
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('result', 'not_available');
  END;
  RETURN jsonb_build_object('result', 'saved', 'home', public.friends_home());
END;
$$;

-- The account behind a username or an invite code. Null when there is none, or
-- when either has blocked the other.
CREATE OR REPLACE FUNCTION public.friend_who(p_me UUID, p_username TEXT, p_code TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT x.user_id FROM (
    SELECT p.user_id FROM public.friend_profiles p WHERE p_username IS NOT NULL AND p.plain = translate(ltrim(lower(btrim(p_username)), '@'), '._', '')
    UNION ALL
    SELECT c.user_id FROM public.referral_codes c WHERE p_username IS NULL AND c.code = lower(btrim(p_code))
  ) x
  WHERE NOT EXISTS (SELECT 1 FROM public.friend_blocks b
    WHERE (b.user_id = p_me AND b.blocked_id = x.user_id) OR (b.user_id = x.user_id AND b.blocked_id = p_me))
  LIMIT 1;
$$;

-- Looks one person up, by their whole username or their invite link's code.
CREATE OR REPLACE FUNCTION public.friend_find(p_username TEXT DEFAULT NULL, p_code TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me  UUID := public.friend_me();
  v_who UUID;
BEGIN
  IF NOT public.friend_try(v_me) THEN RETURN jsonb_build_object('result', 'slow'); END IF;
  v_who := public.friend_who(v_me, p_username, p_code);
  IF v_who IS NULL THEN RETURN jsonb_build_object('result', 'nobody'); END IF;
  IF v_who = v_me THEN RETURN jsonb_build_object('result', 'self'); END IF;
  RETURN jsonb_build_object('result', 'found',
    -- Null when the owner of an invite link has no username yet.
    'person', (SELECT jsonb_build_object('username', p.username, 'name', p.name) FROM public.friend_profiles p WHERE p.user_id = v_who),
    'tie', (SELECT CASE WHEN f.state = 'friends' THEN 'friends' WHEN f.asker = v_me THEN 'sent' ELSE 'asks' END
            FROM public.friendships f WHERE f.state <> 'removed' AND ((f.asker = v_me AND f.other = v_who) OR (f.asker = v_who AND f.other = v_me))));
END;
$$;

-- ask, accept, ignore, remove, block, unblock: p_who is a username.
-- join: p_who is an invite code; sharing the link was the yes from its owner.
CREATE OR REPLACE FUNCTION public.friend_act(p_action TEXT, p_who TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me     UUID := public.friend_me();
  v_who    UUID;
  v_result TEXT := 'done';
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('ask', 'accept', 'ignore', 'remove', 'block', 'unblock', 'join') THEN
    RETURN jsonb_build_object('result', 'nobody');
  END IF;
  IF NOT public.friend_try(v_me) THEN RETURN jsonb_build_object('result', 'slow'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.friend_profiles p WHERE p.user_id = v_me) THEN RETURN jsonb_build_object('result', 'no_username'); END IF;

  IF p_action = 'unblock' THEN
    DELETE FROM public.friend_blocks b USING public.friend_profiles p
      WHERE b.user_id = v_me AND b.blocked_id = p.user_id AND p.username = lower(p_who);
    RETURN jsonb_build_object('result', 'done', 'home', public.friends_home());
  END IF;

  v_who := CASE WHEN p_action = 'join' THEN public.friend_who(v_me, NULL, p_who) ELSE public.friend_who(v_me, COALESCE(p_who, ''), NULL) END;
  IF v_who IS NULL THEN RETURN jsonb_build_object('result', 'nobody', 'home', public.friends_home()); END IF;
  IF v_who = v_me THEN RETURN jsonb_build_object('result', 'self'); END IF;

  IF p_action IN ('ask', 'accept', 'join') AND EXISTS (
    SELECT 1 FROM unnest(ARRAY[v_me, v_who]) AS u
    WHERE (SELECT count(*) FROM public.friendships f WHERE u IN (f.asker, f.other) AND f.state = 'friends') >= 200) THEN
    RETURN jsonb_build_object('result', 'full');
  END IF;

  IF p_action = 'ask' THEN
    IF (SELECT count(*) FROM public.friendships f WHERE f.asker = v_me AND f.state IN ('asked', 'ignored')) >= 50 THEN
      RETURN jsonb_build_object('result', 'too_many');
    END IF;
    INSERT INTO public.friendships (asker, other, state) VALUES (v_me, v_who, 'asked') ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN
      -- They asked first: both want it. After a removal it starts over.
      UPDATE public.friendships SET state = 'friends' WHERE asker = v_who AND other = v_me AND state IN ('asked', 'ignored');
      UPDATE public.friendships SET state = 'asked', asker = v_me, other = v_who, created_at = NOW()
        WHERE state = 'removed' AND ((asker = v_me AND other = v_who) OR (asker = v_who AND other = v_me));
    END IF;
  ELSIF p_action = 'join' THEN
    INSERT INTO public.friendships (asker, other, state) VALUES (v_me, v_who, 'friends') ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN
      -- Someone the link's owner removed or ignored doesn't get back in with it.
      UPDATE public.friendships SET state = 'friends' WHERE (asker = v_who AND other = v_me) OR (asker = v_me AND other = v_who AND state = 'asked');
      UPDATE public.friendships SET state = 'asked', created_at = NOW() WHERE asker = v_me AND other = v_who AND state = 'removed';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.friendships f WHERE f.state = 'friends' AND v_me IN (f.asker, f.other) AND v_who IN (f.asker, f.other)) THEN v_result := 'asked'; END IF;
  ELSIF p_action = 'accept' THEN
    UPDATE public.friendships SET state = 'friends' WHERE asker = v_who AND other = v_me AND state <> 'removed';
    IF NOT FOUND THEN v_result := 'gone'; END IF;
  ELSIF p_action = 'ignore' THEN
    UPDATE public.friendships SET state = 'ignored' WHERE asker = v_who AND other = v_me AND state = 'asked';
  ELSIF p_action = 'remove' THEN
    DELETE FROM public.friendships WHERE asker = v_me AND other = v_who AND state IN ('asked', 'ignored');
    -- asker is now the one who was removed.
    UPDATE public.friendships SET state = 'removed', asker = v_who, other = v_me
      WHERE state = 'friends' AND ((asker = v_me AND other = v_who) OR (asker = v_who AND other = v_me));
  ELSE
    INSERT INTO public.friend_blocks (user_id, blocked_id) VALUES (v_me, v_who) ON CONFLICT DO NOTHING;
    DELETE FROM public.friendships WHERE (asker = v_me AND other = v_who) OR (asker = v_who AND other = v_me);
  END IF;
  RETURN jsonb_build_object('result', v_result, 'home', public.friends_home());
END;
$$;

-- A friend who signs up with an invite link is a friend straight away. Neither
-- sees the other until both have a username.
CREATE OR REPLACE FUNCTION public.referral_makes_friends()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.friendships (asker, other, state) VALUES (NEW.referred_user_id, NEW.referrer_user_id, 'friends') ON CONFLICT DO NOTHING;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'referral_makes_friends: %', SQLSTATE;  -- an invite still counts if this fails
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER referral_makes_friends AFTER INSERT ON referrals
  FOR EACH ROW EXECUTE FUNCTION public.referral_makes_friends();
INSERT INTO friendships (asker, other, state)
  SELECT r.referred_user_id, r.referrer_user_id, 'friends' FROM referrals r
  WHERE NOT EXISTS (SELECT 1 FROM friend_profiles)  -- the first run only: later, someone may have removed a friend
  ON CONFLICT DO NOTHING;

REVOKE ALL ON FUNCTION public.friend_me() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.friend_try(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.friend_word_ok(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.friend_who(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.referral_makes_friends() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.friends_home() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.friend_save(TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.friend_find(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.friend_act(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.friends_home() TO authenticated;
GRANT EXECUTE ON FUNCTION public.friend_save(TEXT, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.friend_find(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.friend_act(TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
