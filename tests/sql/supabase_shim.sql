-- Minimal stand-in for Supabase on a plain local Postgres, for testing
-- migrations only (never run on a real project): auth.users, auth.uid() read
-- from request.jwt.claims as PostgREST sets it, and the authenticated role.
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub', '')::uuid $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT USAGE ON SCHEMA public, auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
-- todos as far as these tests need it (the real table has more columns).
CREATE TABLE IF NOT EXISTS todos (
  id TEXT PRIMARY KEY, user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  text TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'nothing', assignment_id BIGINT, canvas_host TEXT, date TEXT
);
ALTER TABLE todos ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN CREATE POLICY own_todos ON todos FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
