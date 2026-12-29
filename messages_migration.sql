-- Run this in your Supabase SQL editor:
-- Dashboard → SQL Editor → New query → paste → Run
--
-- Messages, 2026-12-29: write to a friend, and chat inside a study room.
--
-- Who can write to whom
--   · A direct message goes to a friend, from either school. Not to a stranger.
--     When a friendship ends, both can still read what was said, and neither
--     can write.
--   · Room chat is for the people in the room. Someone who joins later sees
--     what was said before.
--   · After a block, neither can write to the other, the conversation is gone
--     for whoever blocked, and in a room neither sees what the other writes.
--     The other person isn't told: for them it looks like the friendship ended.
-- What is kept
--   · Direct messages stay until whoever wrote them deletes them, or either
--     person deletes their account.
--   · Room chat goes with the room, once nobody has used it for 15 minutes.
--     "Goes" is when the next person makes a room or sends any message.
--   · Deleting a message deletes it for everyone. If it was reported first,
--     Soma keeps the reported copy.
--   · Nobody is told whether their message was read.
-- Reports: a copy of the message goes to message_reports and to the owner's
-- inbox in Soma, in the reporter's own conversation with the developer. Only
-- someone who can see a message can report it, once.
-- Limits: 1,000 characters a message, 30 messages a minute, 2,000 a day.
--
-- direct_chats        one row per pair, and how far each has read
-- direct_messages     what friends wrote to each other
-- live_room_messages  what was written in a room that's open now
-- message_reports     copies of reported messages
--
-- Four new tables and twelve functions. Nothing that exists changes:
-- room_messages, room_reports and the rest of an older, unused chat version
-- stay as they are. Safe to run twice. Needs friends_migration.sql,
-- study_rooms_migration.sql and referrals_support_migration.sql.
-- Until it runs, the app shows no Messages page and no room chat.

CREATE TABLE IF NOT EXISTS direct_chats (
  id       BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  one      UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  two      UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- The newest message each has had on screen.
  one_read BIGINT      NOT NULL DEFAULT 0,
  two_read BIGINT      NOT NULL DEFAULT 0,
  last_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (one, two),
  CHECK (one < two)
);
CREATE INDEX IF NOT EXISTS direct_chats_two_idx ON direct_chats (two);

CREATE TABLE IF NOT EXISTS direct_messages (
  id      BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chat_id BIGINT      NOT NULL REFERENCES direct_chats(id) ON DELETE CASCADE,
  user_id UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body    TEXT        NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  -- Made by the page, so trying again after a lost connection doesn't send twice.
  key     UUID        NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, key)
);
CREATE INDEX IF NOT EXISTS direct_messages_chat_idx ON direct_messages (chat_id, id);
CREATE INDEX IF NOT EXISTS direct_messages_user_idx ON direct_messages (user_id, sent_at);

CREATE TABLE IF NOT EXISTS live_room_messages (
  id      BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id UUID        NOT NULL REFERENCES live_rooms(id) ON DELETE CASCADE,
  user_id UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body    TEXT        NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  key     UUID        NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, key)
);
CREATE INDEX IF NOT EXISTS live_room_messages_room_idx ON live_room_messages (room_id, id);
CREATE INDEX IF NOT EXISTS live_room_messages_user_idx ON live_room_messages (user_id, sent_at);

CREATE TABLE IF NOT EXISTS message_reports (
  id         BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Who reported it, and who wrote it.
  user_id    UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  author_id  UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  place      TEXT        NOT NULL CHECK (place IN ('direct', 'room')),
  message_id BIGINT      NOT NULL,
  body       TEXT        NOT NULL,
  reason     TEXT        NOT NULL CHECK (reason IN ('mean', 'sexual', 'spam', 'other')),
  sent_at    TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, place, message_id)
);
CREATE INDEX IF NOT EXISTS message_reports_author_idx ON message_reports (author_id);

