-- People on the school-team waitlist, per school (read-only). Paste into the
-- Supabase SQL Editor and run. Needs school_waitlist_migration.sql.
--
-- has_account_now also counts people who made an account after joining.
select w.school,
  count(*)                                                          as people,
  count(*) filter (where w.joined_at > now() - interval '7 days')   as last_7_days,
  count(*) filter (where w.has_account)                             as had_account,
  count(*) filter (where w.user_id is not null or exists (
    select 1 from auth.users u where lower(u.email) = w.email))     as has_account_now,
  count(*) filter (where w.referral_code is not null)               as came_with_ref,
  string_agg(distinct w.utm_source, ', ')                           as utm_sources,
  max(w.joined_at)                                                  as newest
from public.school_waitlist w
group by w.school
order by people desc, w.school;
