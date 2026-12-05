import { test, expect, type Page } from '@playwright/test';

// Sign-up extras, 2026-12-05 (signupAnswers.ts): an optional "Where did you
// hear about Soma?" and an email-list checkbox, separate from accepting the
// Terms. Both are kept on the browser when the student presses Create account
// or Continue with Google, and saved on the new account's first sign-in. The
// checkbox can be undone in Settings → Profile → Emails.

const KEY = 'soma_signup_answers';
const account = { id: '55555555-5555-4555-8555-555555555555', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: new Date().toISOString(), email_confirmed_at: new Date().toISOString(), app_metadata: { provider: 'email' }, user_metadata: {} };

// Signed out: nothing reaches the network (routes added later take precedence).
test.beforeEach(async ({ page }) => {
  await page.route('https://soma-regression.supabase.co/**', route => route.fulfill({ json: route.request().method() === 'GET' ? [] : null }));
});

type Opts = { missingColumns?: boolean; missingTable?: boolean; optIn?: boolean | null };

/** The new account signed in, with every Supabase call answered here. */
async function signIn(page: Page, opts: Opts = {}) {
  const rows: any[] = [], prefs: { method: string; body: any; prefer: string }[] = [];
  await page.addInitScript(u => { localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: u })); }, account);
  await page.route('https://soma-regression.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light' } } });
    if (table === 'signup_attribution' && req.method() === 'POST') {
      if (opts.missingColumns) return route.fulfill({ status: 400, json: { code: 'PGRST204', message: "Could not find the 'heard_from' column of 'signup_attribution' in the schema cache" } });
      rows.push(req.postDataJSON());
      return route.fulfill({ status: 201, body: '' });
    }
    if (table === 'email_preferences') {
      if (opts.missingTable) return route.fulfill({ status: 404, json: { code: 'PGRST205', message: 'Could not find the table public.email_preferences in the schema cache' } });
      if (req.method() === 'GET') return route.fulfill({ json: opts.optIn == null ? [] : [{ marketing_opt_in: opts.optIn }] });
      prefs.push({ method: req.method(), body: req.postDataJSON(), prefer: req.headers()['prefer'] ?? '' });
      return route.fulfill({ status: 201, body: '' });
    }
    return route.fulfill({ json: req.method() === 'GET' ? [] : null });
  });
  await page.route('**/api/**', route => route.fulfill({ json: { connections: [] } }));
  return { rows, prefs };
}

const kept = (page: Page) => page.evaluate(k => localStorage.getItem(k), KEY);

/** Fills in the sign-up page and presses Create account; the confirmation email "is sent". */
async function signUpByEmail(page: Page, pick: (page: Page) => Promise<void>) {
  await page.route('https://soma-regression.supabase.co/auth/v1/signup**', route => route.fulfill({ json: { user: { ...account, identities: [{ id: 'x' }] } } }));
  await page.goto('/signup');
  await pick(page);
  await page.getByPlaceholder('Email').fill('student@example.com');
  await page.getByPlaceholder('Password').fill('correct-horse-9');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('status')).toContainText('We sent a confirmation link');
}

test('the sign-up page asks where they heard about Soma (optional) and offers the email list apart from the Terms', async ({ page }) => {
  await page.goto('/signup');
  const heard = page.getByLabel('Where did you hear about Soma? (optional)');
  await expect(heard).toHaveValue('');
  await expect(heard.locator('option')).toHaveText(['Choose one', 'Instagram', 'TikTok', 'Reddit', 'A friend', 'Search (Google, etc.)', 'Other']);
  await expect(page.getByPlaceholder('Where? (optional)')).toHaveCount(0);
  await heard.selectOption('other');
  await expect(page.getByPlaceholder('Where? (optional)')).toBeVisible();
  const box = page.getByRole('checkbox', { name: /study tips, new features and perks/ });
  await expect(box).toBeChecked();
  // Accepting the Terms stays its own sentence; the list is never part of it.
  await expect(page.getByText('By creating an account you agree to our')).not.toContainText(/email|tips/i);
  // Logging in asks nothing.
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByLabel('Where did you hear about Soma? (optional)')).toHaveCount(0);
  await expect(box).toHaveCount(0);
});