-- Nobody reads or writes these from the app; the functions below do.
ALTER TABLE direct_chats       ENABLE ROW LEVEL SECURITY;
ALTER TABLE direct_messages    ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_room_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_reports    ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON direct_chats, direct_messages, live_room_messages, message_reports FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON direct_chats, direct_messages, live_room_messages, message_reports TO service_role;

-- A message as it's kept: no blank ends, no characters that can't be seen or
-- that turn the text around. Null when there's nothing left or it's too long.
CREATE OR REPLACE FUNCTION public.chat_text(p_body TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE WHEN char_length(t.b) BETWEEN 1 AND 1000 THEN t.b END FROM (SELECT
    regexp_replace(btrim(regexp_replace(replace(COALESCE(p_body, ''), E'\r', ''),
      '[\u0001-\u0008\u000B-\u001F\u007F\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]', '', 'g'), E' \n\t'),
      E'\n{3,}', E'\n\n', 'g') AS b) t;
$$;

-- Whether this student has sent too much in the last minute or day.
CREATE OR REPLACE FUNCTION public.chat_slow(p_me UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT count(*) FILTER (WHERE m.sent_at > NOW() - INTERVAL '1 minute') >= 30 OR count(*) >= 2000 FROM (
    SELECT d.sent_at FROM public.direct_messages d WHERE d.user_id = p_me AND d.sent_at > NOW() - INTERVAL '1 day'
    UNION ALL
    SELECT r.sent_at FROM public.live_room_messages r WHERE r.user_id = p_me AND r.sent_at > NOW() - INTERVAL '1 day') m;
$$;

-- Rooms nobody has used for 15 minutes, with their chat. Skips any that
-- someone is walking into. The last thing a function does, so it never waits
-- on someone who is waiting on it.
CREATE OR REPLACE FUNCTION public.room_tidy()
RETURNS VOID
LANGUAGE sql
SET search_path = ''
AS $$
  DELETE FROM public.live_rooms WHERE id IN (
    SELECT r.id FROM public.live_rooms r WHERE r.used_at < NOW() - INTERVAL '15 minutes' FOR UPDATE SKIP LOCKED);
$$;

-- Whether two students can write to each other now.
CREATE OR REPLACE FUNCTION public.chat_can(p_me UUID, p_who UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.friendships f WHERE f.state = 'friends'
           AND ((f.asker = p_me AND f.other = p_who) OR (f.asker = p_who AND f.other = p_me)))
     AND NOT EXISTS (SELECT 1 FROM public.friend_blocks b
           WHERE (b.user_id = p_me AND b.blocked_id = p_who) OR (b.user_id = p_who AND b.blocked_id = p_me));
$$;

-- The person behind a username, if this student may open a conversation with
-- them: a friend, or someone they wrote with before and haven't blocked.
CREATE OR REPLACE FUNCTION public.chat_who(p_me UUID, p_who TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT p.user_id FROM public.friend_profiles p
  WHERE p.username = ltrim(lower(btrim(p_who)), '@') AND p.user_id <> p_me
    AND EXISTS (SELECT 1 FROM public.friend_profiles m WHERE m.user_id = p_me)
    AND NOT EXISTS (SELECT 1 FROM public.friend_blocks b WHERE b.user_id = p_me AND b.blocked_id = p.user_id)
    AND (public.chat_can(p_me, p.user_id)
      OR EXISTS (SELECT 1 FROM public.direct_chats c WHERE c.one = LEAST(p_me, p.user_id) AND c.two = GREATEST(p_me, p.user_id)));
$$;

-- Every conversation, newest first, and how many messages are waiting.
CREATE OR REPLACE FUNCTION public.chats_home()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := public.friend_me();
BEGIN
  RETURN jsonb_build_object(
    'named', EXISTS (SELECT 1 FROM public.friend_profiles p WHERE p.user_id = v_me),
    'chats', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('username', p.username, 'name', p.name, 'unread', u.unread,
               'last', jsonb_build_object('mine', l.user_id = v_me, 'text', left(l.body, 120), 'at', l.sent_at)) ORDER BY l.id DESC), '[]')
      FROM (
        SELECT c.id, CASE WHEN c.one = v_me THEN c.two ELSE c.one END AS who, CASE WHEN c.one = v_me THEN c.one_read ELSE c.two_read END AS seen
        FROM public.direct_chats c WHERE v_me IN (c.one, c.two) ORDER BY c.last_at DESC LIMIT 200) c
      JOIN public.friend_profiles p ON p.user_id = c.who
      -- One whose messages are all deleted isn't a conversation anymore.
      CROSS JOIN LATERAL (SELECT m.id, m.user_id, m.body, m.sent_at FROM public.direct_messages m WHERE m.chat_id = c.id ORDER BY m.id DESC LIMIT 1) l
      CROSS JOIN LATERAL (SELECT count(*) AS unread FROM (
        SELECT 1 FROM public.direct_messages m WHERE m.chat_id = c.id AND m.id > c.seen AND m.user_id <> v_me LIMIT 99) x) u
      WHERE EXISTS (SELECT 1 FROM public.friend_profiles m WHERE m.user_id = v_me)
        AND NOT EXISTS (SELECT 1 FROM public.friend_blocks b WHERE b.user_id = v_me AND b.blocked_id = c.who)));
