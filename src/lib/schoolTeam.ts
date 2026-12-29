/**
 * The school-team waitlist (api/_schoolTeam.ts, school_waitlist_migration.sql).
 * A school email gets a 6-digit code; typing it in joins. Works signed out.
 */
import { cleanTag, kept } from './signupSource';
import { pendingCode } from './referrals';

export type SchoolCount = { school: string; people: number };

/** The two schools that start. Names and colours only: no logos or mascots. */
export const RIVALS = { 'berkeley.edu': 'Berkeley', 'stanford.edu': 'Stanford' } as const;
export type Rival = keyof typeof RIVALS;

export const schoolName = (school: string) => RIVALS[school as Rival] ?? school;

/** Which school an address being typed belongs to: one of the two, 'other' for any other whole address, or null while it's unfinished. */
export function sideOf(email: string): Rival | 'other' | null {
  const host = /^[^@\s]+@([^@\s]+)$/.exec(email.trim().toLowerCase())?.[1];
  if (!host) return null;
  for (const r of Object.keys(RIVALS) as Rival[]) if (host === r || host.endsWith(`.${r}`)) return r;
  return /\.[a-z]{2,}$/.test(host) ? 'other' : null;
}

export class TeamNotOpenError extends Error {
  constructor() { super('The waitlist isn’t open just yet. Come back in a day or two.'); }
}

async function ask(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  // Joining notes the account, when there is one; the other steps don't need to know.
  const token = body.action === 'team-join' ? (await (await import('./supabase')).supabase.auth.getSession()).data.session?.access_token : undefined;
  let res: Response;
  try {
    res = await fetch('/api/stripe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  } catch { throw new Error('No connection. Check your internet and try again.'); }
  const out = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (out.error === 'not_set_up') throw new TeamNotOpenError();
  if (res.status === 429 && out.error === 'Too many requests') throw new Error('Too many tries at once. Wait a minute and try again.');
  if (!res.ok) throw new Error(typeof out.error === 'string' ? out.error : 'Something went wrong. Please try again.');
  return out;
}

/** Emails a code. Returns the address it went to, as saved. */
export async function sendCode(email: string): Promise<string> {
  const out = await ask({ action: 'team-code', email });
  return typeof out.email === 'string' ? out.email : email;
}

/** Joins with the code. Returns the school it counts for. */
export async function joinWithCode(email: string, code: string): Promise<string> {
  const now = new URLSearchParams(window.location.search), before = kept();
  const out = await ask({
    action: 'team-join', email, code,
    utmSource: cleanTag(now.get('utm_source')) ?? before?.utm_source ?? null,
    ref: cleanTag(now.get('ref')) ?? before?.ref ?? pendingCode(),
  });
  return String(out.school ?? '');
}

/** Schools with 10 or more people. Empty when there are none, or when the counts can't be read: never worth an error. */
export async function loadCounts(): Promise<SchoolCount[]> {
  try {
    const { schools } = await ask({ action: 'team-counts' });
    return Array.isArray(schools) ? schools as SchoolCount[] : [];
  } catch { return []; }
}

/** Whether to offer the waitlist in the app: only when it's set up and this account hasn't joined. */
export async function canJoinTeam(userId: string): Promise<boolean> {
  try {
    const { supabase } = await import('./supabase');
    const { data, error } = await supabase.from('school_waitlist').select('school').eq('user_id', userId).limit(1);
    return !error && Array.isArray(data) && data.length === 0;
  } catch { return false; }
}
