-- Who invited whom, counted (read-only). Paste into the Supabase SQL Editor
-- and run. One row per student whose invite link brought someone.
-- Needs referrals_support_migration.sql, school_waitlist_migration.sql and
-- activation_events_migration.sql.
--
-- friends: new accounts that counted for them (email confirmed, once each).
-- connected_canvas / got_plan / studied: how many of those friends did each.
-- on_a_team: people who joined the school-team waitlist through the link,
-- with or without an account.
with friends as (
  select r.referrer_user_id as inviter,
    count(*)                                                        as friends,
    count(*) filter (where r.created_at > now() - interval '30 days') as friends_30d,
    count(*) filter (where e.canvas)                                as connected_canvas,
    count(*) filter (where e.plan)                                  as got_plan,
    count(*) filter (where e.timer)                                 as studied,
    max(r.created_at)                                               as newest
  from public.referrals r
  left join (
    select user_id,
      bool_or(event = 'canvas_connected') as canvas,
      bool_or(event = 'plan_made')        as plan,
      bool_or(event = 'timer_session')    as timer
    from public.activation_events group by user_id
  ) e on e.user_id = r.referred_user_id
  group by r.referrer_user_id
),
team as (
  select c.user_id as inviter, count(*) as on_a_team
  from public.school_waitlist w
  join public.referral_codes c on c.code = w.referral_code
  where w.user_id is distinct from c.user_id
  group by c.user_id
)
select u.email as invited_by, c.code,
  coalesce(f.friends, 0)          as friends,
  coalesce(f.friends_30d, 0)      as friends_30d,
  coalesce(f.connected_canvas, 0) as connected_canvas,
  coalesce(f.got_plan, 0)         as got_plan,
  coalesce(f.studied, 0)          as studied,
  coalesce(t.on_a_team, 0)        as on_a_team,
  (select count(*) from public.referral_rewards w where w.user_id = u.id) as free_weeks,
  f.newest
from auth.users u
left join public.referral_codes c on c.user_id = u.id
left join friends f on f.inviter = u.id
left join team t on t.inviter = u.id
where f.inviter is not null or t.inviter is not null
order by friends desc, on_a_team desc, u.email;