END;
$$;

-- One conversation, for a page that shows it: the newest 50 messages, now read.
-- p_mark is what the page got last time; when nothing changed since, the
-- answer is only "same". p_before asks for the 50 before a message instead.
CREATE OR REPLACE FUNCTION public.chat_open(p_who TEXT, p_mark TEXT DEFAULT NULL, p_before BIGINT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me   UUID := public.friend_me();
  v_who  UUID := public.chat_who(v_me, p_who);
  v_chat BIGINT;
  v_top  BIGINT;
  v_out  JSONB;
  v_mark TEXT;
BEGIN
  IF v_who IS NULL THEN RETURN jsonb_build_object('result', 'gone'); END IF;
  SELECT c.id INTO v_chat FROM public.direct_chats c WHERE c.one = LEAST(v_me, v_who) AND c.two = GREATEST(v_me, v_who);
  SELECT jsonb_build_object(
      'person', (SELECT jsonb_build_object('username', p.username, 'name', p.name, 'school', public.room_school(v_who)) FROM public.friend_profiles p WHERE p.user_id = v_who),
      'can', public.chat_can(v_me, v_who),
      'more', count(*) > 50,
      'messages', COALESCE(jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.user_id = v_me, 'text', m.body, 'at', m.sent_at) ORDER BY m.id) FILTER (WHERE m.n <= 50), '[]')),
      max(m.id)
    INTO v_out, v_top
    FROM (SELECT d.*, row_number() OVER (ORDER BY d.id DESC) AS n FROM public.direct_messages d
          WHERE d.chat_id = v_chat AND (p_before IS NULL OR d.id < p_before) ORDER BY d.id DESC LIMIT 51) m;
  IF p_before IS NULL THEN
    UPDATE public.direct_chats c
      SET one_read = CASE WHEN c.one = v_me THEN GREATEST(c.one_read, v_top) ELSE c.one_read END,
          two_read = CASE WHEN c.two = v_me THEN GREATEST(c.two_read, v_top) ELSE c.two_read END
      WHERE c.id = v_chat AND v_top > CASE WHEN c.one = v_me THEN c.one_read ELSE c.two_read END;
  END IF;
  v_mark := md5(v_out::text);
  IF v_mark = p_mark THEN RETURN jsonb_build_object('result', 'same'); END IF;
  RETURN v_out || jsonb_build_object('result', 'done', 'mark', v_mark);
END;
$$;