test('a new account saves its answer with its sign-up source and its email choice with the time', async ({ page }) => {
  await page.goto('/?ref=ig');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('soma_signup_source'))).toContain('"ig"');
  await signUpByEmail(page, async p => {
    await p.getByLabel('Where did you hear about Soma? (optional)').selectOption('other');
    await p.getByPlaceholder('Where? (optional)').fill('  my   RA  ');
  });
  expect(JSON.parse((await kept(page))!)).toMatchObject({ heard_from: 'other', heard_from_other: 'my RA', email_opt_in: true });

  const { rows, prefs } = await signIn(page);
  await page.goto('/settings');
  await expect.poll(() => prefs.length).toBe(1);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ user_id: account.id, ref: 'ig', heard_from: 'other', heard_from_other: 'my RA' });
  expect(prefs[0].body).toMatchObject({ user_id: account.id, marketing_opt_in: true, source: 'signup' });
  expect(Date.parse(prefs[0].body.opted_in_at)).toBeGreaterThan(Date.now() - 60_000);
  // A choice already made in Settings is never overwritten by the sign-up one.
  expect(prefs[0].prefer).toContain('resolution=ignore-duplicates');
  await expect.poll(() => kept(page)).toBeNull();
});

test('unticking the box saves a no, and skipping the question saves no answer', async ({ page }) => {
  await signUpByEmail(page, p => p.getByRole('checkbox', { name: /study tips/ }).uncheck());
  const { rows, prefs } = await signIn(page);
  await page.goto('/settings');
  await expect.poll(() => prefs.length).toBe(1);
  expect(prefs[0].body).toMatchObject({ marketing_opt_in: false, opted_in_at: null });
  for (const r of rows) expect(r.heard_from).toBeUndefined();
});

test('Continue with Google keeps the answers for the account it comes back with', async ({ page }) => {
  await page.route('https://soma-regression.supabase.co/auth/v1/authorize**', route => route.fulfill({ body: 'google' }));
  await page.goto('/signup');
  await page.getByLabel('Where did you hear about Soma? (optional)').selectOption('tiktok');
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await page.waitForURL(/\/auth\/v1\/authorize/);
  await page.goto('/');
  expect(JSON.parse((await kept(page))!)).toMatchObject({ heard_from: 'tiktok', email_opt_in: true });
});

test('before the migration runs, the answers stay on the browser for the next sign-in', async ({ page }) => {
  await signUpByEmail(page, p => p.getByLabel('Where did you hear about Soma? (optional)').selectOption('reddit'));
  await signIn(page, { missingColumns: true, missingTable: true });
  await page.goto('/settings');
  await page.waitForTimeout(800);
  const a = JSON.parse((await kept(page))!);
  expect(a).toMatchObject({ heard_from: 'reddit', email_opt_in: true });
  expect(a.saved?.row).toBeFalsy();
  expect(a.saved?.email).toBeFalsy();
});

test('Settings → Profile → Emails unsubscribes, with the time', async ({ page }) => {
  const { prefs } = await signIn(page, { optIn: true });
  await page.goto('/settings');
  const box = page.getByRole('checkbox', { name: 'Study tips, new features and perks' });
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect.poll(() => prefs.length).toBe(1);
  expect(prefs[0].body).toMatchObject({ user_id: account.id, marketing_opt_in: false, source: 'settings' });
  expect(prefs[0].body.opted_out_at).toBeTruthy();
  expect(prefs[0].body.opted_in_at).toBeUndefined();
  await expect(box).not.toBeChecked();
});

test('without the email table, Settings shows no Emails row', async ({ page }) => {
  await signIn(page, { missingTable: true });
  await page.goto('/settings');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await expect(page.getByText('Emails', { exact: true })).toHaveCount(0);
});
