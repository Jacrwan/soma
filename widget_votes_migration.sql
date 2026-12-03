-- Run this in your Supabase SQL editor:
-- Dashboard → SQL Editor → New query → paste → Run
-- (after widget_requests_migration.sql)
--
-- Widget ideas students can see and vote on. The owner reviews an idea and
-- posts it; only then can other students see it, without who sent it. Each
-- student has one vote per idea, up or down, and can take it back.
--
-- Adds a column, a table and a function; no existing row is changed. Until
-- this runs, the list is empty and voting is off.

ALTER TABLE widget_requests ADD COLUMN IF NOT EXISTS posted_at TIMESTAMPTZ;

-- As before, and a student can't post an idea themselves.
DROP POLICY IF EXISTS "Students send widget ideas" ON widget_requests;
CREATE POLICY "Students send widget ideas"
  ON widget_requests FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND status = 'new'
    AND owner_note IS NULL
    AND decided_at IS NULL
    AND posted_at IS NULL
    AND (SELECT count(*) FROM widget_requests w WHERE w.user_id = auth.uid() AND w.status = 'new') < 10
  );

CREATE TABLE IF NOT EXISTS widget_votes (
  request_id UUID        NOT NULL REFERENCES widget_requests(id) ON DELETE CASCADE,
  user_id    UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  vote       SMALLINT    NOT NULL CHECK (vote IN (-1, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (request_id, user_id)
);

ALTER TABLE widget_votes ENABLE ROW LEVEL SECURITY;

-- Votes are read and written only through the two functions below.
REVOKE ALL ON widget_votes FROM anon, authenticated;

-- What's posted, with the counts and this student's own vote. No names.
CREATE OR REPLACE FUNCTION public.widget_board()
RETURNS TABLE (id uuid, title text, details text, status text, owner_note text, posted_at timestamptz, up bigint, down bigint, mine smallint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT r.id, r.title, r.details, r.status, r.owner_note, r.posted_at,
         count(*) FILTER (WHERE v.vote = 1), count(*) FILTER (WHERE v.vote = -1),
         coalesce(max(v.vote) FILTER (WHERE v.user_id = auth.uid()), 0)::smallint
  FROM public.widget_requests r
  LEFT JOIN public.widget_votes v ON v.request_id = r.id
  WHERE r.posted_at IS NOT NULL AND auth.uid() IS NOT NULL
  GROUP BY r.id
  ORDER BY r.posted_at DESC
  LIMIT 100;
$$;

-- One vote per student per posted idea: 1 up, -1 down, 0 takes it back.
CREATE OR REPLACE FUNCTION public.vote_widget(idea uuid, choice smallint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  IF choice NOT IN (-1, 0, 1) THEN RAISE EXCEPTION 'bad vote'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.widget_requests WHERE id = idea AND posted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'not posted';
  END IF;
  IF choice = 0 THEN
    DELETE FROM public.widget_votes WHERE request_id = idea AND user_id = auth.uid();
  ELSE
    INSERT INTO public.widget_votes (request_id, user_id, vote) VALUES (idea, auth.uid(), choice)
    ON CONFLICT (request_id, user_id) DO UPDATE SET vote = excluded.vote;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.widget_board() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.vote_widget(uuid, smallint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.widget_board() TO authenticated;
GRANT EXECUTE ON FUNCTION public.vote_widget(uuid, smallint) TO authenticated;
