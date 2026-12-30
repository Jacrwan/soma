-- Run this in your Supabase SQL editor:
-- Dashboard → SQL Editor → New query → paste → Run
--
-- Voice and moving characters in study rooms, 2026-12-29.
-- Needs study_rooms_migration.sql.
--
-- Voice and the face numbers go through Cloudflare. The first 1,000 GB it sends
-- out each month are free; after that it charges $0.05 a GB and has no switch
-- to stop by itself. So Soma keeps its own count here and stops at 800 GB.
--
-- The limit
--   · Counted high: 3,000 bytes a second for every face someone receives
--     (measured: about 1,600) and 8,000 for every voice (measured: about 5,000).
--     If a browser says it received more than that, the larger number counts.
--   · Added up over the last 31 days, so any billing month is covered whichever
--     day it starts on.
--   · At 800 GB nobody can connect, and everyone connected is told to stop at
--     their next check-in, within 15 seconds. The rooms themselves stay open:
--     seats, characters, names and timers cost nothing.
--   · If the count can't be read, nobody can connect.
--   · To stop voice by hand right now:
--       INSERT INTO live_room_usage VALUES (CURRENT_DATE, 800000000000)
--       ON CONFLICT (day) DO UPDATE SET bytes = live_room_usage.bytes + EXCLUDED.bytes;
--
-- live_room_lines  who is connected, and to which room. Only Soma's server and
--                  the functions below read it. A line whose owner left the
--                  room is closed at Cloudflare, so nobody can stay and listen.
-- live_room_usage  one number per day. No names.
--
-- Changes to what exists: live_room_people gets one column (mic is on),
-- room_here says whose mic is on, and room_beat is replaced by one that also
-- counts. Nothing about anyone's voice or face is kept. Safe to run twice.

ALTER TABLE live_room_people ADD COLUMN IF NOT EXISTS mic BOOLEAN NOT NULL DEFAULT FALSE;

-- A deleted account leaves only the connection's own id, so it can still be closed.
CREATE TABLE IF NOT EXISTS live_room_lines (
  session    TEXT        PRIMARY KEY CHECK (session ~ '^[A-Za-z0-9_-]{8,128}$'),
  user_id    UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  room_id    UUID        NOT NULL,
  ready      BOOLEAN     NOT NULL DEFAULT FALSE,
  has_mic    BOOLEAN     NOT NULL DEFAULT FALSE,
  opened_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  counted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS live_room_lines_user_idx ON live_room_lines (user_id);
CREATE INDEX IF NOT EXISTS live_room_lines_room_idx ON live_room_lines (room_id);

CREATE TABLE IF NOT EXISTS live_room_usage (
  day   DATE   PRIMARY KEY,
  bytes BIGINT NOT NULL DEFAULT 0 CHECK (bytes >= 0)
);

ALTER TABLE live_room_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_room_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON live_room_lines, live_room_usage FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON live_room_lines, live_room_usage TO service_role;

-- Whether there is room left under 800 GB in the last 31 days.
CREATE OR REPLACE FUNCTION public.room_budget_left()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(SUM(u.bytes), 0) < 800000000000 FROM public.live_room_usage u WHERE u.day > (NOW() AT TIME ZONE 'UTC')::date - 32;
$$;

CREATE OR REPLACE FUNCTION public.room_spend(p_bytes NUMERIC)
RETURNS VOID
LANGUAGE sql
SET search_path = ''
AS $$
  INSERT INTO public.live_room_usage AS u (day, bytes) VALUES ((NOW() AT TIME ZONE 'UTC')::date, GREATEST(0, CEIL(p_bytes))::bigint)
  ON CONFLICT (day) DO UPDATE SET bytes = u.bytes + EXCLUDED.bytes;
$$;

-- The lines that should be open: the newest of each person who is in that room now.
CREATE OR REPLACE FUNCTION public.room_lines()
RETURNS SETOF public.live_room_lines
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT DISTINCT ON (l.user_id) l.* FROM public.live_room_lines l
  JOIN public.live_room_people p ON p.user_id = l.user_id AND p.room_id = l.room_id AND p.seen_at > NOW() - INTERVAL '3 minutes'
  ORDER BY l.user_id, l.opened_at DESC, l.session;
$$;

-- The room this student is in, with everyone else in it. Null when in none.
-- New: `mic`, and `wire`, which changes when there is something new to connect to.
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
        'mic', p.mic AND COALESCE(l.has_mic, FALSE),
        'wire', CASE WHEN l.ready THEN left(md5(l.session), 12) || CASE WHEN l.has_mic THEN '+' ELSE '' END ELSE '' END,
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
      WHERE p.user_id <> p_me
        AND NOT EXISTS (SELECT 1 FROM public.friend_blocks b
          WHERE (b.user_id = p_me AND b.blocked_id = p.user_id) OR (b.user_id = p.user_id AND b.blocked_id = p_me))),
    'invited', (SELECT COALESCE(jsonb_agg(f.username ORDER BY f.username), '[]')
                FROM public.live_room_invites i JOIN public.friend_profiles f ON f.user_id = i.user_id
                WHERE i.room_id = r.id AND i.from_id = p_me))
  FROM public.live_room_people m JOIN public.live_rooms r ON r.id = m.room_id
  WHERE m.user_id = p_me AND m.seen_at > NOW() - INTERVAL '3 minutes';
$$;

