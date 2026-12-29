-- Soma sign-ups by source (read-only). Paste into Supabase SQL Editor, run.
-- Needs signup_attribution_migration.sql, signup_survey_migration.sql and
-- activation_events_migration.sql. Owner excluded; change `me` if needed.
--
-- source: 'invite' when the account joined through a friend's invite link
-- (referrals table, or the code of one); else the ?ref= tag, utm_source, or the
-- referring site; 'said tiktok' when the visit had none but the student answered
-- "How did you hear about Soma?"; 'direct' with neither; 'before tracking' for accounts made
-- before the migration ran or on a browser that never saw the landing visit
-- (e.g. the confirmation email opened on another device).
-- canvas_connected / plan_made / timer_session: how many ever did each one
-- (activation_events). all_three: did all of them.
-- active: any activity row (tasks, blocks, timer, chat, docs...); finishing
-- setup alone doesn't count.
-- returned:  activity on a later day than the sign-up.
-- started_trial / paying: has a Stripe subscription / it is active.
with me as (select '7807cfee-ad22-4197-9709-b2077f287f1a'::uuid as id),
tbls as (
  select c.table_name
  from information_schema.columns c
  join information_schema.tables t
    on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
  where c.table_schema = 'public' and c.column_name = 'user_id'
    and c.table_name not in ('subscriptions','referral_codes','referrals','referral_rewards',
                             'google_calendar_connections','ai_topups','signup_attribution',
                             'email_preferences','school_waitlist','activation_events')
),
ev0 as (
  select x.uid,
         greatest(case when x.c ~ '^\d{4}-\d{2}-\d{2}' then x.c::timestamptz end,
                  case when x.u ~ '^\d{4}-\d{2}-\d{2}' then x.u::timestamptz end) as at
  from tbls t
  cross join lateral xmltable('/table/row' passing query_to_xml(format(
      'select user_id::text as uid, to_jsonb(r)->>''created_at'' as c,
              coalesce(to_jsonb(r)->>''updated_at'', to_jsonb(r)->>''started_at'') as u
       from public.%I r', t.table_name), false, false, '')
    columns uid text path 'uid', c text path 'c', u text path 'u') x
  where x.uid is not null
),
ev as (select uid::uuid as uid, at from ev0 where at is not null),
users as (
  select u.id, u.created_at as signed_up,
    case
      when exists (select 1 from public.referrals r where r.referred_user_id = u.id) then 'invite'
      when a.user_id is null then 'before tracking'
      when exists (select 1 from public.referral_codes c where c.code = a.ref) then 'invite'
      when a.ref is not null then a.ref
      when a.utm_source is not null then a.utm_source
      when a.referrer_host ~ '(^|\.)reddit\.com$' then 'reddit (site)'
      when a.referrer_host ~ '(^|\.)instagram\.com$' then 'ig (site)'
      when a.referrer_host ~ '(^|\.)tiktok\.com$' then 'tiktok (site)'
      when a.referrer_host in ('t.co','x.com','twitter.com') then 'x (site)'
      when a.referrer_host ~ '(^|\.)(google|bing|duckduckgo|yahoo)\.' then 'search'
      when a.referrer_host is not null then 'site: ' || a.referrer_host
      when a.heard_from is not null then 'said ' || a.heard_from
      else 'direct'
    end as source,
    a.utm_campaign,
    a.heard_from
  from auth.users u
  left join public.signup_attribution a on a.user_id = u.id
  where u.id <> (select id from me)
),
did as (
  select user_id,
         bool_or(event = 'canvas_connected') as canvas,
         bool_or(event = 'plan_made')        as plan,
         bool_or(event = 'timer_session')    as timer
  from public.activation_events group by user_id
),
subs as (
  select user_id,
         to_jsonb(s)->>'stripe_subscription_id' is not null as trial,
         to_jsonb(s)->>'stripe_subscription_id' is not null and s.status = 'active' as paying
  from public.subscriptions s
)
select u.source,
  count(*)                                                                          as signups,
  count(*) filter (where u.signed_up > now() - interval '30 days')                  as signups_30d,
  count(*) filter (where d.canvas)                                                  as canvas_connected,
  count(*) filter (where d.plan)                                                    as plan_made,
  count(*) filter (where d.timer)                                                   as timer_session,
  count(*) filter (where d.canvas and d.plan and d.timer)                           as all_three,
  count(*) filter (where exists (select 1 from ev where ev.uid = u.id))             as active,
  count(*) filter (where exists (select 1 from ev where ev.uid = u.id
                     and (ev.at at time zone 'UTC')::date > (u.signed_up at time zone 'UTC')::date)) as returned,
  count(*) filter (where exists (select 1 from ev where ev.uid = u.id
                     and ev.at > now() - interval '7 days'))                        as active_7d,
  count(*) filter (where s.trial)                                                   as started_trial,
  count(*) filter (where s.paying)                                                  as paying,
  round(100.0 * count(*) filter (where exists (select 1 from ev where ev.uid = u.id)) / count(*)) as active_pct,
  string_agg(distinct u.utm_campaign, ', ')                                         as campaigns,
  string_agg(distinct u.heard_from, ', ')                                           as they_said
from users u
left join subs s on s.user_id = u.id
left join did d on d.user_id = u.id
group by u.source
order by signups desc;
