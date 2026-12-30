/// <reference types="node" />

/**
 * Where Google sends the student back after they allow calendar access. It
 * only hands Google's one-time code to the page, in the part of the address
 * no server sees; the browser that started the link checks `state` is its own
 * and finishes it with the student's sign-in (google-calendar-connections,
 * "connect"). Nothing here says whose account it is.
 *
 * Its address must be an authorized redirect URI on the Google OAuth client.
 * Served by api/google.ts (?route=callback) through a vercel.json rewrite, so
 * the address /api/google-calendar-oauth-callback is unchanged.
 */
export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== 'GET') { res.status(405).json({ error: 'Method not allowed' }); return; }
  const { code, state, error } = req.query as Record<string, string | undefined>;
  const one = (v: unknown) => typeof v === 'string' ? v : '';
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  // Started in the iPhone app: back to the app's own address, which only the sheet that opened Google hears.
  // The app checks `state` is its own and finishes with the student's sign-in, as the page below does.
  if (one(state).startsWith('app.')) { res.redirect(`somastudy://calendar?${new URLSearchParams(one(error) || !one(code) ? { error: one(error).slice(0, 60) || 'missing_params' } : { code: one(code), state: one(state) })}`); return; }
  if (one(error)) { res.redirect(`/settings?gcal_error=${encodeURIComponent(one(error).slice(0, 60))}`); return; }
  if (!one(code) || !one(state)) { res.redirect('/settings?gcal_error=missing_params'); return; }
  res.redirect(`/settings#gcal_code=${encodeURIComponent(one(code))}&gcal_state=${encodeURIComponent(one(state))}`);
}