-- "Still here", every 15 seconds from an open room. Answers with the room, or
-- null once they've been out of it for 3 minutes. While they're connected it
-- also counts what Cloudflare sent them since last time.
--   p_mic    their mic is on. Null from a page that isn't connected.
--   p_bytes  what their browser says it received since last time.
DROP FUNCTION IF EXISTS public.room_beat(TEXT);
CREATE OR REPLACE FUNCTION public.room_beat(p_character TEXT, p_mic BOOLEAN DEFAULT NULL, p_bytes BIGINT DEFAULT 0)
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
BEGIN
  SELECT p.room_id INTO v_room FROM public.live_room_people p WHERE p.user_id = v_me AND p.seen_at > NOW() - INTERVAL '3 minutes';
  -- The room before the person, the order joining takes them in, so the two never wait on each other.
  UPDATE public.live_rooms SET used_at = NOW() WHERE id = v_room AND used_at < NOW() - INTERVAL '2 minutes';
  UPDATE public.live_room_people p
    SET seen_at = NOW(), mic = COALESCE(p_mic, p.mic),
        character = CASE WHEN p_character ~ '^[a-z]{1,16}(\.[a-z]{1,16}){7}$' THEN p_character ELSE p.character END
    WHERE p.user_id = v_me AND p.room_id = v_room;

  SELECT * INTO v_line FROM public.live_room_lines l WHERE l.session = (SELECT s.session FROM public.room_lines() s WHERE s.user_id = v_me) FOR UPDATE;
  IF v_line.session IS NOT NULL THEN
    v_secs := GREATEST(0, EXTRACT(EPOCH FROM NOW() - v_line.counted_at));
    SELECT count(*), COALESCE(SUM(3000 + CASE WHEN p.mic THEN 8000 ELSE 0 END), 0) INTO v_heard, v_rate
      FROM public.room_lines() l JOIN public.live_room_people p ON p.user_id = l.user_id
      WHERE l.room_id = v_room AND l.user_id <> v_me;
    -- What a browser reports can only raise the count, and only so far, so nobody can use it to shut voice off for everyone.
    PERFORM public.room_spend(GREATEST(v_secs * v_rate, LEAST(COALESCE(p_bytes, 0), v_secs * 64000 * GREATEST(1, v_heard))));
    UPDATE public.live_room_lines SET counted_at = NOW() WHERE session = v_line.session;
  END IF;
  RETURN jsonb_build_object('result', 'done', 'room', public.room_here(v_me), 'voice', public.room_budget_left());
END;
$$;

-- For Soma's server only (api/room.ts). Whether this student may be connected,
-- with whom, and which lines have to be closed.
--   p_open   a new connection to write down for them
--   p_ready  their connection can now be received by others
--   p_mic    their mic has been added to it
CREATE OR REPLACE FUNCTION public.room_line(p_me UUID, p_open TEXT DEFAULT NULL, p_ready BOOLEAN DEFAULT FALSE, p_mic BOOLEAN DEFAULT FALSE)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_room UUID;
  v_mine public.live_room_lines;
  v_left BOOLEAN := public.room_budget_left();
BEGIN
  SELECT p.room_id INTO v_room FROM public.live_room_people p
    WHERE p.user_id = p_me AND p.seen_at > NOW() - INTERVAL '3 minutes' AND public.room_school(p_me) IS NOT NULL;
  IF v_room IS NOT NULL AND v_left THEN
    IF p_open IS NOT NULL THEN
      INSERT INTO public.live_room_lines (session, user_id, room_id, opened_at) VALUES (p_open, p_me, v_room, clock_timestamp());
      UPDATE public.live_room_people p SET mic = FALSE WHERE p.user_id = p_me AND p.mic;
    END IF;
    SELECT * INTO v_mine FROM public.room_lines() l WHERE l.user_id = p_me;
    IF (p_ready AND NOT v_mine.ready) OR (p_mic AND NOT v_mine.has_mic) THEN
      UPDATE public.live_room_lines l SET ready = l.ready OR p_ready, has_mic = l.has_mic OR p_mic WHERE l.session = v_mine.session;
    END IF;
  END IF;
  RETURN jsonb_build_object(
    'may', CASE WHEN NOT v_left THEN 'limit' WHEN v_room IS NULL THEN 'closed' ELSE 'yes' END,
    'mine', v_mine.session,
    'others', (SELECT COALESCE(jsonb_agg(jsonb_build_object('username', f.username, 'session', l.session, 'mic', l.has_mic)), '[]')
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

-- For Soma's server only, once Cloudflare has closed a line. If it was still
-- open, all the time since the last count is added, as if five people had been
-- talking; if it had ended by itself, at most 3 minutes.
CREATE OR REPLACE FUNCTION public.room_shut(p_session TEXT, p_was_open BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_since TIMESTAMPTZ;
BEGIN
  DELETE FROM public.live_room_lines l WHERE l.session = p_session RETURNING l.counted_at INTO v_since;
  IF v_since IS NULL THEN RETURN; END IF;
  PERFORM public.room_spend(5 * 11000 * LEAST(GREATEST(0, EXTRACT(EPOCH FROM NOW() - v_since)), CASE WHEN p_was_open THEN 86400 * 31 ELSE 180 END));
END;
$$;

REVOKE ALL ON FUNCTION public.room_budget_left() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_spend(NUMERIC) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_lines() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_here(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_beat(TEXT, BOOLEAN, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_line(UUID, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_shut(TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.room_beat(TEXT, BOOLEAN, BIGINT) TO authenticated;
-- The server calls the last two as itself, so it needs the ones they use.
GRANT EXECUTE ON FUNCTION public.room_line(UUID, TEXT, BOOLEAN, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.room_shut(TEXT, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.room_budget_left() TO service_role;
GRANT EXECUTE ON FUNCTION public.room_spend(NUMERIC) TO service_role;
GRANT EXECUTE ON FUNCTION public.room_lines() TO service_role;
GRANT EXECUTE ON FUNCTION public.room_school(UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
