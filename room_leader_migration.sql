-- Run this in your Supabase SQL editor:
-- Dashboard → SQL Editor → New query → paste → Run
--
-- A leader for every study room, 2026-12-29. Needs room_camera_migration.sql.
--
-- What the leader does
--   · Picks the background, which is now the same for everyone in the room.
--   · Can remove people. Before, only whoever opened the room could.
--   · Can make someone else in the room the leader.
-- Who it is
--   · Whoever opens the room. It starts with the background of their character.
--   · When the leader leaves, or their page has been gone for 3 minutes, the
--     person who has been there longest. The old one doesn't get it back by
--     returning; whoever leads now can hand it over.
--   · Whoever opened a room can still always come back to it, unless removed.
--
-- Changes to what exists: two columns on live_rooms, and newer versions of four
-- functions (room_here, room_make, room_beat, room_act). One function is new.
-- Nothing is deleted. Pages opened before this go on working. Safe to run twice.

-- Empty for rooms that are open right now: everyone keeps their own until the leader picks one.
ALTER TABLE live_rooms ADD COLUMN IF NOT EXISTS scene TEXT CHECK (scene ~ '^[a-z]{1,16}$');
ALTER TABLE live_rooms ADD COLUMN IF NOT EXISTS leader UUID REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS live_rooms_leader_idx ON live_rooms (leader);

