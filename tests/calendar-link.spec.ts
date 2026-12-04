import { test, expect } from '@playwright/test';
import { isConnectedAppToken } from '../api/_delegated';
import { isOurCallback, linkGoogleCalendar } from '../api/_googleCalendarLink';
import callbackModule from '../api/_googleCallback';

const callback = ((callbackModule as any).default ?? callbackModule) as (req: any, res: any) => Promise<void>;

/** Linking a Google Calendar is finished by the browser that started it; connected apps' tokens stay with the connector. */
const jwt = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;

test('a connected app’s token is told apart from a sign-in', () => {
  expect(isConnectedAppToken(jwt({ sub: 'u', client_id: 'abc' }))).toBe(true);
  expect(isConnectedAppToken(jwt({ sub: 'u', role: 'authenticated' }))).toBe(false);
  expect(isConnectedAppToken(jwt({ client_id: '' }))).toBe(false);
  for (const bad of ['', 'x', 'a.b.c', 'a..c']) expect(isConnectedAppToken(bad)).toBe(false);
});

test('only this app’s own callback address is used', () => {
  const uri = 'https://somastudy.app/api/google-calendar-oauth-callback';
  expect(isOurCallback(uri, 'https://somastudy.app')).toBe(true);
  expect(isOurCallback(uri, 'https://evil.example')).toBe(false);
  expect(isOurCallback(uri, undefined)).toBe(false);
  for (const bad of ['https://evil.example/api/google-calendar-oauth-callback', `${uri}?x=1`, 'https://somastudy.app/other', 5]) expect(isOurCallback(bad, 'https://somastudy.app')).toBe(false);
});

test('the callback says nothing about whose account it is, and keeps the code out of requests', async () => {
  const call = async (query: object) => { let to = ''; await callback({ method: 'GET', query }, { setHeader() {}, redirect: (u: string) => { to = u; }, status: () => ({ json() {} }) }); return to; };
  expect(await call({ code: 'c/1', state: 's' })).toBe('/settings#gcal_code=c%2F1&gcal_state=s');
  expect(await call({ error: 'access_denied' })).toBe('/settings?gcal_error=access_denied');
  expect(await call({ code: 'c' })).toBe('/settings?gcal_error=missing_params');
  expect(await call({ code: ['a', 'b'], state: 's' })).toBe('/settings?gcal_error=missing_params');
});

test('the connection is saved for the signed-in student', async () => {
  process.env.GOOGLE_CLIENT_ID = 'id'; process.env.GOOGLE_CLIENT_SECRET = 'secret';
  const saved: Record<string, unknown>[] = [];
  const admin = (rows: object[]) => ({ from: (t: string) => ({ select: () => ({ eq: () => Object.assign(Promise.resolve({ data: rows }), { maybeSingle: async () => ({ data: t === 'subscriptions' ? null : null }) }) }), upsert: async (r: Record<string, unknown>) => { saved.push(r); return { error: null }; } }) });
  const google = (async (url: string) => new Response(JSON.stringify(url.includes('token') ? { access_token: 'a', refresh_token: 'r', expires_in: 10 } : { email: 'me@x.com' }))) as unknown as typeof fetch;
  expect(await linkGoogleCalendar(admin([]), 'me', 'code', 'https://s/cb', google)).toEqual({ email: 'me@x.com' });
  expect(saved[0]).toMatchObject({ user_id: 'me', google_email: 'me@x.com', refresh_token: 'r' });
  expect(await linkGoogleCalendar(admin([{ google_email: 'a' }, { google_email: 'b' }]), 'me', 'code', 'https://s/cb', google)).toEqual({ error: 'limit_reached_2' });
  expect(await linkGoogleCalendar(admin([{ google_email: 'me@x.com' }, { google_email: 'b' }]), 'me', 'code', 'https://s/cb', google)).toEqual({ email: 'me@x.com' });
});

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
for (const mine of [true, false]) test(mine ? 'a link this browser started is finished with its own sign-in' : 'a link it didn’t start is refused, and nothing is sent', async ({ page }) => {
  let sent: Record<string, unknown> | null = null;
  await page.addInitScript(([a, mine]) => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a }));
    if (!sessionStorage.getItem('once')) { sessionStorage.setItem('once', '1'); sessionStorage.setItem('soma_gcal_link', JSON.stringify({ state: mine ? 'abc' : 'other', redirectUri: `${location.origin}/api/google-calendar-oauth-callback` })); }
  }, [account, mine] as const);
  await page.route('https://soma-regression.supabase.co/**', r => r.fulfill({ json: r.request().url().includes('/auth/') ? account : r.request().url().includes('/settings') ? { data: { onboardingCompleted: true } } : [] }));
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [] } }));
  await page.route('**/api/google-calendar-connections', r => { const b = r.request().postDataJSON(); if (b.action === 'connect') { sent = { ...b, auth: r.request().headers().authorization }; return r.fulfill({ json: { email: 'me@x.com' } }); } return r.fulfill({ json: { connections: [] } }); });
  await page.goto('/settings#gcal_code=the-code&gcal_state=abc');
  if (mine) {
    await expect.poll(() => sent).toMatchObject({ code: 'the-code', auth: 'Bearer test-token' });
    await expect(page).not.toHaveURL(/the-code/);
  } else {
    await expect(page).not.toHaveURL(/the-code/);
    await page.waitForTimeout(800);
    expect(sent).toBeNull();
  }
});

