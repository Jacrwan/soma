-- Run this in your Supabase SQL editor:
-- Dashboard → SQL Editor → New query → paste → Run
--
-- Real camera, and removing or reporting someone, in study rooms, 2026-12-29.
-- Needs room_voice_migration.sql and messages_migration.sql.
--
-- Real camera
--   · Off unless a student turns it on. Soma's server checks their plan first
--     (api/room.ts), so has_cam below is only ever true for a plan that has it.
--   · Counted high, like voice: 30,000 bytes a second for every real camera
--     someone receives (it is sent at 25,000 at most).
--   · Pictures use far more than voices, so they stop first: at 500 GB in the
--     last 31 days. The other 300 GB are left for voices and characters, which
--     stop at 800 GB as before.
--   · To stop only cameras by hand right now:
--       INSERT INTO live_room_usage VALUES (CURRENT_DATE, 500000000000)
--       ON CONFLICT (day) DO UPDATE SET bytes = GREATEST(live_room_usage.bytes, EXCLUDED.bytes);
--   · Nothing of a picture is kept here: only whether a camera is on right now.
--
-- Removing: whoever opened a room can remove people from it. They can't come
-- back to that room, unless the same person invites them again.
--
-- Reporting: goes to the owner's inbox in Soma, in the reporter's own
-- conversation with the developer. The reported person isn't told.
--
-- live_room_removed  who may not come back to which room; goes with the room
-- person_reports     who was reported by whom, and why
--
-- Changes to what exists: two columns on live_room_lines, one on
-- live_room_people, and newer versions of seven functions. Three functions are
-- new. Safe to run twice.

ALTER TABLE live_room_people ADD COLUMN IF NOT EXISTS cam BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE live_room_lines ADD COLUMN IF NOT EXISTS has_cam BOOLEAN NOT NULL DEFAULT FALSE;
-- Bytes a second it was receiving when last counted.
ALTER TABLE live_room_lines ADD COLUMN IF NOT EXISTS rate INT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS live_room_removed (
  room_id    UUID        NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
  user_id    UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  removed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX IF NOT EXISTS live_room_removed_user_idx ON live_room_removed (user_id);

CREATE TABLE IF NOT EXISTS person_reports (
  id          BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Who reported, and whom.
  user_id     UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  reported_id UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  room        TEXT        NOT NULL,
  reason      TEXT        NOT NULL CHECK (reason IN ('mean', 'sexual', 'spam', 'other')),
  said        TEXT        NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS person_reports_user_idx ON person_reports (user_id, created_at);
CREATE INDEX IF NOT EXISTS person_reports_reported_idx ON person_reports (reported_id);

-- Nobody reads or writes these from the app; the functions below do.
ALTER TABLE live_room_removed ENABLE ROW LEVEL SECURITY;
ALTER TABLE person_reports    ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON live_room_removed, person_reports FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON live_room_removed, person_reports TO service_role;

-- Whether there is room left for real cameras: under 500 GB in the last 31 days.
CREATE OR REPLACE FUNCTION public.room_video_left()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(SUM(u.bytes), 0) < 500000000000 FROM public.live_room_usage u WHERE u.day > (NOW() AT TIME ZONE 'UTC')::date - 32;
$$;

CREATE OR REPLACE FUNCTION public.room_removed(p_who UUID, p_room UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.live_room_removed x WHERE x.room_id = p_room AND x.user_id = p_who);
$$;

-- The room this student is in, with everyone else in it. Null when in none.
-- New: `mine` (they opened it), `cam` (a real camera is on), and `*` in `wire`
-- when there is a camera to receive.
CREATE OR REPLACE FUNCTION public.room_here(p_me UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object('id', r.id, 'name', r.name, 'school', r.school, 'open', r.open, 'mine', COALESCE(r.made_by = p_me, FALSE),
    'people', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'username', f.username, 'name', f.name, 'school', public.room_school(p.user_id), 'character', p.character,
        'away', p.seen_at < NOW() - INTERVAL '90 seconds',
        'mic', p.mic AND COALESCE(l.has_mic, FALSE),
        'cam', p.cam AND COALESCE(l.has_cam, FALSE) AND v.may,
        'wire', CASE WHEN l.ready THEN left(md5(l.session), 12) || CASE WHEN l.has_mic THEN '+' ELSE '' END || CASE WHEN l.has_cam AND v.may THEN '*' ELSE '' END ELSE '' END,
        'studying', CASE WHEN f.sharing THEN (
          SELECT jsonb_build_object(
            'subject', left(COALESCE(a.subject_name, ''), 80),
            'seconds', LEAST(86400, GREATEST(0, a.accumulated_seconds) + GREATEST(0, EXTRACT(EPOCH FROM NOW() - a.start_time)))::int)
          FROM public.active_timer a
          WHERE a.user_id = p.user_id AND NOT a.is_paused
            AND a.start_time BETWEEN NOW() - INTERVAL '4 hours' AND NOW() + INTERVAL '5 minutes') END
        ) ORDER BY p.joined_at, f.username), '[]')
      FROM public.room_people(r.id) p JOIN public.friend_profiles f ON f.user_id = p.user_id
      LEFT JOIN public.room_lines() l ON l.user_id = p.user_id
      CROSS JOIN (SELECT public.room_video_left() AS may) v
      WHERE p.user_id <> p_me
        AND NOT EXISTS (SELECT 1 FROM public.friend_blocks b
          WHERE (b.user_id = p_me AND b.blocked_id = p.user_id) OR (b.user_id = p.user_id AND b.blocked_id = p_me))),
    'invited', (SELECT COALESCE(jsonb_agg(f.username ORDER BY f.username), '[]')
                FROM public.live_room_invites i JOIN public.friend_profiles f ON f.user_id = i.user_id
                WHERE i.room_id = r.id AND i.from_id = p_me))
  FROM public.live_room_people m JOIN public.live_rooms r ON r.id = m.room_id
  WHERE m.user_id = p_me AND m.seen_at > NOW() - INTERVAL '3 minutes';
