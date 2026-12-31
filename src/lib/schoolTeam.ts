/**
 * The school-team waitlist (api/_schoolTeam.ts, school_waitlist_migration.sql).
 * A school email gets a 6-digit code; typing it in joins. Works signed out.
 */
import { lastSeen, remember } from './lastSeen';
import { pendingCode } from './referrals';
import { Typo } from './typo';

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
  if (res.status === 400 && typeof out.error === 'string') throw new Typo(out.error);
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
  const out = await ask({
    action: 'team-join', email, code,
    ref: pendingCode(),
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

export type Membership = { school: string; email?: string };

/**
 * The team this account is on. Null: not on one yet. Undefined: can't tell
 * (the waitlist isn't set up here, or the read failed), so offer nothing.
 */
export async function myTeam(userId: string): Promise<Membership | null | undefined> {
  try {
    const { supabase } = await import('./supabase');
    const { data, error } = await supabase.from('school_waitlist').select('school,email').eq('user_id', userId).order('joined_at', { ascending: false }).limit(1);
    if (error || !Array.isArray(data)) return undefined;
    const team = data[0] ? { school: String(data[0].school), email: String(data[0].email) } : null;
    remember(userId, 'team', team);
    return team;
  } catch { return undefined; }
}

/** The same, as it was last time. Undefined: never asked here. */
export const lastTeam = () => lastSeen<Membership | null>('team')?.value;

// Someone who joined without an account: this browser remembers the school, never the address.
const JOINED_KEY = 'soma_team_school';
export function rememberTeam(school: string): void {
  try { localStorage.setItem(JOINED_KEY, school); } catch { /* private mode */ }
}
export function rememberedTeam(): Membership | null {
  try { const school = localStorage.getItem(JOINED_KEY); return school && /^[a-z0-9.-]{3,253}$/.test(school) ? { school } : null; } catch { return null; }
}
