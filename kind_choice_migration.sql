-- The kind of work the student picked for a task whose name doesn't say
-- (Task details → "What kind of work is it?"). Kept apart from todos.kind,
-- which imports default to 'homework'. The estimator learns by kind, so
-- "bio stuff" picked as a reading is compared with readings, not labs.
-- Safe to run more than once. Rollback: alter table public.todos drop column if exists chosen_kind;
alter table public.todos add column if not exists chosen_kind text
  check (chosen_kind is null or chosen_kind in ('exam', 'quiz', 'lab', 'project', 'discussion', 'essay', 'homework', 'reading'));
