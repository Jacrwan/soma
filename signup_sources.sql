-- Soma sign-ups by source (read-only). Paste into Supabase SQL Editor, run.
-- Needs signup_attribution_migration.sql. Owner excluded; change `me` if needed.
--
-- source: 'invite' when the account joined through a friend's invite link
-- (referrals table); else the ?ref= tag, utm_source, or the referring site;
-- 'direct' when the visit had none; 'before tracking' for accounts made
-- before the migration ran or on a browser that never saw the landing visit
-- (e.g. the confirmation email opened on another device).
-- activated: any activity row (tasks, blocks, timer, chat, docs...).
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
                             'google_calendar_connections','ai_topups','signup_attribution')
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
      when a.ref is not null then a.ref
      when a.utm_source is not null then a.utm_source
      when a.referrer_host ~ '(^|\.)reddit\.com$' then 'reddit (site)'
      when a.referrer_host ~ '(^|\.)instagram\.com$' then 'ig (site)'
      when a.referrer_host ~ '(^|\.)tiktok\.com$' then 'tiktok (site)'
      when a.referrer_host in ('t.co','x.com','twitter.com') then 'x (site)'
      when a.referrer_host ~ '(^|\.)(google|bing|duckduckgo|yahoo)\.' then 'search'
      when a.referrer_host is not null then 'site: ' || a.referrer_host
      else 'direct'
    end as source,
    a.utm_campaign
  from auth.users u
  left join public.signup_attribution a on a.user_id = u.id
  where u.id <> (select id from me)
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
  count(*) filter (where exists (select 1 from ev where ev.uid = u.id))             as activated,
  count(*) filter (where exists (select 1 from ev where ev.uid = u.id
                     and (ev.at at time zone 'UTC')::date > (u.signed_up at time zone 'UTC')::date)) as returned,
  count(*) filter (where exists (select 1 from ev where ev.uid = u.id
                     and ev.at > now() - interval '7 days'))                        as active_7d,
  count(*) filter (where s.trial)                                                   as started_trial,
  count(*) filter (where s.paying)                                                  as paying,
  round(100.0 * count(*) filter (where exists (select 1 from ev where ev.uid = u.id)) / count(*)) as activated_pct,
  string_agg(distinct u.utm_campaign, ', ')                                         as campaigns
from users u
left join subs s on s.user_id = u.id
group by u.source
order by signups desc;