$$;

-- Everything the Study rooms page shows. New: `removed`, and without those rooms.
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
    -- The rooms they were removed from lately, so their page can say why they're out.
    'removed', (SELECT COALESCE(jsonb_agg(x.room_id), '[]') FROM public.live_room_removed x WHERE x.user_id = v_me AND x.removed_at > NOW() - INTERVAL '1 hour'),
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
        AND NOT public.room_blocked(v_me, r.id) AND NOT public.room_removed(v_me, r.id)),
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
        WHERE r.school = v_school AND (r.open OR r.made_by = v_me) AND c.count > 0 AND NOT public.room_blocked(v_me, r.id) AND NOT public.room_removed(v_me, r.id)
        ORDER BY friends DESC, c.count DESC, r.created_at
        LIMIT 50) x) END);
END;
$$;

-- Sits down in a room. New: not one they were removed from.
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
  -- The same answer for a room that's gone, one they may not enter or were removed from, and one with someone they can't be with.
  IF v_room.id IS NULL
     OR NOT COALESCE((v_room.open AND v_room.school = public.room_school(v_me)) OR v_room.made_by = v_me
       OR EXISTS (SELECT 1 FROM public.live_room_people p WHERE p.room_id = p_room AND p.user_id = v_me)
       OR EXISTS (SELECT 1 FROM public.live_room_invites i WHERE i.room_id = p_room AND i.user_id = v_me), FALSE)
     OR public.room_blocked(v_me, p_room) OR public.room_removed(v_me, p_room) THEN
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

