-- psql -v ON_ERROR_STOP=1 -f supabase_shim.sql -f ../../canvas_snapshots_migration.sql -f ../../stage4e_dismissal_migration.sql -f this
-- Every check raises on failure.
GRANT SELECT, INSERT, UPDATE, DELETE ON todos, canvas_snapshots TO authenticated;
INSERT INTO auth.users VALUES ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');
SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);

-- dismissed_at: the user's own column, nullable, settable and clearable.
INSERT INTO todos (id, user_id, text, assignment_id, canvas_host) VALUES ('t1', '00000000-0000-0000-0000-00000000000a', 'HW 7', 7, 'a.instructure.com');
UPDATE todos SET dismissed_at = now() WHERE id = 't1';
DO $$ BEGIN IF (SELECT dismissed_at FROM todos WHERE id='t1') IS NULL THEN RAISE 'dismiss failed'; END IF; END $$;
UPDATE todos SET dismissed_at = NULL WHERE id = 't1';

-- Snapshot guard.
INSERT INTO canvas_snapshots (user_id, host, payload, synced_at) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a.instructure.com', '{"host":"a.instructure.com","owner":"aaaaaaaaaaaaaaaa","v":2}', '2026-12-06T10:00Z');
-- older: skipped, no error
UPDATE canvas_snapshots SET payload = '{"host":"a.instructure.com","v":1}', synced_at = '2026-12-06T09:00Z' WHERE host = 'a.instructure.com';
DO $$ BEGIN IF (SELECT payload->>'v' FROM canvas_snapshots) <> '2' THEN RAISE 'stale update applied'; END IF; END $$;
-- same time: skipped
UPDATE canvas_snapshots SET payload = '{"host":"a.instructure.com","v":3}', synced_at = '2026-12-06T10:00Z';
DO $$ BEGIN IF (SELECT payload->>'v' FROM canvas_snapshots) <> '2' THEN RAISE 'equal-time update applied'; END IF; END $$;
-- upsert path (website) with an older snapshot: skipped
INSERT INTO canvas_snapshots (user_id, host, payload, synced_at) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'a.instructure.com', '{"host":"a.instructure.com","v":0}', '2026-12-05T10:00Z')
  ON CONFLICT (user_id, host) DO UPDATE SET payload = EXCLUDED.payload, synced_at = EXCLUDED.synced_at;
DO $$ BEGIN IF (SELECT payload->>'v' FROM canvas_snapshots) <> '2' THEN RAISE 'stale upsert applied'; END IF; END $$;
-- extension conditional upload: newer, same owner -> applied (1 row)
DO $$ DECLARE n int; BEGIN
  UPDATE canvas_snapshots SET payload = '{"host":"a.instructure.com","owner":"aaaaaaaaaaaaaaaa","v":4}', synced_at = '2026-12-06T11:00Z'
   WHERE user_id = auth.uid() AND host = 'a.instructure.com' AND synced_at < '2026-12-06T11:00Z'
     AND (payload->>'owner' IS NULL OR payload->>'owner' = 'aaaaaaaaaaaaaaaa');
  GET DIAGNOSTICS n = ROW_COUNT; IF n <> 1 THEN RAISE 'newer upload refused'; END IF; END $$;
-- another Canvas student -> 0 rows
DO $$ DECLARE n int; BEGIN
  UPDATE canvas_snapshots SET payload = '{"host":"a.instructure.com","owner":"bbbbbbbbbbbbbbbb","v":5}', synced_at = '2026-12-06T12:00Z'
   WHERE user_id = auth.uid() AND host = 'a.instructure.com' AND synced_at < '2026-12-06T12:00Z'
     AND (payload->>'owner' IS NULL OR payload->>'owner' = 'bbbbbbbbbbbbbbbb');
  GET DIAGNOSTICS n = ROW_COUNT; IF n <> 0 THEN RAISE 'other student accepted'; END IF; END $$;
-- an unconnected site -> 0 rows (PATCH never inserts)
DO $$ DECLARE n int; BEGIN
  UPDATE canvas_snapshots SET synced_at = '2026-12-06T12:00Z' WHERE user_id = auth.uid() AND host = 'b.instructure.com';
  GET DIAGNOSTICS n = ROW_COUNT; IF n <> 0 THEN RAISE 'unconnected site written'; END IF; END $$;
-- payload for another site -> error
DO $$ BEGIN
  UPDATE canvas_snapshots SET payload = '{"host":"b.instructure.com"}', synced_at = '2026-12-06T13:00Z';
  RAISE 'mismatched payload accepted';
EXCEPTION WHEN invalid_parameter_value THEN NULL; END $$;
-- site change -> error
DO $$ BEGIN
  UPDATE canvas_snapshots SET host = 'b.instructure.com', synced_at = '2026-12-06T13:00Z';
  RAISE 'site change accepted';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;

-- RLS: user B sees and changes nothing of A's.
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
DO $$ DECLARE n int; BEGIN
  UPDATE todos SET dismissed_at = now() WHERE id = 't1'; GET DIAGNOSTICS n = ROW_COUNT; IF n <> 0 THEN RAISE 'cross-user dismiss'; END IF;
  UPDATE canvas_snapshots SET synced_at = '2027-01-01Z'; GET DIAGNOSTICS n = ROW_COUNT; IF n <> 0 THEN RAISE 'cross-user snapshot'; END IF; END $$;
RESET ROLE;
SELECT 'stage4e_dismissal: all checks passed' AS result;
