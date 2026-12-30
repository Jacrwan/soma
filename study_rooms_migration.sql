-- Run this in your Supabase SQL editor:
-- Dashboard → SQL Editor → New query → paste → Run
--
-- Study rooms, 2026-12-29: make a room for a class, join one, invite friends.
--
-- Who can use rooms
--   · Only someone who proved a school email with a code and picked a username.
--   · A room open to its school can be joined by anyone from that school.
--     An invite-only room, or another school's room, needs an invite.
--   · Only someone in the room can invite, and only their own friends.
--   · Up to 6 people. Two people never get the last seat at the same time.
--   · If either of two people blocked the other, neither is put in a room
--     with the other, and neither sees that the other's room exists.
-- What others see
--   · Before joining: the room's name, how many are in it, their characters,
--     and which of your own friends are there. No other names.
--   · In the room: each person's name, username, school team and character,
--     and while their timer runs, the subject and how long. Nothing about
--     studying when "Show friends when I'm studying" is off. Never a task, a
--     grade, an email or an account id.
-- What is kept
--   · Who is in a room right now, nothing about past rooms. Someone whose page
--     has been closed for 3 minutes is out. A room nobody has used for 15
--     minutes is deleted with its invites the next time anyone makes a room.
-- Limits: making, joining and inviting count toward the same 60 an hour as
-- looking people up on Friends.
--
-- live_rooms         a room: its name, school, and who can join
-- live_room_people   who is in which room now (one room per person)
-- live_room_invites  who is invited where, and whether they said no
--
-- Three new tables and ten functions. Nothing that exists changes: study_rooms,
-- room_members and the rest of an older, unused chat version stay as they are. Safe to
-- run twice. Needs friends_migration.sql. No video or voice goes through this.
-- To close rooms for everyone, take ROOMS off in Vercel; these can stay.