-- Sends one message to a friend, and answers with the conversation.
CREATE OR REPLACE FUNCTION public.chat_say(p_who TEXT, p_body TEXT, p_key UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me   UUID := public.friend_me();
  v_who  UUID := public.chat_who(v_me, p_who);
  v_text TEXT := public.chat_text(p_body);
  v_chat BIGINT;
  v_out  JSONB;
BEGIN
  IF v_who IS NULL THEN RETURN jsonb_build_object('result', 'gone'); END IF;
  IF NOT public.chat_can(v_me, v_who) THEN RETURN jsonb_build_object('result', 'not_friends'); END IF;
  IF v_text IS NULL OR p_key IS NULL THEN RETURN jsonb_build_object('result', 'bad_text'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.direct_messages d WHERE d.user_id = v_me AND d.key = p_key) THEN
    IF public.chat_slow(v_me) THEN RETURN jsonb_build_object('result', 'slow'); END IF;
    INSERT INTO public.direct_chats AS c (one, two) VALUES (LEAST(v_me, v_who), GREATEST(v_me, v_who))
      ON CONFLICT (one, two) DO UPDATE SET last_at = NOW() RETURNING c.id INTO v_chat;
    INSERT INTO public.direct_messages (chat_id, user_id, body, key) VALUES (v_chat, v_me, v_text, p_key) ON CONFLICT DO NOTHING;
  END IF;
  v_out := public.chat_open(p_who);
  PERFORM public.room_tidy();
  RETURN v_out;
END;
$$;

-- What was written in the room this student is in: the newest 100.
CREATE OR REPLACE FUNCTION public.room_chat(p_mark TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me   UUID := public.friend_me();
  v_room UUID;
  v_out  JSONB;
  v_mark TEXT;
BEGIN
  SELECT p.room_id INTO v_room FROM public.live_room_people p WHERE p.user_id = v_me AND p.seen_at > NOW() - INTERVAL '3 minutes';
  IF v_room IS NULL THEN RETURN jsonb_build_object('result', 'gone'); END IF;
  SELECT jsonb_build_object('messages', COALESCE(jsonb_agg(jsonb_build_object(
      'id', m.id, 'mine', m.user_id = v_me, 'username', m.username, 'name', m.name, 'text', m.body, 'at', m.sent_at) ORDER BY m.id), '[]')) INTO v_out
    FROM (SELECT r.id, r.user_id, r.body, r.sent_at, f.username, f.name
      FROM public.live_room_messages r JOIN public.friend_profiles f ON f.user_id = r.user_id
      WHERE r.room_id = v_room AND NOT EXISTS (SELECT 1 FROM public.friend_blocks b
        WHERE (b.user_id = v_me AND b.blocked_id = r.user_id) OR (b.user_id = r.user_id AND b.blocked_id = v_me))
      ORDER BY r.id DESC LIMIT 100) m;
  v_mark := md5(v_room::text || v_out::text);
  IF v_mark = p_mark THEN RETURN jsonb_build_object('result', 'same'); END IF;
  RETURN v_out || jsonb_build_object('result', 'done', 'mark', v_mark);
END;
$$;

-- Writes one message in the room this student is in.
CREATE OR REPLACE FUNCTION public.room_say(p_body TEXT, p_key UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me   UUID := public.friend_me();
  v_text TEXT := public.chat_text(p_body);
  v_room UUID;
  v_out  JSONB;
BEGIN
  SELECT p.room_id INTO v_room FROM public.live_room_people p WHERE p.user_id = v_me AND p.seen_at > NOW() - INTERVAL '3 minutes';
  IF v_room IS NULL THEN RETURN jsonb_build_object('result', 'gone'); END IF;
  IF v_text IS NULL OR p_key IS NULL THEN RETURN jsonb_build_object('result', 'bad_text'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.live_room_messages r WHERE r.user_id = v_me AND r.key = p_key) THEN
    IF public.chat_slow(v_me) THEN RETURN jsonb_build_object('result', 'slow'); END IF;
    -- Not into a room that's being tidied away this moment.
    PERFORM 1 FROM public.live_rooms r WHERE r.id = v_room FOR KEY SHARE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result', 'gone'); END IF;
    INSERT INTO public.live_room_messages (room_id, user_id, body, key) VALUES (v_room, v_me, v_text, p_key) ON CONFLICT DO NOTHING;
  END IF;
  v_out := public.room_chat();
  PERFORM public.room_tidy();
  RETURN v_out;
END;
$$;

-- Deletes a message this student wrote, for everyone. p_place: direct or room.
CREATE OR REPLACE FUNCTION public.chat_unsay(p_place TEXT, p_id BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := public.friend_me();
BEGIN
  IF p_place = 'direct' THEN
    DELETE FROM public.direct_messages d WHERE d.id = p_id AND d.user_id = v_me;
  ELSIF p_place = 'room' THEN
    DELETE FROM public.live_room_messages r WHERE r.id = p_id AND r.user_id = v_me;
  END IF;
  RETURN jsonb_build_object('result', 'done');
END;
$$;

-- Keeps a copy of a message someone reported, and puts it in the owner's
-- inbox. Only Soma's server calls this, for the student who is asking.
CREATE OR REPLACE FUNCTION public.message_report(p_me UUID, p_place TEXT, p_id BIGINT, p_reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_author UUID;
  v_body   TEXT;
  v_sent   TIMESTAMPTZ;
  v_report BIGINT;
BEGIN
  IF p_reason IS NULL OR p_reason NOT IN ('mean', 'sexual', 'spam', 'other') THEN RETURN jsonb_build_object('result', 'gone'); END IF;
  IF p_place = 'direct' THEN
    SELECT d.user_id, d.body, d.sent_at INTO v_author, v_body, v_sent
      FROM public.direct_messages d JOIN public.direct_chats c ON c.id = d.chat_id
      WHERE d.id = p_id AND p_me IN (c.one, c.two) AND d.user_id <> p_me;
  ELSIF p_place = 'room' THEN
    SELECT r.user_id, r.body, r.sent_at INTO v_author, v_body, v_sent
      FROM public.live_room_messages r JOIN public.live_room_people p ON p.room_id = r.room_id AND p.user_id = p_me
      WHERE r.id = p_id AND r.user_id <> p_me;
  END IF;
  IF v_author IS NULL THEN RETURN jsonb_build_object('result', 'gone'); END IF;
  INSERT INTO public.message_reports (user_id, author_id, place, message_id, body, reason, sent_at)
    VALUES (p_me, v_author, p_place, p_id, v_body, p_reason, v_sent) ON CONFLICT DO NOTHING RETURNING id INTO v_report;
  IF v_report IS NULL THEN RETURN jsonb_build_object('result', 'again'); END IF;
  INSERT INTO public.support_messages (thread_user_id, sender, body, page) VALUES (p_me, 'user',
    'Report ' || v_report || ': a message from @' || COALESCE((SELECT f.username FROM public.friend_profiles f WHERE f.user_id = v_author), 'someone')
    || CASE p_place WHEN 'room' THEN ' in a study room' ELSE ' in a direct message' END
    || '. Reason: ' || CASE p_reason WHEN 'mean' THEN 'bullying or threats' WHEN 'sexual' THEN 'sexual' WHEN 'spam' THEN 'spam or a scam' ELSE 'something else' END
    || '.' || E'\n\n' || v_body, CASE p_place WHEN 'room' THEN '/rooms' ELSE '/messages' END);
  RETURN jsonb_build_object('result', 'done', 'report', v_report);
END;
$$;

REVOKE ALL ON FUNCTION public.chat_text(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_slow(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_tidy() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_can(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_who(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chats_home() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_open(TEXT, TEXT, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_say(TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_chat(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.room_say(TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_unsay(TEXT, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.message_report(UUID, TEXT, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chats_home() TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_open(TEXT, TEXT, BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_say(TEXT, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.room_chat(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.room_say(TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_unsay(TEXT, BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.message_report(UUID, TEXT, BIGINT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
