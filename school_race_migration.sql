-- Run this in your Supabase SQL editor:
-- Dashboard → SQL Editor → New query → paste → Run
--
-- The school-vs-school race, 2026-12-29: study hours per school, per week and
-- for the season, plus the student's own share.
--
-- What counts
--   · Time from Soma's timer. Time typed in by hand doesn't: the timer gives
--     its sessions their own kind of id (TimerContext.tsx), typed-in ones not.
--   · From the moment the student's school email was checked.
--   · On days when both schools are in session, by their official calendars.
--     A session counts on the day it started, Pacific time.
-- Limits, so a timer left running or a made-up row can't win a week
--   · One session counts for at most 4 hours, one student for 10 hours a day.
--   · Two sessions at once count once.
--   · A session has to be saved within 3 days of ending, and can't end later
--     than it was saved. The database stamps the time of saving itself.
--   · A week can change until the week after it ends. Then it's final.
-- What anyone can see
--   · Whole hours per school, and only once 5 people have joined it, so a
--     total can't be read as one person's hours. Your own time only for you.
--
-- schools           the schools in the race and who each one races
-- school_terms      when each school is in session. New dates are new rows
-- school_week_hours each school's total per week, worked out at most once a minute
--
-- Three new tables, five functions, and one trigger on timer_sessions that
-- only sets created_at. No existing row changes. Safe to run twice. Needs
-- school_waitlist_migration.sql. Until it runs, the page says the race isn't
-- open yet.