CREATE TABLE IF NOT EXISTS live_rooms (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  school     TEXT        NOT NULL,
  name       TEXT        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  open       BOOLEAN     NOT NULL,
  made_by    UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  used_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS live_rooms_school_idx ON live_rooms (school);
CREATE INDEX IF NOT EXISTS live_rooms_used_idx ON live_rooms (used_at);
CREATE INDEX IF NOT EXISTS live_rooms_made_by_idx ON live_rooms (made_by);

CREATE TABLE IF NOT EXISTS live_room_people (
  user_id   UUID        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  room_id   UUID        NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
  character TEXT        NOT NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  seen_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS live_room_people_room_idx ON live_room_people (room_id);

CREATE TABLE IF NOT EXISTS live_room_invites (
  room_id    UUID        NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
  user_id    UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  from_id    UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  declined   BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX IF NOT EXISTS live_room_invites_user_idx ON live_room_invites (user_id);
CREATE INDEX IF NOT EXISTS live_room_invites_from_idx ON live_room_invites (from_id);

-- Nobody reads or writes these from the app; the functions below do.
ALTER TABLE live_rooms        ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_room_people  ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_room_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON live_rooms, live_room_people, live_room_invites FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON live_rooms, live_room_people, live_room_invites TO service_role;

-- The school whose email this student proved they have. The newest, if several.
CREATE OR REPLACE FUNCTION public.room_school(p_user UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT w.school FROM public.school_waitlist w WHERE w.user_id = p_user ORDER BY w.joined_at DESC LIMIT 1;
$$;

-- Who is in a room now: seen in the last 3 minutes. A page in the background
-- can only report once a minute.
CREATE OR REPLACE FUNCTION public.room_people(p_room UUID)
RETURNS SETOF public.live_room_people
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT * FROM public.live_room_people p WHERE p.room_id = p_room AND p.seen_at > NOW() - INTERVAL '3 minutes';
$$;

-- Whether someone in the room has blocked this student, or the other way round.
CREATE OR REPLACE FUNCTION public.room_blocked(p_me UUID, p_room UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.room_people(p_room) p JOIN public.friend_blocks b
    ON (b.user_id = p_me AND b.blocked_id = p.user_id) OR (b.user_id = p.user_id AND b.blocked_id = p_me));
$$;

-- The room this student is in, with everyone else in it. Null when in none.
CREATE OR REPLACE FUNCTION public.room_here(p_me UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object('id', r.id, 'name', r.name, 'school', r.school, 'open', r.open,
    'people', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'username', f.username, 'name', f.name, 'school', public.room_school(p.user_id), 'character', p.character,
        'away', p.seen_at < NOW() - INTERVAL '90 seconds',
        'studying', CASE WHEN f.sharing THEN (
          SELECT jsonb_build_object(
            'subject', left(COALESCE(a.subject_name, ''), 80),
            'seconds', LEAST(86400, GREATEST(0, a.accumulated_seconds) + GREATEST(0, EXTRACT(EPOCH FROM NOW() - a.start_time)))::int)
          FROM public.active_timer a
          WHERE a.user_id = p.user_id AND NOT a.is_paused
            AND a.start_time BETWEEN NOW() - INTERVAL '4 hours' AND NOW() + INTERVAL '5 minutes') END
        ) ORDER BY p.joined_at, f.username), '[]')
      FROM public.room_people(r.id) p JOIN public.friend_profiles f ON f.user_id = p.user_id
      WHERE p.user_id <> p_me
        AND NOT EXISTS (SELECT 1 FROM public.friend_blocks b
          WHERE (b.user_id = p_me AND b.blocked_id = p.user_id) OR (b.user_id = p.user_id AND b.blocked_id = p_me))),
    'invited', (SELECT COALESCE(jsonb_agg(f.username ORDER BY f.username), '[]')
                FROM public.live_room_invites i JOIN public.friend_profiles f ON f.user_id = i.user_id
                WHERE i.room_id = r.id AND i.from_id = p_me))
  FROM public.live_room_people m JOIN public.live_rooms r ON r.id = m.room_id
  WHERE m.user_id = p_me AND m.seen_at > NOW() - INTERVAL '3 minutes';
$$;

-- Everything the Study rooms page shows.
CREATE OR REPLACE FUNCTION public.rooms_home()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me     UUID := public.friend_me();
  v_school TEXT := public.room_school(v_me);
  v_named  BOOLEAN := EXISTS (SELECT 1 FROM public.friend_profiles p WHERE p.user_id = v_me);
BEGIN
  RETURN jsonb_build_object(
    'school', v_school,
    'named', v_named,
    'room', public.room_here(v_me),
    'invites', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'school', r.school, 'from', f.name,
               'count', (SELECT count(*) FROM public.room_people(r.id))) ORDER BY i.created_at DESC), '[]')
      FROM public.live_room_invites i
      JOIN public.live_rooms r ON r.id = i.room_id
      JOIN public.friend_profiles f ON f.user_id = i.from_id
      WHERE i.user_id = v_me AND NOT i.declined
        AND EXISTS (SELECT 1 FROM public.room_people(r.id))
        AND NOT EXISTS (SELECT 1 FROM public.room_people(r.id) p WHERE p.user_id = v_me)
        AND NOT EXISTS (SELECT 1 FROM public.friend_blocks b WHERE (b.user_id = v_me AND b.blocked_id = i.from_id) OR (b.user_id = i.from_id AND b.blocked_id = v_me))
        AND NOT public.room_blocked(v_me, r.id)),
    'rooms', CASE WHEN v_school IS NULL OR NOT v_named THEN '[]' ELSE (
      SELECT COALESCE(jsonb_agg(x.room ORDER BY x.friends DESC, x.count DESC, x.created_at), '[]') FROM (
        SELECT r.created_at, c.count, jsonb_array_length(c.friends) AS friends,
          jsonb_build_object('id', r.id, 'name', r.name, 'count', c.count, 'friends', c.friends, 'characters', c.characters) AS room
        FROM public.live_rooms r
        CROSS JOIN LATERAL (
          SELECT count(*) AS count,
            COALESCE(jsonb_agg(p.character ORDER BY p.joined_at), '[]') AS characters,
            COALESCE(jsonb_agg(f.name ORDER BY f.name) FILTER (WHERE EXISTS (
              SELECT 1 FROM public.friendships t WHERE t.state = 'friends'
                AND ((t.asker = v_me AND t.other = p.user_id) OR (t.asker = p.user_id AND t.other = v_me)))), '[]') AS friends
          FROM public.room_people(r.id) p JOIN public.friend_profiles f ON f.user_id = p.user_id) c
        WHERE r.school = v_school AND (r.open OR r.made_by = v_me) AND c.count > 0 AND NOT public.room_blocked(v_me, r.id)
        ORDER BY friends DESC, c.count DESC, r.created_at
        LIMIT 50) x) END);
