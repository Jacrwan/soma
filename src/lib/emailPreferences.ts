/**
 * Study tips, new features and perks by email (signup_survey_migration.sql,
 * 2026-12-05). One email_preferences row per student: set by the checkbox
 * on the setup step "How did you hear about Soma?", changed in Settings → Profile → Emails. Nothing is sent yet; this
 * is the consent record a mailing list will read, and the way to unsubscribe.
 */
import { supabase } from './supabase';
import { noteMissing, tableMissing } from './missingTable';

const TABLE = 'email_preferences';

/** true/false once known, null when there's no row yet, undefined when the table isn't there or the read failed. */
export async function getEmailOptIn(userId: string): Promise<boolean | null | undefined> {
  if (tableMissing(TABLE)) return undefined;
  const { data, error } = await supabase.from(TABLE).select('marketing_opt_in').eq('user_id', userId).maybeSingle();
  if (error) { noteMissing(TABLE, error); return undefined; }
  return data ? !!data.marketing_opt_in : null;
}

/** Saves the choice with when it was made. Returns whether it saved. */
export async function setEmailOptIn(userId: string, optIn: boolean, source: 'onboarding' | 'settings' = 'settings'): Promise<boolean> {
  const now = new Date().toISOString();
  const { error } = await supabase.from(TABLE).upsert({
    user_id: userId,
    marketing_opt_in: optIn,
    ...(optIn ? { opted_in_at: now } : { opted_out_at: now }),
    source,
    updated_at: now,
  }, { onConflict: 'user_id' });
  if (error) noteMissing(TABLE, error);
  return !error;
}