-- Who leads a room now: the one noted, while they're in it. Otherwise whoever
-- has been there longest, first among those whose page is answering.
CREATE OR REPLACE FUNCTION public.room_leader(p_room UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT p.user_id FROM public.room_people(p_room) p JOIN public.live_rooms r ON r.id = p.room_id
  ORDER BY COALESCE(p.user_id = r.leader, FALSE) DESC, p.seen_at < NOW() - INTERVAL '90 seconds', p.joined_at, p.user_id LIMIT 1;
$$;

-- The room this student is in. New: `scene`, `leader` (a username, or null when
-- that's this student or someone they can't see), and `mine` now means they lead it.
CREATE OR REPLACE FUNCTION public.room_here(p_me UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object('id', r.id, 'name', r.name, 'school', r.school, 'open', r.open, 'scene', r.scene, 'mine', COALESCE(w.leader = p_me, FALSE),
    'leader', (SELECT f.username FROM public.friend_profiles f WHERE f.user_id = w.leader AND w.leader <> p_me
      AND NOT EXISTS (SELECT 1 FROM public.friend_blocks b
        WHERE (b.user_id = p_me AND b.blocked_id = w.leader) OR (b.user_id = w.leader AND b.blocked_id = p_me))),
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
  CROSS JOIN LATERAL (SELECT public.room_leader(r.id) AS leader) w
  WHERE m.user_id = p_me AND m.seen_at > NOW() - INTERVAL '3 minutes';
$$;

-- Makes a room. New: whoever makes it leads it, and it starts with their background.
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
  INSERT INTO public.live_rooms (school, name, open, made_by, leader, scene)
    -- The eighth word of a character is the place it is shown in.
    VALUES (public.room_school(v_me), v_name, COALESCE(p_open, FALSE), v_me, v_me, split_part(p_character, '.', 8)) RETURNING id INTO v_room;
  INSERT INTO public.live_room_people (user_id, room_id, character) VALUES (v_me, v_room, p_character)
  ON CONFLICT (user_id) DO UPDATE SET room_id = EXCLUDED.room_id, character = EXCLUDED.character, joined_at = NOW(), seen_at = NOW();
  RETURN jsonb_build_object('result', 'done', 'home', public.rooms_home());
END;
$$;

-- "Still here". New: passes the lead on when the leader is gone.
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
  v_was   UUID;
  v_lead  UUID;
BEGIN
  SELECT p.room_id INTO v_room FROM public.live_room_people p WHERE p.user_id = v_me AND p.seen_at > NOW() - INTERVAL '3 minutes';
  -- The room before the person, the order joining takes them in, so the two never wait on each other.
  UPDATE public.live_rooms SET used_at = NOW() WHERE id = v_room AND used_at < NOW() - INTERVAL '2 minutes';
  -- The leader is gone: whoever leads now keeps it, also when the old one comes back.
  -- Only if nobody handed it over in the meantime.
  SELECT r.leader INTO v_was FROM public.live_rooms r WHERE r.id = v_room;
  v_lead := public.room_leader(v_room);
  IF v_lead IS DISTINCT FROM v_was THEN
    UPDATE public.live_rooms r SET leader = v_lead WHERE r.id = v_room AND r.leader IS NOT DISTINCT FROM v_was;
  END IF;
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

-- New: `scene`, p_who is a background; `lead`, p_who is the next leader's
-- username; and those two and `remove` are for the leader.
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
    SELECT p.room_id INTO v_room FROM public.live_room_people p WHERE p.user_id = v_me;
    PERFORM 1 FROM public.live_rooms r WHERE r.id = v_room FOR UPDATE;
    DELETE FROM public.live_room_people p WHERE p.user_id = v_me;
    UPDATE public.live_rooms r SET leader = public.room_leader(v_room) WHERE r.id = v_room;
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
    -- The leader may change their mind.
    DELETE FROM public.live_room_removed x WHERE x.room_id = v_room AND x.user_id = v_who AND public.room_leader(v_room) = v_me;
    -- Someone who said no isn't asked again about the same room, and the inviter isn't told.
    INSERT INTO public.live_room_invites (room_id, user_id, from_id) VALUES (v_room, v_who, v_me) ON CONFLICT DO NOTHING;
  ELSIF p_action IN ('remove', 'scene', 'lead') THEN
    SELECT p.room_id INTO v_room FROM public.live_room_people p WHERE p.user_id = v_me AND p.seen_at > NOW() - INTERVAL '3 minutes';
    -- Holding the room's row, so nobody it removes is walking in at the same moment, and nobody else becomes leader.
    PERFORM 1 FROM public.live_rooms r WHERE r.id = v_room FOR UPDATE;
    IF v_room IS NULL OR public.room_leader(v_room) IS DISTINCT FROM v_me THEN RETURN jsonb_build_object('result', 'not_yours', 'home', public.rooms_home()); END IF;
    IF p_action = 'scene' THEN
      IF COALESCE(p_who, '') !~ '^[a-z]{1,16}$' THEN RETURN jsonb_build_object('result', 'bad_scene', 'home', public.rooms_home()); END IF;
      UPDATE public.live_rooms r SET scene = p_who WHERE r.id = v_room;
    ELSIF p_action = 'lead' THEN
      -- Someone who is here and whom they can see. The same answer for anyone else.
      SELECT p.user_id INTO v_who FROM public.room_people(v_room) p JOIN public.friend_profiles f ON f.user_id = p.user_id
        WHERE f.username = lower(btrim(p_who)) AND p.user_id <> v_me
          AND NOT EXISTS (SELECT 1 FROM public.friend_blocks b WHERE (b.user_id = v_me AND b.blocked_id = p.user_id) OR (b.user_id = p.user_id AND b.blocked_id = v_me));
      IF v_who IS NULL THEN RETURN jsonb_build_object('result', 'left', 'home', public.rooms_home()); END IF;
      UPDATE public.live_rooms r SET leader = v_who WHERE r.id = v_room;
    ELSE
      -- Also someone who just left, so nobody can hop in and out.
      SELECT f.user_id INTO v_who FROM public.friend_profiles f WHERE f.username = lower(btrim(p_who)) AND f.user_id <> v_me;
      IF v_who IS NOT NULL THEN
        INSERT INTO public.live_room_removed AS x (room_id, user_id) VALUES (v_room, v_who) ON CONFLICT (room_id, user_id) DO UPDATE SET removed_at = NOW();
        DELETE FROM public.live_room_people p WHERE p.user_id = v_who AND p.room_id = v_room;
        DELETE FROM public.live_room_invites i WHERE i.user_id = v_who AND i.room_id = v_room;
      END IF;
    END IF;
  ELSE
    RETURN jsonb_build_object('result', 'closed', 'home', public.rooms_home());
  END IF;
  RETURN jsonb_build_object('result', 'done', 'home', public.rooms_home());
END;
$$;

REVOKE ALL ON FUNCTION public.room_leader(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_here(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_make(TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_beat(TEXT, BOOLEAN, BIGINT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_act(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.room_make(TEXT, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.room_beat(TEXT, BOOLEAN, BIGINT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.room_act(TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
