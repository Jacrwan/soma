-- Connected apps (2026-12-03). A token from an app a student connected through
-- Soma's sign-in carries client_id. Such an app uses the connector, which reads
-- and writes with the service role, one student at a time; it has no business
-- talking to the database itself. This adds one restrictive policy to every
-- public table with row level security, and to stored files, so those tokens
-- see and change nothing. Students' own sign-ins are unaffected.
--
-- Safe to run more than once. Run in Supabase → SQL Editor.

DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT n.nspname AS s, c.relname AS r
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND c.relrowsecurity
      AND n.nspname = 'public'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Not for connected apps" ON %I.%I', t.s, t.r);
    EXECUTE format('CREATE POLICY "Not for connected apps" ON %I.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((auth.jwt() ->> ''client_id'') IS NULL) WITH CHECK ((auth.jwt() ->> ''client_id'') IS NULL)', t.s, t.r);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Not for connected apps" ON storage.objects;
CREATE POLICY "Not for connected apps" ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
  USING ((auth.jwt() ->> 'client_id') IS NULL)
  WITH CHECK ((auth.jwt() ->> 'client_id') IS NULL);

-- Saved calendar connections are read and written only by the server, never by
-- the app itself.
DROP POLICY IF EXISTS "Users can manage own calendar connections" ON google_calendar_connections;
REVOKE ALL ON google_calendar_connections FROM anon, authenticated;

-- The owner's pages answer the owner's own sign-in, not an app connected to it.
CREATE OR REPLACE FUNCTION public.is_soma_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (auth.jwt() ->> 'client_id') IS NULL AND EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = auth.uid()
      AND lower(email) IN ('jacrwan@gmail.com', 'jacrwan1k@gmail.com')
      AND email_confirmed_at IS NOT NULL
  );
$$;
REVOKE ALL ON FUNCTION public.is_soma_owner() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_soma_owner() TO authenticated;
