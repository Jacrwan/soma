/**
 * The setup step "How did you hear about Soma?" (OnboardingFlow, step 7,
 * signup_survey_migration.sql, 2026-12-05). The answer goes on the student's
 * signup_attribution row (accounts from 2026-12-05 to 12-29 may have one
 * already, from the link tags Soma no longer reads). The email
 * checkbox on the same step is saved by emailPreferences.ts.
 */
import { supabase } from './supabase';

/** Accounts made since then finish setup before the dashboard, whenever they come back to it (App.tsx, and the iPhone app). */
export const SETUP_SINCE = Date.parse('2026-11-01T00:00:00Z');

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

const isHeardFrom = (v: unknown): v is HeardFrom => HEARD_FROM.some(h => h.value === v);

/** Saves the answer. Nothing is saved for no answer. Errors (e.g. migration not run) are swallowed: it's optional. */
export async function saveHeardFrom(userId: string, heard: string, other: string): Promise<void> {
  if (!isHeardFrom(heard)) return;
  const text = heard === 'other' ? other.replace(/\s+/g, ' ').trim().slice(0, 100) : '';
  const answer = { heard_from: heard, heard_from_other: text || null };
  try {
    const { data, error } = await supabase.from('signup_attribution').update(answer).eq('user_id', userId).select('user_id');
    if (error || (data && data.length)) return;
    // No row yet: this answer starts it.
    const { error: insertError } = await supabase.from('signup_attribution').insert({ user_id: userId, ...answer });
    if (insertError?.code === '23505') await supabase.from('signup_attribution').update(answer).eq('user_id', userId);
  } catch { /* optional */ }
}