CREATE TABLE IF NOT EXISTS schools (
  school TEXT PRIMARY KEY CHECK (school ~ '^[a-z0-9.-]{3,253}$'),
  rival  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS school_terms (
  school TEXT NOT NULL REFERENCES schools(school) ON DELETE CASCADE,
  season TEXT NOT NULL,
  name   TEXT NOT NULL,
  starts DATE NOT NULL,
  ends   DATE NOT NULL CHECK (ends >= starts),
  PRIMARY KEY (school, starts)
);

CREATE TABLE IF NOT EXISTS school_week_hours (
  school       TEXT        NOT NULL REFERENCES schools(school) ON DELETE CASCADE,
  season       TEXT        NOT NULL,
  week         DATE        NOT NULL,
  seconds      BIGINT      NOT NULL,
  refreshed_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (school, week)
);

-- registrar.berkeley.edu (2026-27 calendar) and studentservices.stanford.edu
-- (future academic calendars), both read 2026-12-29. Finals included.
INSERT INTO schools (school, rival) VALUES
  ('berkeley.edu', 'stanford.edu'), ('stanford.edu', 'berkeley.edu')
ON CONFLICT (school) DO UPDATE SET rival = EXCLUDED.rival;
INSERT INTO school_terms (school, season, name, starts, ends) VALUES
  ('berkeley.edu', 'Spring 2027', 'Spring semester', '2027-01-19', '2027-05-14'),
  ('stanford.edu', 'Spring 2027', 'Winter quarter',  '2027-01-04', '2027-03-19'),
  ('stanford.edu', 'Spring 2027', 'Spring quarter',  '2027-03-29', '2027-06-09')
ON CONFLICT (school, starts) DO UPDATE SET season = EXCLUDED.season, name = EXCLUDED.name, ends = EXCLUDED.ends;

-- Nobody reads or writes these from the app; the functions below do.
ALTER TABLE schools           ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_terms      ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_week_hours ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON schools, school_terms, school_week_hours FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON schools, school_terms, school_week_hours TO service_role;

-- When a session was saved, by the database's clock. Students write their own
-- rows, so without this the time of saving could be made up. Only for saves
-- from the app: scripts run in this editor keep the time they set.
CREATE OR REPLACE FUNCTION public.timer_session_saved_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    NEW.created_at := CASE WHEN TG_OP = 'INSERT' THEN NOW() ELSE OLD.created_at END;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS timer_session_saved_at ON timer_sessions;
CREATE TRIGGER timer_session_saved_at BEFORE INSERT OR UPDATE ON timer_sessions
  FOR EACH ROW EXECUTE FUNCTION public.timer_session_saved_at();

-- The days that count: a school and its rival are both in session.
CREATE OR REPLACE FUNCTION public.school_race_days()
RETURNS TABLE (school TEXT, season TEXT, day DATE)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH terms AS (
    SELECT t.school, t.season, range_agg(daterange(t.starts, t.ends, '[]')) AS days
    FROM public.school_terms t GROUP BY 1, 2
  )
  SELECT s.school, a.season, d::date
  FROM public.schools s
  JOIN terms a ON a.school = s.school
  JOIN terms b ON b.school = s.rival AND b.season = a.season
  CROSS JOIN LATERAL unnest(a.days * b.days) AS span
  CROSS JOIN LATERAL generate_series(lower(span)::timestamp, (upper(span) - 1)::timestamp, INTERVAL '1 day') AS d;
$$;

-- Counted seconds per school and week, from the week starting p_from (a
-- Monday) on. For everyone, or for one student.
CREATE OR REPLACE FUNCTION public.school_race_seconds(p_from DATE, p_user UUID)
RETURNS TABLE (school TEXT, week DATE, seconds BIGINT)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH members AS (
    -- One school per student: the newest address wins, as on the team page.
    SELECT DISTINCT ON (w.user_id) w.user_id, w.school, w.joined_at
    FROM public.school_waitlist w
    WHERE w.user_id IS NOT NULL AND (p_user IS NULL OR w.user_id = p_user)
    ORDER BY w.user_id, w.joined_at DESC
  ),
  sessions AS (
    SELECT m.user_id, m.school,
           (t.start_time AT TIME ZONE 'America/Los_Angeles')::date AS day,
           tstzrange(t.start_time, t.end_time) AS span,
           LEAST(GREATEST(t.duration_seconds, 0), EXTRACT(EPOCH FROM t.end_time - t.start_time), 4 * 3600) AS seconds
    FROM members m
    JOIN public.timer_sessions t ON t.user_id = m.user_id
    WHERE t.date >= p_from - 1                               -- the index; the real day is worked out above
      AND t.start_time >= m.joined_at
      AND t.end_time > t.start_time
      AND substr(t.id::text, 15, 1) = '5'                    -- from the timer, not typed in
      AND t.end_time <= t.created_at + INTERVAL '5 minutes'  -- a laptop's clock can run a little ahead
      AND t.created_at <= t.end_time + INTERVAL '3 days'
  ),
  days AS (
    SELECT s.user_id, s.school, s.day, SUM(s.seconds) AS seconds, range_agg(s.span) AS spans
    FROM sessions s GROUP BY 1, 2, 3
  )
  SELECT d.school, date_trunc('week', d.day::timestamp)::date,
         SUM(LEAST(d.seconds, 10 * 3600,
             (SELECT SUM(EXTRACT(EPOCH FROM upper(r) - lower(r))) FROM unnest(d.spans) AS r)))::bigint
  FROM days d
  JOIN public.school_race_days() c ON c.school = d.school AND c.day = d.day
  WHERE d.day >= p_from
  GROUP BY 1, 2;
$$;

-- What the page shows. A student at another school, or on no team, sees the
-- first pair.
CREATE OR REPLACE FUNCTION public.school_race()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid    UUID := auth.uid();
  v_today  DATE := (NOW() AT TIME ZONE 'America/Los_Angeles')::date;
  v_mine   TEXT;
  v_home   TEXT;
  v_pair   TEXT[];
  v_season TEXT;
  v_first  DATE;
  v_last   DATE;
  v_from   DATE;
  v_ready  TEXT[];
  v_done   TIMESTAMPTZ;
BEGIN
  -- Signed in on Soma itself: apps a student connects can't ask.
  IF v_uid IS NULL OR (auth.jwt() ->> 'client_id') IS NOT NULL THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;

  SELECT w.school INTO v_mine FROM public.school_waitlist w
    WHERE w.user_id = v_uid ORDER BY w.joined_at DESC LIMIT 1;
  SELECT s.school, ARRAY[s.school, s.rival] INTO v_home, v_pair FROM public.schools s
    ORDER BY (s.school = v_mine) DESC NULLS LAST, s.school LIMIT 1;

  -- The season on now, else the next one, else the last.
  SELECT d.season, min(d.day), max(d.day) INTO v_season, v_first, v_last
    FROM public.school_race_days() d WHERE d.school = v_home
    GROUP BY d.season
    ORDER BY (max(d.day) >= v_today) DESC, abs(min(d.day) - v_today) LIMIT 1;
  IF v_season IS NULL THEN RETURN NULL; END IF;

  -- Work the totals out again if they're over a minute old: the weeks since
  -- last time, and the one before. Only one visitor does it; the rest see the
  -- last ones.
  SELECT max(h.refreshed_at) INTO v_done FROM public.school_week_hours h
    WHERE h.school = ANY(v_pair) AND h.season = v_season;
  IF v_today >= v_first AND (v_done IS NULL OR v_done < NOW() - INTERVAL '1 minute')
     AND pg_try_advisory_xact_lock(hashtext('school_race:' || v_season || ':' || LEAST(v_pair[1], v_pair[2]))) THEN
    v_from := CASE WHEN v_done IS NULL THEN date_trunc('week', v_first::timestamp)::date
                   ELSE date_trunc('week', v_done AT TIME ZONE 'America/Los_Angeles')::date - 7 END;
    INSERT INTO public.school_week_hours AS h (school, season, week, seconds, refreshed_at)
    SELECT w.school, v_season, w.week, COALESCE(c.seconds, 0), NOW()
    FROM (SELECT DISTINCT d.school, date_trunc('week', d.day::timestamp)::date AS week
          FROM public.school_race_days() d
          WHERE d.school = ANY(v_pair) AND d.season = v_season AND d.day <= v_today) w
    LEFT JOIN public.school_race_seconds(v_from, NULL) c ON c.school = w.school AND c.week = w.week
    WHERE w.week >= v_from
    ON CONFLICT (school, week) DO UPDATE SET seconds = EXCLUDED.seconds, refreshed_at = EXCLUDED.refreshed_at;
  END IF;

  SELECT COALESCE(array_agg(p.school), '{}') INTO v_ready FROM (
    SELECT w.school FROM public.school_waitlist w WHERE w.school = ANY(v_pair) AND w.user_id IS NOT NULL
    GROUP BY w.school HAVING count(DISTINCT w.user_id) >= 5) p;

  RETURN jsonb_build_object(
    'today', v_today, 'season', v_season, 'starts', v_first, 'ends', v_last,
    -- Today, or during a break the day it goes on.
    'next_day', (SELECT min(d.day) FROM public.school_race_days() d WHERE d.school = v_home AND d.season = v_season AND d.day >= v_today),
    'my_school', v_mine,
    'schools', (
      SELECT jsonb_agg(jsonb_build_object(
        'school', p.school,
        'need', GREATEST(0, 5 - (SELECT count(DISTINCT w.user_id) FROM public.school_waitlist w WHERE w.school = p.school)),
        'hours', CASE WHEN p.school = ANY(v_ready) THEN
          (SELECT round(COALESCE(sum(h.seconds), 0) / 3600.0)::int FROM public.school_week_hours h WHERE h.school = p.school AND h.season = v_season) END,
        'terms', (SELECT jsonb_agg(jsonb_build_object('name', t.name, 'starts', t.starts, 'ends', t.ends) ORDER BY t.starts)
                  FROM public.school_terms t WHERE t.school = p.school AND t.season = v_season)) ORDER BY p.at)
      FROM unnest(v_pair) WITH ORDINALITY AS p(school, at)),
    'weeks', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('week', w.week, 'ends', w.ends, 'hours', (
        SELECT jsonb_object_agg(p, CASE WHEN p = ANY(v_ready) THEN
          (SELECT round(h.seconds / 3600.0)::int FROM public.school_week_hours h WHERE h.school = p AND h.week = w.week) END)
        FROM unnest(v_pair) AS p)) ORDER BY w.week), '[]')
      FROM (SELECT date_trunc('week', d.day::timestamp)::date AS week, max(d.day) AS ends FROM public.school_race_days() d
            WHERE d.school = v_home AND d.season = v_season GROUP BY 1) w
      WHERE w.week <= v_today),
    'mine', CASE WHEN v_mine = v_home THEN (
      SELECT COALESCE(jsonb_object_agg(c.week, c.seconds), '{}')
      FROM public.school_race_seconds(date_trunc('week', v_first::timestamp)::date, v_uid) c
      WHERE c.week <= v_last) END);
END;
$$;

REVOKE ALL ON FUNCTION public.timer_session_saved_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.school_race_days() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.school_race_seconds(DATE, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.school_race() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.school_race() TO authenticated;

NOTIFY pgrst, 'reload schema';
