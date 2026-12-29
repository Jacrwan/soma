-- Run this in your Supabase SQL editor:
-- Dashboard → SQL Editor → New query → paste → Run
--
-- When each student first got going, 2026-12-29. Three first times, one row
-- each, with the date and nothing else about it:
--   canvas_connected  the Canvas link was saved, or the extension synced
--   plan_made         the first study block went on their calendar
--   timer_session     the first study session was saved (the timer, or time
--                     they typed in: Soma stores both the same way)
-- Read them with signup_sources.sql, next to where the student came from.
--
-- The database notes them itself, when the row is saved. Blocks are saved from
-- a dozen places in the app and by the Claude connector; this way none is
-- missed and the app has nothing new to send. If noting one ever fails, the
-- student's own save still goes through.
--
-- One new table and four triggers; no existing row changes. Safe to run
-- twice. Students from before today are filled in from what they still have.
-- Nobody can read or write the table from the app: only you and the server.
--
-- To remove it: DROP TABLE activation_events; DROP FUNCTION note_activation() CASCADE;

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.activation_events (
  user_id     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event       TEXT        NOT NULL CHECK (event IN ('canvas_connected', 'plan_made', 'timer_session')),
  happened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, event)
);

ALTER TABLE public.activation_events ENABLE ROW LEVEL SECURITY;  -- and no policy
REVOKE ALL ON public.activation_events FROM anon, authenticated;
GRANT ALL ON public.activation_events TO service_role;           -- deleting an account

CREATE OR REPLACE FUNCTION public.note_activation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_LEVEL = 'ROW' THEN
    INSERT INTO public.activation_events (user_id, event) VALUES (NEW.user_id, TG_ARGV[0])
      ON CONFLICT DO NOTHING;
  ELSE
    INSERT INTO public.activation_events (user_id, event)
      SELECT DISTINCT n.user_id, TG_ARGV[0] FROM new_rows n
      ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'note_activation: %', SQLSTATE;  -- never the student's problem
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.note_activation() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER note_plan_made AFTER INSERT ON public.todo_sessions
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION public.note_activation('plan_made');
CREATE OR REPLACE TRIGGER note_timer_session AFTER INSERT ON public.timer_sessions
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION public.note_activation('timer_session');
CREATE OR REPLACE TRIGGER note_canvas_extension AFTER INSERT ON public.canvas_snapshots
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION public.note_activation('canvas_connected');
CREATE OR REPLACE TRIGGER note_canvas_link AFTER INSERT OR UPDATE ON public.settings
  FOR EACH ROW WHEN (NEW.data->'canvasFeed'->>'url' IS NOT NULL)
  EXECUTE FUNCTION public.note_activation('canvas_connected');

-- Before today: the earliest row each student still has. A course Canvas made
-- is the oldest trace of a connection.
INSERT INTO public.activation_events (user_id, event, happened_at)
SELECT s.user_id, s.event, MIN(s.at) FROM (
  SELECT user_id, 'plan_made' AS event, created_at AS at FROM public.todo_sessions
  UNION ALL SELECT user_id, 'timer_session', created_at FROM public.timer_sessions
  UNION ALL SELECT user_id, 'canvas_connected', created_at FROM public.subjects WHERE source = 'canvas'
  UNION ALL SELECT user_id, 'canvas_connected', updated_at FROM public.canvas_snapshots
  UNION ALL SELECT user_id, 'canvas_connected', NOW() FROM public.settings WHERE data->'canvasFeed'->>'url' IS NOT NULL
) s
WHERE s.at IS NOT NULL AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = s.user_id)
GROUP BY s.user_id, s.event
ON CONFLICT DO NOTHING;

COMMIT;
