/**
 * Where sign-ups come from (signup_attribution_migration.sql, 2026-12-05).
 * The first visit on this browser keeps its tag (?ref=, utm_source/medium/
 * campaign), the referring site's name (host only, never the full address)
 * and the page it landed on. A tagged visit replaces an untagged one; a tagged
 * one is never replaced (first touch). When a new account signs in here, the
 * row is saved once to its own signup_attribution row and the browser copy
 * goes away. Old accounts never save one.
 *
 * ?ref= also carries invite codes (referrals.ts); both read it. The usage
 * query tells them apart by the referrals table.
 */
import type { Session } from '@supabase/supabase-js';
import { isMissingTable } from './missingTable';
import { forgetSignupAnswers, keptAnswers, markAnswersSaved } from './signupAnswers';

const KEY = 'soma_signup_source';
const KEEP_MS = 30 * 86_400_000;
// Once an account has signed in here, later visits on this browser aren't new sign-ups.
const DONE = '{"done":true}';
const NEW_ACCOUNT_MS = 7 * 86_400_000;
// Sign-in and checkout bounce through these; they say nothing about how the student found Soma.
const IGNORED_HOSTS = /(^|\.)(somastudy\.app|supabase\.co|accounts\.google\.com|stripe\.com|localhost)$/;

export type SignupSource = {
  ref: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  referrer_host: string | null;
  landing_path: string;
  first_seen_at: string;
};

/** A tag as saved: lowercase, letters, digits, - _ . only, at most 64 characters. Anything else is dropped. */
export function cleanTag(raw: string | null | undefined): string | null {
  const v = raw?.trim().toLowerCase();
  return v && /^[a-z0-9._-]{1,64}$/.test(v) ? v : null;
}

export function referrerHost(referrer: string, ownHost: string): string | null {
  try {
    const host = new URL(referrer).hostname.toLowerCase().replace(/^www\./, '');
    if (!host || host === ownHost.toLowerCase().replace(/^www\./, '') || IGNORED_HOSTS.test(host)) return null;
    return host.slice(0, 253);
  } catch { return null; }
}

/** What this visit says about where it came from. */
export function sourceOf(search: string, referrer: string, path: string, ownHost: string, now = Date.now()): SignupSource {
  const q = new URLSearchParams(search);
  return {
    ref: cleanTag(q.get('ref')),
    utm_source: cleanTag(q.get('utm_source')),
    utm_medium: cleanTag(q.get('utm_medium')),
    utm_campaign: cleanTag(q.get('utm_campaign')),
    referrer_host: referrerHost(referrer, ownHost),
    landing_path: (path || '/').slice(0, 200),
    first_seen_at: new Date(now).toISOString(),
  };
}

const tagged = (s: SignupSource) => !!(s.ref || s.utm_source || s.utm_medium || s.utm_campaign || s.referrer_host);

function kept(): SignupSource | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as SignupSource & { done?: boolean };
    if (s?.done) return null;
    if (!s?.first_seen_at || Date.now() - Date.parse(s.first_seen_at) > KEEP_MS) { localStorage.removeItem(KEY); return null; }
    return s;
  } catch { return null; }
}

/** Called once per page load, before sign-in. */
export function captureSignupSource(): void {
  try {
    const now = sourceOf(window.location.search, document.referrer, window.location.pathname, window.location.hostname);
    if (localStorage.getItem(KEY) === DONE) return;
    const before = kept();
    if (before && (tagged(before) || !tagged(now))) return;
    localStorage.setItem(KEY, JSON.stringify(now));
  } catch { /* private mode */ }
}

// PGRST204: a column the request names isn't there yet (signup_survey_migration.sql not run).
const notReady = (e: { code?: string; message?: string } | null) => isMissingTable(e) || e?.code === 'PGRST204';

let saving = false;
/** Called on sign-in. Saves the kept source, and the sign-up page's answers (signupAnswers.ts), once, for a new account. */
export async function saveSignupSource(session: Session | null): Promise<void> {
  const s = kept();
  const a = keptAnswers();
  if ((!s && !a) || !session || saving) return;
  const created = Date.parse(session.user.created_at ?? '');
  const drop = () => { try { localStorage.setItem(KEY, DONE); } catch { /* ignore */ } };
  if (!Number.isFinite(created) || Date.now() - created > NEW_ACCOUNT_MS) { forgetSignupAnswers(); return drop(); }
  saving = true;
  try {
    const { supabase } = await import('./supabase');
    const heard = a && !a.saved?.row && a.heard_from ? { heard_from: a.heard_from, heard_from_other: a.heard_from_other } : null;
    if (s || heard) {
      const { error } = await supabase.from('signup_attribution').insert({ user_id: session.user.id, ...s, ...heard });
      // Saved, or already saved (first write wins). Kept for the next sign-in when the
      // migration hasn't run yet or the network failed.
      if (!notReady(error)) { if (s) drop(); if (a) markAnswersSaved(a, { row: true }); }
    } else if (a) markAnswersSaved(a, { row: true });
    const latest = keptAnswers();
    if (latest && !latest.saved?.email) {
      // A choice already made in Settings stands (ignoreDuplicates).
      const { error } = await supabase.from('email_preferences').upsert({
        user_id: session.user.id,
        marketing_opt_in: latest.email_opt_in,
        opted_in_at: latest.email_opt_in ? latest.at : null,
        source: 'signup',
      }, { onConflict: 'user_id', ignoreDuplicates: true });
      if (!notReady(error)) markAnswersSaved(latest, { email: true });
    }
  } catch { /* try again next sign-in */ } finally { saving = false; }
}
