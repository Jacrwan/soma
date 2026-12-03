/// <reference types="node" />
import { computeStatus } from './_trial';

const CALENDAR_LIMIT_FREE = 2;
const CALENDAR_LIMIT_PREMIUM = 3;
const CALLBACK = '/api/google-calendar-oauth-callback';

// Same tiering the rest of the app uses for premium-gated features: a trial
// counts as premium while it lasts.
async function getCalendarLimit(admin: any, userId: string): Promise<number> {
  const { data: sub } = await admin.from('subscriptions').select('status, trial_start, extension_start, stripe_subscription_id, free_week_until').eq('user_id', userId).maybeSingle();
  return sub && ['trialing', 'trial_extended', 'active'].includes(computeStatus(sub)) ? CALENDAR_LIMIT_PREMIUM : CALENDAR_LIMIT_FREE;
}

/** Only this app's own callback, where the page that asked is being served. */
export function isOurCallback(uri: unknown, origin: string | undefined): uri is string {
  if (typeof uri !== 'string' || !origin) return false;
  try { const u = new URL(uri); return u.origin === origin && u.pathname === CALLBACK && !u.search && !u.hash; } catch { return false; }
}

/**
 * Turns Google's code into a saved connection for the signed-in student. The
 * browser that started the link finishes it, with its own sign-in
 * (src/lib/googleCalendarConnections.ts).
 */
export async function linkGoogleCalendar(admin: any, userId: string, code: string, redirectUri: string, fetchImpl: typeof fetch = fetch): Promise<{ email: string } | { error: string }> {
  const clientId = process.env.GOOGLE_CLIENT_ID, clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return { error: 'server_misconfigured' };
  const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }).toString(),
  });
  if (!tokenRes.ok) { console.error('[gcal-link] token exchange failed:', tokenRes.status); return { error: 'token_exchange_failed' }; }
  const tokens = await tokenRes.json() as { access_token?: string; refresh_token?: string; expires_in?: number };
  if (!tokens.access_token) return { error: 'no_access_token' };
  // prompt=consent should guarantee one; without it the connection couldn't be refreshed later.
  if (!tokens.refresh_token) return { error: 'no_refresh_token' };
  const infoRes = await fetchImpl('https://www.googleapis.com/oauth2/v2/userinfo', { headers: { Authorization: `Bearer ${tokens.access_token}` } });
  if (!infoRes.ok) return { error: 'userinfo_failed' };
  const { email } = await infoRes.json() as { email?: string };
  if (!email) return { error: 'no_email' };
  // Reconnecting an account already on file never counts against the limit.
  const { data: existing } = await admin.from('google_calendar_connections').select('id, google_email').eq('user_id', userId);
  if (!(existing ?? []).some((c: { google_email: string }) => c.google_email === email)) {
    const limit = await getCalendarLimit(admin, userId);
    if ((existing ?? []).length >= limit) return { error: `limit_reached_${limit}` };
  }
  const { error } = await admin.from('google_calendar_connections').upsert({
    user_id: userId, google_email: email, refresh_token: tokens.refresh_token, access_token: tokens.access_token,
    access_token_expires_at: new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000).toISOString(),
  }, { onConflict: 'user_id,google_email' });
  if (error) { console.error('[gcal-link] save failed:', error.message); return { error: 'save_failed' }; }
  return { email };
}