-- "Still here". New: p_cam, their real camera is on; it is counted too.
DROP FUNCTION IF EXISTS public.room_beat(TEXT, BOOLEAN, BIGINT);
CREATE OR REPLACE FUNCTION public.room_beat(p_character TEXT, p_mic BOOLEAN DEFAULT NULL, p_bytes BIGINT DEFAULT 0, p_cam BOOLEAN DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me    UUID := public.friend_me();
  v_room  UUID;
  v_line  public.live_room_lines;
  v_secs  NUMERIC;
  v_rate  NUMERIC;
  v_heard INT;
  v_seen  INT;
BEGIN
  SELECT p.room_id INTO v_room FROM public.live_room_people p WHERE p.user_id = v_me AND p.seen_at > NOW() - INTERVAL '3 minutes';
  -- The room before the person, the order joining takes them in, so the two never wait on each other.
  UPDATE public.live_rooms SET used_at = NOW() WHERE id = v_room AND used_at < NOW() - INTERVAL '2 minutes';
  UPDATE public.live_room_people p
    SET seen_at = NOW(), mic = COALESCE(p_mic, p.mic), cam = COALESCE(p_cam, p.cam),
        character = CASE WHEN p_character ~ '^[a-z]{1,16}(\.[a-z]{1,16}){7}$' THEN p_character ELSE p.character END
    WHERE p.user_id = v_me AND p.room_id = v_room;

  SELECT * INTO v_line FROM public.live_room_lines l WHERE l.session = (SELECT s.session FROM public.room_lines() s WHERE s.user_id = v_me) FOR UPDATE;
  IF v_line.session IS NOT NULL THEN
    v_secs := GREATEST(0, EXTRACT(EPOCH FROM NOW() - v_line.counted_at));
    SELECT count(*), count(*) FILTER (WHERE l.has_cam), COALESCE(SUM(3000 + CASE WHEN p.mic THEN 8000 ELSE 0 END + CASE WHEN p.cam AND l.has_cam THEN 30000 ELSE 0 END), 0) INTO v_heard, v_seen, v_rate
      FROM public.room_lines() l JOIN public.live_room_people p ON p.user_id = l.user_id
      WHERE l.room_id = v_room AND l.user_id <> v_me;
    -- What a browser reports can only raise the count, and only so far, so nobody can use it to shut voice off for everyone.
    PERFORM public.room_spend(GREATEST(v_secs * v_rate, LEAST(COALESCE(p_bytes, 0), v_secs * 64000 * GREATEST(1, v_heard + v_seen))));
    UPDATE public.live_room_lines SET counted_at = NOW(), rate = v_rate WHERE session = v_line.session;
  END IF;
  RETURN jsonb_build_object('result', 'done', 'room', public.room_here(v_me), 'voice', public.room_budget_left(), 'camera', public.room_video_left(),
    'removed', (SELECT COALESCE(jsonb_agg(x.room_id), '[]') FROM public.live_room_removed x WHERE x.user_id = v_me AND x.removed_at > NOW() - INTERVAL '1 hour'));
END;
$$;

-- New: `remove`, for whoever opened the room. p_who is a username. Says 'done'
-- also when there is no such person.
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
    -- Whoever removed them may change their mind.
    DELETE FROM public.live_room_removed x WHERE x.room_id = v_room AND x.user_id = v_who AND EXISTS (SELECT 1 FROM public.live_rooms r WHERE r.id = v_room AND r.made_by = v_me);
    -- Someone who said no isn't asked again about the same room, and the inviter isn't told.
    INSERT INTO public.live_room_invites (room_id, user_id, from_id) VALUES (v_room, v_who, v_me) ON CONFLICT DO NOTHING;
  ELSIF p_action = 'remove' THEN
    SELECT p.room_id INTO v_room FROM public.live_room_people p WHERE p.user_id = v_me AND p.seen_at > NOW() - INTERVAL '3 minutes';
    -- Holding the room's row, so nobody it removes is walking in at the same moment.
    PERFORM 1 FROM public.live_rooms r WHERE r.id = v_room AND r.made_by = v_me FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_yours', 'home', public.rooms_home()); END IF;
    -- Also someone who just left, so nobody can hop in and out.
    SELECT f.user_id INTO v_who FROM public.friend_profiles f WHERE f.username = lower(btrim(p_who)) AND f.user_id <> v_me;
    IF v_who IS NOT NULL THEN
      INSERT INTO public.live_room_removed AS x (room_id, user_id) VALUES (v_room, v_who) ON CONFLICT (room_id, user_id) DO UPDATE SET removed_at = NOW();
      DELETE FROM public.live_room_people p WHERE p.user_id = v_who AND p.room_id = v_room;
      DELETE FROM public.live_room_invites i WHERE i.user_id = v_who AND i.room_id = v_room;
    END IF;
  ELSE
    RETURN jsonb_build_object('result', 'closed', 'home', public.rooms_home());
  END IF;
  RETURN jsonb_build_object('result', 'done', 'home', public.rooms_home());
END;
$$;

-- For Soma's server only (api/room.ts), as before. New: p_cam, their real camera
-- was allowed and added. The server checks the plan before it says so.
DROP FUNCTION IF EXISTS public.room_line(UUID, TEXT, BOOLEAN, BOOLEAN);
CREATE OR REPLACE FUNCTION public.room_line(p_me UUID, p_open TEXT DEFAULT NULL, p_ready BOOLEAN DEFAULT FALSE, p_mic BOOLEAN DEFAULT FALSE, p_cam BOOLEAN DEFAULT FALSE)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_room UUID;
  v_mine public.live_room_lines;
  v_left BOOLEAN := public.room_budget_left();
  v_see  BOOLEAN := public.room_video_left();
BEGIN
  SELECT p.room_id INTO v_room FROM public.live_room_people p
    WHERE p.user_id = p_me AND p.seen_at > NOW() - INTERVAL '3 minutes' AND public.room_school(p_me) IS NOT NULL;
  IF v_room IS NOT NULL AND v_left THEN
    IF p_open IS NOT NULL THEN
      INSERT INTO public.live_room_lines (session, user_id, room_id, opened_at) VALUES (p_open, p_me, v_room, clock_timestamp());
      UPDATE public.live_room_people p SET mic = FALSE, cam = FALSE WHERE p.user_id = p_me AND (p.mic OR p.cam);
    END IF;
    SELECT * INTO v_mine FROM public.room_lines() l WHERE l.user_id = p_me;
    IF (p_ready AND NOT v_mine.ready) OR (p_mic AND NOT v_mine.has_mic) OR (p_cam AND NOT v_mine.has_cam) THEN
      UPDATE public.live_room_lines l SET ready = l.ready OR p_ready, has_mic = l.has_mic OR p_mic, has_cam = l.has_cam OR p_cam WHERE l.session = v_mine.session;
    END IF;
  END IF;
  RETURN jsonb_build_object(
    'may', CASE WHEN NOT v_left THEN 'limit' WHEN v_room IS NULL THEN 'closed' ELSE 'yes' END,
    'mine', v_mine.session,
    -- Whether real cameras may be sent now, and whether theirs has been allowed.
    'camera', v_see, 'cam', COALESCE(v_mine.has_cam, FALSE),
    'others', (SELECT COALESCE(jsonb_agg(jsonb_build_object('username', f.username, 'session', l.session, 'mic', l.has_mic, 'cam', l.has_cam AND v_see)), '[]')
      FROM public.room_lines() l JOIN public.friend_profiles f ON f.user_id = l.user_id
      WHERE l.room_id = v_room AND l.user_id <> p_me AND l.ready
        AND NOT EXISTS (SELECT 1 FROM public.friend_blocks b WHERE (b.user_id = p_me AND b.blocked_id = l.user_id) OR (b.user_id = l.user_id AND b.blocked_id = p_me))),
    -- In the same room, but one blocked the other since: neither may go on receiving the other.
    'apart', (SELECT COALESCE(jsonb_agg(l.session), '[]')
      FROM public.room_lines() l
      WHERE l.room_id = v_room AND l.user_id <> p_me
        AND EXISTS (SELECT 1 FROM public.friend_blocks b WHERE (b.user_id = p_me AND b.blocked_id = l.user_id) OR (b.user_id = l.user_id AND b.blocked_id = p_me))),
    -- This room's first. Past the limit, every line.
    'shut', (SELECT COALESCE(jsonb_agg(x.session), '[]') FROM (
      SELECT l.session FROM public.live_room_lines l
      WHERE NOT v_left OR l.session NOT IN (SELECT s.session FROM public.room_lines() s)
      ORDER BY (l.room_id = v_room) DESC NULLS LAST, l.opened_at LIMIT 8) x));
END;
$$;

-- New: counts what it was receiving when last counted, if that's more than five voices.
CREATE OR REPLACE FUNCTION public.room_shut(p_session TEXT, p_was_open BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_since TIMESTAMPTZ;
  v_rate  INT;
BEGIN
  DELETE FROM public.live_room_lines l WHERE l.session = p_session RETURNING l.counted_at, l.rate INTO v_since, v_rate;
  IF v_since IS NULL THEN RETURN; END IF;
  PERFORM public.room_spend(GREATEST(5 * 11000, v_rate) * LEAST(GREATEST(0, EXTRACT(EPOCH FROM NOW() - v_since)), CASE WHEN p_was_open THEN 86400 * 31 ELSE 180 END));
END;
$$;

-- For Soma's server only (api/_support.ts). One report about the same person
-- every 10 minutes, 20 a day. Works for someone who has just left, too.
CREATE OR REPLACE FUNCTION public.room_report(p_me UUID, p_who TEXT, p_reason TEXT, p_said TEXT DEFAULT '')
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_room   public.live_rooms;
  v_who    UUID;
  v_name   TEXT;
  v_on     TEXT;
  v_said   TEXT := COALESCE(public.chat_text(left(COALESCE(p_said, ''), 1000)), '');
  v_report BIGINT;
BEGIN
  SELECT r.* INTO v_room FROM public.live_room_people p JOIN public.live_rooms r ON r.id = p.room_id WHERE p.user_id = p_me;
  SELECT f.user_id, f.username INTO v_who, v_name FROM public.friend_profiles f WHERE f.username = lower(btrim(p_who)) AND f.user_id <> p_me;
  IF v_room.id IS NULL OR v_who IS NULL OR p_reason IS NULL OR p_reason NOT IN ('mean', 'sexual', 'spam', 'other') THEN RETURN jsonb_build_object('result', 'gone'); END IF;
  -- Pressed twice, or a flood of them.
  PERFORM pg_advisory_xact_lock(hashtextextended('room_report' || p_me::text, 0));
  IF EXISTS (SELECT 1 FROM public.person_reports x WHERE x.user_id = p_me AND x.reported_id = v_who AND x.created_at > NOW() - INTERVAL '10 minutes')
     OR (SELECT count(*) FROM public.person_reports x WHERE x.user_id = p_me AND x.created_at > NOW() - INTERVAL '1 day') >= 20 THEN
    RETURN jsonb_build_object('result', 'again');
  END IF;
  SELECT CASE WHEN p.cam THEN 'Their real camera is on. ' ELSE '' END || CASE WHEN p.mic THEN 'Their mic is on. ' ELSE '' END INTO v_on
    FROM public.live_room_people p WHERE p.user_id = v_who AND p.room_id = v_room.id;
  INSERT INTO public.person_reports (user_id, reported_id, room, reason, said) VALUES (p_me, v_who, v_room.name, p_reason, v_said) RETURNING id INTO v_report;
  INSERT INTO public.support_messages (thread_user_id, sender, body, page) VALUES (p_me, 'user',
    'Report R' || v_report || ': @' || v_name || ' in the study room “' || v_room.name || '”. Reason: '
    || CASE p_reason WHEN 'mean' THEN 'bullying or threats' WHEN 'sexual' THEN 'sexual' WHEN 'spam' THEN 'spam or a scam' ELSE 'something else' END || '. '
    || COALESCE(v_on, 'They had already left. ') || CASE WHEN v_said = '' THEN '' ELSE E'\n\n' || v_said END, '/rooms');
  RETURN jsonb_build_object('result', 'done', 'report', 'R' || v_report);
END;
$$;

REVOKE ALL ON FUNCTION public.room_video_left() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_removed(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_here(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rooms_home() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_join(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_beat(TEXT, BOOLEAN, BIGINT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_act(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_line(UUID, TEXT, BOOLEAN, BOOLEAN, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_shut(TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_report(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rooms_home() TO authenticated;
GRANT EXECUTE ON FUNCTION public.room_join(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.room_beat(TEXT, BOOLEAN, BIGINT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.room_act(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.room_line(UUID, TEXT, BOOLEAN, BOOLEAN, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.room_shut(TEXT, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.room_video_left() TO service_role;
GRANT EXECUTE ON FUNCTION public.room_report(UUID, TEXT, TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