END;
$$;

-- What this student still has to do before rooms, or null. Counts one try.
CREATE OR REPLACE FUNCTION public.room_stop(p_me UUID, p_character TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NOT public.friend_try(p_me) THEN RETURN 'slow'; END IF;
  IF public.room_school(p_me) IS NULL THEN RETURN 'no_school'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.friend_profiles p WHERE p.user_id = p_me) THEN RETURN 'no_username'; END IF;
  -- One of the characters Soma can draw: eight short words (src/lib/character.ts).
  IF COALESCE(p_character, '') !~ '^[a-z]{1,16}(\.[a-z]{1,16}){7}$' THEN RETURN 'bad_character'; END IF;
  RETURN NULL;
END;
$$;

-- Sits down in a room, getting up from any other. Whoever holds the room's row
-- goes first, so six seats are six people.
CREATE OR REPLACE FUNCTION public.room_join(p_room UUID, p_character TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me   UUID := public.friend_me();
  v_stop TEXT := public.room_stop(v_me, p_character);
  v_room public.live_rooms;
BEGIN
  IF v_stop IS NOT NULL THEN RETURN jsonb_build_object('result', v_stop); END IF;
  SELECT * INTO v_room FROM public.live_rooms r WHERE r.id = p_room FOR UPDATE;
  -- The same answer for a room that's gone, one they may not enter, and one with someone they can't be with.
  IF v_room.id IS NULL
     OR NOT COALESCE((v_room.open AND v_room.school = public.room_school(v_me)) OR v_room.made_by = v_me
       OR EXISTS (SELECT 1 FROM public.live_room_people p WHERE p.room_id = p_room AND p.user_id = v_me)
       OR EXISTS (SELECT 1 FROM public.live_room_invites i WHERE i.room_id = p_room AND i.user_id = v_me), FALSE)
     OR public.room_blocked(v_me, p_room) THEN
    RETURN jsonb_build_object('result', 'closed', 'home', public.rooms_home());
  END IF;
  DELETE FROM public.live_room_people p WHERE p.room_id = p_room AND p.seen_at <= NOW() - INTERVAL '3 minutes' AND p.user_id <> v_me;
  IF (SELECT count(*) FROM public.live_room_people p WHERE p.room_id = p_room AND p.user_id <> v_me) >= 6 THEN
    RETURN jsonb_build_object('result', 'full', 'home', public.rooms_home());
  END IF;
  INSERT INTO public.live_room_people AS p (user_id, room_id, character) VALUES (v_me, p_room, p_character)
  ON CONFLICT (user_id) DO UPDATE
    SET joined_at = CASE WHEN p.room_id = EXCLUDED.room_id THEN p.joined_at ELSE NOW() END,
        room_id = EXCLUDED.room_id, character = EXCLUDED.character, seen_at = NOW();
  UPDATE public.live_rooms SET used_at = NOW() WHERE id = p_room;
  RETURN jsonb_build_object('result', 'done', 'home', public.rooms_home());
END;
$$;

-- Makes a room at the student's school and sits them in it.
CREATE OR REPLACE FUNCTION public.room_make(p_name TEXT, p_open BOOLEAN, p_character TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me   UUID := public.friend_me();
  v_stop TEXT := public.room_stop(v_me, p_character);
  v_name TEXT := btrim(regexp_replace(COALESCE(p_name, ''), '\s+', ' ', 'g'));
  v_room UUID;
BEGIN
  IF v_stop IS NOT NULL THEN RETURN jsonb_build_object('result', v_stop); END IF;
  -- No addresses, links, or characters that can't be seen.
  IF char_length(v_name) NOT BETWEEN 1 AND 40 OR v_name ~ '[[:cntrl:]<>@\\\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]'
     OR v_name ~* '(://|www\.|\.(com|net|org|edu|io|gg|me|co|ly|app)\y)' OR NOT public.friend_word_ok(v_name) THEN
    RETURN jsonb_build_object('result', 'bad_name');
  END IF;
  -- Tidy up rooms everyone has left. Skips any that someone is walking into.
  DELETE FROM public.live_rooms WHERE id IN (
    SELECT r.id FROM public.live_rooms r WHERE r.used_at < NOW() - INTERVAL '15 minutes' FOR UPDATE SKIP LOCKED);
  INSERT INTO public.live_rooms (school, name, open, made_by) VALUES (public.room_school(v_me), v_name, COALESCE(p_open, FALSE), v_me) RETURNING id INTO v_room;
  INSERT INTO public.live_room_people (user_id, room_id, character) VALUES (v_me, v_room, p_character)
  ON CONFLICT (user_id) DO UPDATE SET room_id = EXCLUDED.room_id, character = EXCLUDED.character, joined_at = NOW(), seen_at = NOW();
  RETURN jsonb_build_object('result', 'done', 'home', public.rooms_home());
END;
$$;

-- "Still here", every 15 seconds from an open room. Answers with the room, or
-- null once they've been out of it for 3 minutes.
CREATE OR REPLACE FUNCTION public.room_beat(p_character TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me   UUID := public.friend_me();
  v_room UUID;
BEGIN
  SELECT p.room_id INTO v_room FROM public.live_room_people p WHERE p.user_id = v_me AND p.seen_at > NOW() - INTERVAL '3 minutes';
  -- The room before the person, the order joining takes them in, so the two never wait on each other.
  UPDATE public.live_rooms SET used_at = NOW() WHERE id = v_room AND used_at < NOW() - INTERVAL '2 minutes';
  UPDATE public.live_room_people p
    SET seen_at = NOW(), character = CASE WHEN p_character ~ '^[a-z]{1,16}(\.[a-z]{1,16}){7}$' THEN p_character ELSE p.character END
    WHERE p.user_id = v_me AND p.room_id = v_room;
  RETURN jsonb_build_object('result', 'done', 'room', public.room_here(v_me));
END;
$$;

-- leave: gets up. invite: p_who is a friend's username. decline: p_who is the
-- room's id; whoever invited them isn't told.
CREATE OR REPLACE FUNCTION public.room_act(p_action TEXT, p_who TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me   UUID := public.friend_me();
  v_who  UUID;
  v_room UUID;
BEGIN
  IF p_action = 'leave' THEN
    DELETE FROM public.live_room_people p WHERE p.user_id = v_me;
  ELSIF p_action = 'decline' THEN
    UPDATE public.live_room_invites i SET declined = TRUE WHERE i.user_id = v_me AND i.room_id::text = p_who;
  ELSIF p_action = 'invite' THEN
    IF NOT public.friend_try(v_me) THEN RETURN jsonb_build_object('result', 'slow'); END IF;
    SELECT p.room_id INTO v_room FROM public.live_room_people p WHERE p.user_id = v_me AND p.seen_at > NOW() - INTERVAL '3 minutes';
    IF v_room IS NULL THEN RETURN jsonb_build_object('result', 'closed', 'home', public.rooms_home()); END IF;
    v_who := public.friend_who(v_me, COALESCE(p_who, ''), NULL);
    IF NOT EXISTS (SELECT 1 FROM public.friendships f WHERE f.state = 'friends'
                   AND ((f.asker = v_me AND f.other = v_who) OR (f.asker = v_who AND f.other = v_me))) THEN
      RETURN jsonb_build_object('result', 'not_friends', 'home', public.rooms_home());
    END IF;
    -- Someone who said no isn't asked again about the same room, and the inviter isn't told.
    INSERT INTO public.live_room_invites (room_id, user_id, from_id) VALUES (v_room, v_who, v_me) ON CONFLICT DO NOTHING;
  ELSE
    RETURN jsonb_build_object('result', 'closed', 'home', public.rooms_home());
  END IF;
  RETURN jsonb_build_object('result', 'done', 'home', public.rooms_home());
END;
$$;

REVOKE ALL ON FUNCTION public.room_school(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_people(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_blocked(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_here(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_stop(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rooms_home() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_make(TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_join(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_beat(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_act(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rooms_home() TO authenticated;
GRANT EXECUTE ON FUNCTION public.room_make(TEXT, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.room_join(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.room_beat(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.room_act(TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