/** Students didn't know to tick a calendar after connecting (owner, 2026-12-04): the primary one is ticked for them, and the list is always open. */
async function signedIn(page: import('@playwright/test').Page, selected: { id: string; summary: string }[] = []) {
  const updates: Record<string, unknown>[] = [];
  await page.addInitScript(a => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a }));
  }, account);
  await page.route('https://soma-regression.supabase.co/**', r => r.fulfill({ json: r.request().url().includes('/auth/') ? account : r.request().url().includes('/settings') ? { data: { onboardingCompleted: true } } : [] }));
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [] } }));
  await page.route('**/api/google-calendar-connections', r => {
    const b = r.request().postDataJSON();
    if (b.action === 'list') return r.fulfill({ json: { connections: [{ id: 'c1', googleEmail: 'me@x.com', selectedCalendars: selected, createdAt: '2026-01-01' }] } });
    if (b.action === 'list_calendars') return r.fulfill({ json: { calendars: [{ id: 'main', summary: 'Me', primary: true }, { id: 'hol', summary: 'Holidays' }] } });
    if (b.action === 'update_selected') updates.push(b);
    return r.fulfill({ json: { ok: true } });
  });
  return updates;
}

test('just after connecting, Settings opens on Integrations and ticks the primary calendar', async ({ page }) => {
  const updates = await signedIn(page);
  await page.goto('/settings?gcal_connected=me%40x.com');
  await expect.poll(() => updates[0]).toMatchObject({ connectionId: 'c1', calendars: [{ id: 'main', primary: true }] });
  await expect(page.getByRole('checkbox', { name: 'Me (primary)' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Holidays' })).not.toBeChecked();
  expect(updates).toHaveLength(1);
});

test('an account’s calendars are listed without opening it, and nothing is ticked on a later visit', async ({ page }) => {
  const updates = await signedIn(page);
  await page.goto('/settings?section=integrations');
  await expect(page.getByRole('checkbox', { name: 'Me (primary)' })).not.toBeChecked();
  await page.waitForTimeout(300);
  expect(updates).toHaveLength(0);
});

test('connected with nothing ticked, the Calendar page sends the student to pick, not to Google', async ({ page }) => {
  await signedIn(page);
  await page.goto('/calendar');
  await page.getByRole('button', { name: 'Choose Google calendars' }).click();
  await expect(page).toHaveURL(/\/settings\?section=integrations/);
  await expect(page.getByRole('checkbox', { name: 'Holidays' })).toBeVisible();
});
