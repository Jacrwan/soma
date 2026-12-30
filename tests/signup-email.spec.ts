import { test, expect, type Page } from '@playwright/test';

// Sign-up by email (AuthScreen.tsx): the confirmation link comes back to this
// site with the invite code, and the student can send it again.

type Call = { path: string; body: Record<string, unknown>; redirect: string | null };

async function mockAuth(page: Page, reply: (path: string) => { status?: number; json: unknown }) {
  const calls: Call[] = [];
  await page.route('https://soma-regression.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname.startsWith('/auth/v1/') && req.method() === 'POST') {
      const path = url.pathname.slice('/auth/v1/'.length);
      calls.push({ path, body: req.postDataJSON() ?? {}, redirect: url.searchParams.get('redirect_to') });
      const r = reply(path);
      return route.fulfill({ status: r.status ?? 200, json: r.json });
    }
    return route.fulfill({ json: req.method() === 'GET' ? [] : null });
  });
  return calls;
}

const newUser = (identities: unknown[]) => ({ id: '44444444-4444-4444-8444-444444444444', email: 'friend@example.com', aud: 'authenticated', role: '', created_at: new Date().toISOString(), app_metadata: {}, user_metadata: {}, identities });

async function signUp(page: Page) {
  await page.getByPlaceholder('Email').fill('friend@example.com');
  await page.getByPlaceholder('Password').fill('correct-horse-9');
  await page.getByRole('button', { name: 'Create account' }).click();
}

test('sign-up sends the confirmation link back to this site with the invite code, and can resend it', async ({ page }) => {
  const calls = await mockAuth(page, () => ({ json: newUser([{ id: 'x' }]) }));
  await page.goto('/?ref=abcd2345');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('soma_ref'))).toContain('abcd2345');
  await page.goto('/signup');
  await signUp(page);
  await expect(page.getByRole('status')).toContainText('We sent a confirmation link to friend@example.com');
  const signup = calls.find(c => c.path === 'signup')!;
  expect(signup.redirect).toBe('http://127.0.0.1:5179/dashboard?ref=abcd2345');
  expect(signup.body.data).toEqual({ ref: 'abcd2345' });

  await page.getByRole('button', { name: 'Resend confirmation email' }).click();
  await expect(page.getByRole('status')).toContainText('Sent again to friend@example.com');
  const resend = calls.find(c => c.path === 'resend')!;
  expect(resend.body).toMatchObject({ type: 'signup', email: 'friend@example.com' });
  expect(resend.redirect).toBe('http://127.0.0.1:5179/dashboard?ref=abcd2345');
});

test('a sign-up with an email that already has an account says so instead of "check your email"', async ({ page }) => {
  // auth-js 2.106 reads the user from `user` (a bare user, as older GoTrue sends, reads as none).
  await mockAuth(page, () => ({ json: { user: newUser([]) } }));
  await page.goto('/signup');
  await signUp(page);
  await expect(page.getByRole('alert')).toHaveText('That email already has an account. Log in instead, with Google if that’s how you made it, or reset your password.');
  await expect(page.getByRole('button', { name: 'Resend confirmation email' })).toHaveCount(0);
});

test('an email rate limit is named, not a generic error', async ({ page }) => {
  await mockAuth(page, () => ({ status: 429, json: { code: 429, error_code: 'over_email_send_rate_limit', msg: 'email rate limit exceeded' } }));
  await page.goto('/signup');
  await signUp(page);
  await expect(page.getByRole('alert')).toContainText('Too many emails were sent just now');
});

test('logging in before confirming offers to resend the link', async ({ page }) => {
  const calls = await mockAuth(page, path => path === 'token' ? { status: 400, json: { code: 400, error_code: 'email_not_confirmed', msg: 'Email not confirmed' } } : { json: {} });
  await page.goto('/login');
  await page.getByPlaceholder('Email').fill('friend@example.com');
  await page.getByPlaceholder('Password').fill('correct-horse-9');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).toContainText('Confirm your email first');
  await page.getByRole('button', { name: 'Resend confirmation email' }).click();
  await expect.poll(() => calls.some(c => c.path === 'resend')).toBe(true);
});
