import { test, expect, type Page } from '@playwright/test';
import { cleanTag, referrerHost, sourceOf, sourceOnAccount } from '../src/lib/signupSource';

// Where sign-ups come from, 2026-12-05. The owner shares links like
// somastudy.app/?ref=reddit and ?ref=ig and wants to see which channel each
// sign-up came from. The first tagged visit on a browser is kept; a new
// account saves it once to its own signup_attribution row.

const KEY = 'soma_signup_source';

test('a visit’s tags are cleaned; the referring site is kept as its host only', () => {
  expect(cleanTag(' Reddit ')).toBe('reddit');
  expect(cleanTag('ig')).toBe('ig');
  expect(cleanTag('<script>')).toBeNull();
  expect(cleanTag('x'.repeat(65))).toBeNull();
  expect(referrerHost('https://www.reddit.com/r/college/comments/abc?utm=1', 'somastudy.app')).toBe('reddit.com');
  // Its own pages, sign-in and checkout say nothing about how the student found Soma.
  expect(referrerHost('https://somastudy.app/pricing', 'somastudy.app')).toBeNull();
  expect(referrerHost('https://accounts.google.com/o/oauth2', 'somastudy.app')).toBeNull();
  expect(referrerHost('https://abc.supabase.co/auth/v1/callback', 'somastudy.app')).toBeNull();
  expect(referrerHost('', 'somastudy.app')).toBeNull();
  const s = sourceOf('?ref=Reddit&utm_source=reddit&utm_medium=post&utm_campaign=Finals_2026&email=a@b.c', 'https://l.instagram.com/', '/pricing', 'somastudy.app', Date.parse('2026-12-05T00:00:00Z'));
  expect(s).toEqual({ ref: 'reddit', utm_source: 'reddit', utm_medium: 'post', utm_campaign: 'finals_2026', referrer_host: 'l.instagram.com', landing_path: '/pricing', first_seen_at: '2026-12-05T00:00:00.000Z' });
});

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', email_confirmed_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const newAccount = () => ({ ...account, id: '33333333-3333-4333-8333-333333333333', created_at: new Date().toISOString() });

async function signIn(page: Page, user: typeof account, opts: { missing?: boolean } = {}) {
  const inserts: any[] = [];
  await page.addInitScript(u => { localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: u })); }, user);
  await page.route('https://soma-regression.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: user });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light' } } });
    if (table === 'signup_attribution' && req.method() === 'POST') {
      if (opts.missing) return route.fulfill({ status: 404, json: { code: 'PGRST205', message: 'Could not find the table public.signup_attribution in the schema cache' } });
      inserts.push(req.postDataJSON());
      return route.fulfill({ status: 201, body: '' });
    }
    return route.fulfill({ json: req.method() === 'GET' ? [] : null });
  });
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  return inserts;
}

const kept = (page: Page) => page.evaluate(k => localStorage.getItem(k), KEY);

test('the first tagged visit is kept, and a new account saves it once', async ({ page }) => {
  // An untagged visit first: a tagged one replaces it.
  await page.goto('/');
  await expect.poll(async () => JSON.parse((await kept(page)) ?? '{}').ref).toBeNull();
  await page.goto('/?ref=reddit&utm_campaign=finals', { referer: 'https://www.reddit.com/r/college' });
  await expect.poll(async () => JSON.parse((await kept(page)) ?? '{}')).toMatchObject({ ref: 'reddit', utm_campaign: 'finals', referrer_host: 'reddit.com', landing_path: '/' });
  // A later tagged visit doesn't: first touch.
  await page.goto('/?ref=ig');
  await expect.poll(async () => JSON.parse((await kept(page)) ?? '{}').ref).toBe('reddit');

  const inserts = await signIn(page, newAccount());
  await page.goto('/settings');
  await expect.poll(() => inserts.length).toBe(1);
  expect(inserts[0]).toMatchObject({ user_id: '33333333-3333-4333-8333-333333333333', ref: 'reddit', utm_campaign: 'finals', referrer_host: 'reddit.com' });
  await expect.poll(() => kept(page)).toBe('{"done":true}');
  // Later visits on this browser, tagged or not, are not new sign-ups.
  await page.goto('/?ref=ig');
  await page.waitForTimeout(500);
  expect(inserts).toHaveLength(1);
});

test('an old account never saves a source', async ({ page }) => {
  await page.goto('/?ref=ig');
  await expect.poll(() => kept(page)).toContain('"ig"');
  const inserts = await signIn(page, account);
  await page.goto('/settings');
  await expect.poll(() => kept(page)).toBe('{"done":true}');
  expect(inserts).toHaveLength(0);
});

test('before the migration runs, the source stays on the browser for the next sign-in', async ({ page }) => {
  await page.goto('/?ref=tiktok');
  await expect.poll(() => kept(page)).toContain('"tiktok"');
  await signIn(page, newAccount(), { missing: true });
  await page.goto('/settings');
  await page.waitForTimeout(800);
  expect(await kept(page)).toContain('"tiktok"');
});

test('an email sign-up keeps its source when the confirmation link opens in another browser', async ({ page, browser }) => {
  // Instagram's own browser: the visit and the sign-up.
  const sent: any[] = [];
  await page.route('https://soma-regression.supabase.co/**', route => {
    if (route.request().url().includes('/auth/v1/signup')) sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: newAccount().id, email: account.email, identities: [{ id: 'x' }] } });
  });
  await page.goto('/?ref=ig&utm_campaign=rivalry', { referer: 'https://l.instagram.com/' });
  await expect.poll(() => kept(page)).toContain('rivalry');
  await page.goto('/signup');
  await page.getByPlaceholder('Email').fill('student@example.com');
  await page.getByPlaceholder('Password').fill('correct-horse-9');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].data.source).toMatchObject({ ref: 'ig', utm_campaign: 'rivalry', referrer_host: 'l.instagram.com', landing_path: '/' });

  // The phone's browser: the link from the email, on a visit of its own.
  const other = await browser.newPage();
  const inserts = await signIn(other, { ...newAccount(), user_metadata: sent[0].data });
  await other.goto('/dashboard', { referer: 'https://mail.example.com/' });
  await expect.poll(() => inserts.length).toBe(1);
  expect(inserts[0]).toMatchObject({ user_id: newAccount().id, ref: 'ig', utm_campaign: 'rivalry', referrer_host: 'l.instagram.com', landing_path: '/' });
  await expect.poll(() => kept(other)).toBe('{"done":true}');
  await other.close();
});

test('a source read back from the account is checked like a visit’s', () => {
  expect(sourceOnAccount(undefined)).toBeNull();
  expect(sourceOnAccount('ig')).toBeNull();
  expect(sourceOnAccount({ landing_path: '/' })).toBeNull();
  expect(sourceOnAccount({ ref: '<script>', utm_source: 7, referrer_host: 'a b' })).toBeNull();
  expect(sourceOnAccount({ ref: 'IG', referrer_host: 'x y', first_seen_at: 'never', extra: 1 })).toEqual({ ref: 'ig', utm_source: null, utm_medium: null, utm_campaign: null, referrer_host: null, landing_path: '/', first_seen_at: expect.any(String) });
});
