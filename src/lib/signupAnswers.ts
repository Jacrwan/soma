/**
 * The sign-up page's two extras (signup_survey_migration.sql, 2026-12-05):
 * "Where did you hear about Soma?" (optional) and the email-list checkbox.
 * Both are kept on this browser when the student presses Create account or
 * Continue with Google, so they survive the Google round trip, and saved on
 * the new account's first sign-in (saveSignupSource in signupSource.ts):
 * the answer on its signup_attribution row, the checkbox as its
 * email_preferences row. Changed later in Settings → Profile → Emails.
 *
 * The checkbox is separate from accepting the Terms on purpose: consent
 * bundled into the Terms isn't valid consent in the EU or Canada.
 */
const KEY = 'soma_signup_answers';
const KEEP_MS = 30 * 86_400_000;

export const HEARD_FROM = [
  { value: 'instagram', label: 'Instagram' },
  { value: 'tiktok', label: 'TikTok' },
  { value: 'reddit', label: 'Reddit' },
  { value: 'friend', label: 'A friend' },
  { value: 'search', label: 'Search (Google, etc.)' },
  { value: 'other', label: 'Other' },
] as const;
export type HeardFrom = typeof HEARD_FROM[number]['value'];

/** Whether the email checkbox starts ticked. Ticked suits a US audience; untick it before
 * marketing to the EU or Canada, where a pre-ticked box isn't consent. */
export const EMAIL_OPT_IN_DEFAULT = true;

export type SignupAnswers = {
  heard_from: HeardFrom | null;
  heard_from_other: string | null;
  email_opt_in: boolean;
  at: string;
  /** Which parts are already saved to the account. */
  saved?: { row?: boolean; email?: boolean };
};

const isHeardFrom = (v: unknown): v is HeardFrom => HEARD_FROM.some(h => h.value === v);

/** Kept when the student presses Create account or Continue with Google. */
export function keepSignupAnswers(heardFrom: string, other: string, emailOptIn: boolean, now = Date.now()): void {
  const heard = isHeardFrom(heardFrom) ? heardFrom : null;
  const text = heard === 'other' ? other.replace(/\s+/g, ' ').trim().slice(0, 100) : '';
  const a: SignupAnswers = { heard_from: heard, heard_from_other: text || null, email_opt_in: emailOptIn, at: new Date(now).toISOString() };
  try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* private mode */ }
}

export function keptAnswers(): SignupAnswers | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const a = JSON.parse(raw) as SignupAnswers;
    if (!a?.at || !(Date.now() - Date.parse(a.at) <= KEEP_MS) || typeof a.email_opt_in !== 'boolean') { localStorage.removeItem(KEY); return null; }
    if (!isHeardFrom(a.heard_from)) { a.heard_from = null; a.heard_from_other = null; }
    return a;
  } catch { return null; }
}

/** Marks parts saved; forgets the answers once nothing is left to save. */
export function markAnswersSaved(a: SignupAnswers, parts: { row?: boolean; email?: boolean }): void {
  const saved = { ...a.saved, ...parts };
  try {
    if (saved.row && saved.email) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify({ ...a, saved }));
  } catch { /* ignore */ }
}

export function forgetSignupAnswers(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
