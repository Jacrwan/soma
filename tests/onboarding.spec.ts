import { test, expect, type Page } from '@playwright/test';

/**
 * Sign-up (src/components/Onboarding/OnboardingFlow.tsx): age, education,
 * Canvas through its calendar link, Google Calendar, the free trial, then the
 * dashboard. And the extension's hand-off for a new account: the extension
 * belongs to the browser, so whatever Canvas it holds waits for the student's
 * yes instead of filling the new account (src/lib/canvasExtension.ts).
 */

const now = new Date().toISOString();
const account = { id: '22222222-2222-4222-8222-222222222222', email: 'new@example.com', aud: 'authenticated', role: 'authenticated', created_at: now, app_metadata: {}, user_metadata: { full_name: 'New Student' } };
type Row = Record<string, unknown>;

const snapshot = (host = 'bcourses.berkeley.edu') => ({
  v: 1, host, syncedAt: new Date().toISOString(),
  courses: [{ id: 61, name: 'CS 61A Fall 2026', courseCode: 'CS 61A', weighted: false }],
  groups: [],
  assignments: [{ id: 1, courseId: 61, name: 'Hog project', dueAt: new Date(Date.now() + 3 * 86_400_000).toISOString(), htmlUrl: `https://${host}/courses/61/assignments/1`, description: '', pointsPossible: 25, groupId: null, workflowState: 'unsubmitted' }],
  announcements: [],
});

interface Options {
  /** Where sign-up picks up, as if the page had reloaded partway. */
  progress?: Row;
  settings?: Row;
  /** Hosts this account already has in canvas_snapshots. */
  connected?: string[];
  subscription?: Row;
  calendars?: Row[];
  createdAt?: string;
  /** Settings can't be read. */
  settingsFail?: boolean;
}

async function setup(page: Page, o: Options = {}) {
  const saved: Row[] = [];
  const deleted: string[] = [];
  const user = { ...account, created_at: o.createdAt ?? now };
  await page.addInitScript(({ a, progress }) => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a }));
    if (progress && !sessionStorage.getItem('soma_ob_seeded')) {
      sessionStorage.setItem('soma_ob_progress', JSON.stringify(progress));
      sessionStorage.setItem('soma_ob_seeded', '1');
    }
  }, { a: user, progress: o.progress ?? null });
  const writes: { table: string; method: string; body: Row; query: string }[] = [];
  let settings: Row = { theme: 'light', ...(o.settings ?? {}) };
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: user });
    if ((table === 'signup_attribution' || table === 'email_preferences') && req.method() !== 'GET') {
      writes.push({ table, method: req.method(), body: req.postDataJSON() as Row, query: url.search });
      return route.fulfill({ status: req.method() === 'POST' ? 201 : 200, json: [] });
    }
    if (table === 'settings') {
      if (req.method() !== 'GET') { settings = (req.postDataJSON() as { data: Row }).data; return route.fulfill({ json: null }); }
      return o.settingsFail ? route.fulfill({ status: 503, json: { message: 'down' } }) : route.fulfill({ json: { data: settings } });
    }
    if (table === 'canvas_snapshots') {
      if (req.method() === 'POST') saved.push(req.postDataJSON() as Row);
      if (req.method() === 'DELETE') deleted.push(url.search);
      return route.fulfill({ json: req.method() === 'GET' ? (o.connected ?? []).map(host => ({ host, payload: null })) : [] });
    }
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? null : [] });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: o.subscription ?? { status: 'free' } }));
  await page.route('**/api/google-calendar-connections', r => {
    const body = r.request().postDataJSON() as { action?: string };
    if (body.action === 'list') return r.fulfill({ json: { connections: o.calendars ?? [] } });
    if (body.action === 'list_calendars') return r.fulfill({ json: { calendars: [{ id: 'main', summary: 'Me', primary: true }, { id: 'hol', summary: 'Holidays' }] } });
    return r.fulfill({ json: { ok: true } });
  });
  return { saved, deleted, writes, settings: () => settings };
}

const extensionSays = (page: Page, msg: Row) =>
  page.evaluate(m => window.postMessage({ source: 'soma-extension', ...m }, window.location.origin), msg);

const finished = { onboardingCompleted: true, walkthroughCompleted: true };
const onCanvasStep = { step: 3, birthday: '2006-05-01', education: 'college' };

test('a new account does not take the Canvas the extension already has until the student says yes', async ({ page }) => {
  const { saved } = await setup(page, { settings: finished });
  await page.goto('/deadlines');
  await expect(page.getByLabel('Paste it here')).toBeVisible();

  await extensionSays(page, { type: 'present', version: '1.4.0' });
  await extensionSays(page, { type: 'canvas_snapshot', snapshot: snapshot() });

  await expect(page.getByText(/already has Canvas from/)).toContainText('bcourses.berkeley.edu');
  await page.waitForTimeout(300);
  expect(saved).toHaveLength(0);
  await expect(page.getByText('Hog project')).toHaveCount(0);

  await page.getByRole('button', { name: 'Yes, use it' }).click();
  await expect(page.getByText('Hog project').first()).toBeVisible();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ user_id: account.id, host: 'bcourses.berkeley.edu' });
});

test('another account’s Canvas left in this browser does not show for a new sign-in', async ({ page }) => {
  await page.addInitScript(s => {
    if (sessionStorage.getItem('soma_left_over')) return;
    sessionStorage.setItem('soma_left_over', '1');
    localStorage.setItem('soma_local_owner', '99999999-9999-4999-8999-999999999999');
    localStorage.setItem('soma_canvas_deep_sync', JSON.stringify({ [s.host]: s }));
  }, snapshot('djusd.instructure.com'));
  await setup(page, { settings: finished });
  await page.goto('/deadlines');
  await page.getByRole('button', { name: 'Use the Chrome extension instead' }).click();
  await expect(page.getByText('Add Soma for Canvas to Chrome')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add to Chrome' })).toHaveAttribute('href', /chromewebstore\.google\.com\/detail\/soma-for-canvas\/hfiggdemebihcchcinhdmenhdebioanm/);
  await expect(page.getByText(/djusd\.instructure\.com/)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('soma_canvas_deep_sync'))).toBeNull();
});

test('the walkthrough video is whole: the sign-up card starts at the top on a short window', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await setup(page, { progress: onCanvasStep });
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Bring in Canvas' })).toBeVisible();
  const logo = await page.getByText('Soma', { exact: true }).first().boundingBox();
  expect(logo!.y).toBeGreaterThanOrEqual(0);
  // Nothing is above the scroll start.
  expect(await page.evaluate(() => {
    const overlay = document.querySelector('[class*="overlay"]')!;
    return overlay.firstElementChild!.getBoundingClientRect().top - overlay.getBoundingClientRect().top;
  })).toBeGreaterThanOrEqual(0);
});

test('Google Calendar and the free trial come after Canvas, and each can be skipped', async ({ page }) => {
  await setup(page, { progress: onCanvasStep });
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Skip for now' }).click();

  await expect(page.getByRole('heading', { name: 'Add your Google Calendar' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect Google Calendar' })).toBeVisible();
  await page.getByRole('button', { name: 'Skip for now' }).click();

  await expect(page.getByRole('heading', { name: /Try everything free/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start free trial' })).toBeVisible();
  await page.getByRole('button', { name: 'Not now' }).click();

  await expect(page.getByRole('heading', { name: /You're all set/ })).toBeVisible();
});

test('the last sign-up step shows the invite link (5 friends = a free week)', async ({ page }) => {
  await setup(page, { progress: { ...onCanvasStep, step: 6 } });
  await page.route('**/api/stripe', r => r.fulfill({ json: r.request().postDataJSON().action === 'referral-status'
    ? { code: 'abcd2345', counted: 0, needed: 5, waitUntil: null, windowDays: 60, totalFriends: 0, rewards: [] }
    : { status: 'free' } }));
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: /You're all set/ })).toBeVisible();
  await expect(page.getByText('When 5 of them sign up with your link')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Your invite link' })).toHaveValue('https://somastudy.app/?ref=abcd2345');
});

test('a connected Google account shows, and its main calendar is picked for the student', async ({ page }) => {
  const picked: Row[] = [];
  await setup(page, { progress: { ...onCanvasStep, step: 4 }, calendars: [{ id: 'c1', googleEmail: 'new@gmail.com', selectedCalendars: [], createdAt: now }] });
  await page.route('**/api/google-calendar-connections', async r => {
    const body = r.request().postDataJSON() as { action?: string };
    if (body.action === 'update_selected') picked.push(body as Row);
    await r.fallback();
  });
  await page.goto('/settings');
  await expect(page.getByText('new@gmail.com')).toBeVisible();
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await expect.poll(() => picked.length).toBe(1);
  expect(picked[0]).toMatchObject({ connectionId: 'c1', calendars: [{ id: 'main', primary: true }] });
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: /Try everything free/ })).toBeVisible();
});

test('the trial step is skipped for an account that already had a trial', async ({ page }) => {
  await setup(page, { progress: { ...onCanvasStep, step: 4 }, subscription: { status: 'trialing', trial_start: now } });
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByRole('heading', { name: /You're all set/ })).toBeVisible();
});

test('sign-up picks up after leaving for Google, even past the five minutes a new account gets', async ({ page }) => {
  await setup(page, { progress: { ...onCanvasStep, step: 4 }, createdAt: '2026-01-01T00:00:00Z' });
  await page.goto('/settings?gcal_connected=new%40gmail.com');
  await expect(page.getByRole('heading', { name: 'Add your Google Calendar' })).toBeVisible();
});

test('a free account is not asked to start a trial every time it opens Soma', async ({ page }) => {
  await setup(page, { settings: { onboardingCompleted: true, walkthroughCompleted: true }, createdAt: '2026-01-01T00:00:00Z' });
  await page.goto('/dashboard');
  await page.waitForTimeout(800);
  await expect(page.getByText('Start your free trial')).toHaveCount(0);
});

test('Settings disconnects one Canvas site, and it can be connected again', async ({ page }) => {
  const { saved, deleted } = await setup(page, { settings: { onboardingCompleted: true, walkthroughCompleted: true }, connected: ['bcourses.berkeley.edu'], createdAt: '2026-01-01T00:00:00Z' });
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Integrations' }).click();
  // Signed in and listening, as when the extension answers the app's hello.
  await expect(page.getByRole('link', { name: 'Add to Chrome' })).toBeVisible();
  await extensionSays(page, { type: 'present', version: '1.4.0' });
  await extensionSays(page, { type: 'canvas_snapshot', snapshot: snapshot() });
  await expect(page.getByText('bcourses.berkeley.edu')).toBeVisible();
  await expect.poll(() => saved.length).toBe(1);

  page.once('dialog', d => void d.accept());
  await page.getByRole('button', { name: 'Disconnect' }).first().click();
  await expect.poll(() => deleted.length).toBe(1);
  expect(deleted[0]).toContain(`user_id=eq.${account.id}`);
  expect(deleted[0]).toContain('host=eq.bcourses.berkeley.edu');
  await expect(page.getByText('In this browser, not on this account')).toBeVisible();

  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect.poll(() => saved.length).toBe(2);
  await expect(page.getByText('In this browser, not on this account')).toHaveCount(0);
});

// "How did you hear about Soma?", a setup step after education (2026-12-05).
// Optional; the email list is its own checkbox, apart from the Terms line,
// and starts ticked (EMAIL_OPT_IN_DEFAULT in signupAnswers.ts).
const onHeardStep = { ...onCanvasStep, step: 7 };

test('setup asks how they heard about Soma after education, and saves the answer and the email choice', async ({ page }) => {
  const { writes } = await setup(page, { progress: onHeardStep });
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'How did you hear about Soma?' })).toBeVisible();
  await expect(page.getByLabel('Step 3 of 6')).toBeVisible();
  await expect(page.getByRole('radio')).toHaveText(['Instagram', 'TikTok', 'Reddit', 'A friend', 'Search (Google, etc.)', 'Other']);
  const box = page.getByRole('checkbox', { name: /study tips, new features and perks/ });
  await expect(box).toBeChecked();
  await expect(page.getByText('By using Soma you agree to our')).not.toContainText(/tips|email me/i);

  await page.getByRole('radio', { name: 'Other' }).click();
  await expect(page.getByRole('radio', { name: 'Other' })).toHaveAttribute('aria-checked', 'true');
  await page.getByPlaceholder('Where? (optional)').fill('  my   RA ');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Bring in Canvas' })).toBeVisible();

  // Added to a row the account already has, or (as here) a row of its own.
  const answers = () => writes.filter(w => w.table === 'signup_attribution');
  await expect.poll(() => answers().length).toBe(2);
  const [update, insert] = answers();
  expect(update).toMatchObject({ method: 'PATCH', body: { heard_from: 'other', heard_from_other: 'my RA' } });
  expect(update.query).toContain(`user_id=eq.${account.id}`);
  expect(insert).toMatchObject({ method: 'POST', body: { user_id: account.id, heard_from: 'other', heard_from_other: 'my RA' } });
  await expect.poll(() => writes.filter(w => w.table === 'email_preferences').length).toBe(1);
  const pref = writes.find(w => w.table === 'email_preferences')!;
  expect(pref.body).toMatchObject({ user_id: account.id, marketing_opt_in: true, source: 'onboarding' });
  expect(Date.parse(pref.body.opted_in_at as string)).toBeGreaterThan(Date.now() - 60_000);

  // Back from Canvas returns here.
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: 'How did you hear about Soma?' })).toBeVisible();
});

test('skipping the question saves no answer; unticking saves a no with the time', async ({ page }) => {
  const { writes } = await setup(page, { progress: onHeardStep });
  await page.goto('/dashboard');
  await page.getByRole('checkbox', { name: /study tips/ }).uncheck();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Bring in Canvas' })).toBeVisible();
  await expect.poll(() => writes.filter(w => w.table === 'email_preferences').length).toBe(1);
  const pref = writes.find(w => w.table === 'email_preferences')!;
  expect(pref.body).toMatchObject({ marketing_opt_in: false, source: 'onboarding' });
  expect(pref.body.opted_out_at).toBeTruthy();
  expect(writes.filter(w => w.table === 'signup_attribution')).toHaveLength(0);
});

test('Settings → Profile → Emails unsubscribes, and is hidden before the migration', async ({ page }) => {
  const writes: Row[] = [];
  let missing = false;
  await page.addInitScript(a => { localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a })); }, { ...account, created_at: '2026-01-01T00:00:00Z' });
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: { ...account, created_at: '2026-01-01T00:00:00Z' } });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light' } } });
    if (table === 'email_preferences') {
      if (missing) return route.fulfill({ status: 404, json: { code: 'PGRST205', message: 'Could not find the table public.email_preferences in the schema cache' } });
      if (req.method() === 'GET') return route.fulfill({ json: [{ marketing_opt_in: true }] });
      writes.push(req.postDataJSON() as Row);
      return route.fulfill({ status: 201, body: '' });
    }
    return route.fulfill({ json: req.method() === 'GET' ? [] : null });
  });
  await page.route('**/api/**', r => r.fulfill({ json: { connections: [] } }));
  await page.goto('/settings');
  const box = page.getByRole('checkbox', { name: 'Study tips, new features and perks' });
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ user_id: account.id, marketing_opt_in: false, source: 'settings' });
  expect(writes[0].opted_out_at).toBeTruthy();
  expect(writes[0].opted_in_at).toBeUndefined();
  await expect(box).not.toBeChecked();

  missing = true;
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await expect(page.getByText('Emails', { exact: true })).toHaveCount(0);
});

// ── Leaving partway (2026-12-29) ────────────────────────────────────────────
// Setup was only offered for five minutes after sign-up and lived in the tab:
// a student who left at the Canvas step and came back never saw it again.

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const berkeley = { name: 'University of California, Berkeley', country: 'US' };

test('sign-up asks for the Canvas link only: no extension, even when the browser has one', async ({ page }) => {
  await setup(page, { progress: onCanvasStep });
  await page.goto('/dashboard');
  await expect(page.getByLabel('Paste it here')).toBeVisible();
  await extensionSays(page, { type: 'present', version: '1.4.0' });
  await extensionSays(page, { type: 'canvas_snapshot', snapshot: snapshot() });
  await page.waitForTimeout(300);
  await expect(page.getByText(/extension|Add to Chrome/i)).toHaveCount(0);
});

test('leaving setup partway and coming back opens it on the same step, answers kept', async ({ page, context }) => {
  const state = await setup(page);
  await page.goto('/dashboard');
  await page.getByLabel('Date of birth').fill('2006-05-01');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: /College/ }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Bring in Canvas' })).toBeVisible();
  await expect(page.getByText('Welcome back')).toHaveCount(0);
  await expect.poll(() => state.settings()).toMatchObject({ setupStep: 3, birthYear: 2006, educationLevel: 'college', theme: 'light' });
  // Only the year is kept, as the page says.
  expect(JSON.stringify(state.settings())).not.toContain('2006-05');
  await page.close();

  // A new tab, days later: nothing in this browser but the sign-in.
  const again = await context.newPage();
  const later = await setup(again, { settings: state.settings(), createdAt: daysAgo(3) });
  await again.goto('/dashboard');
  await expect(again.getByRole('heading', { name: 'Bring in Canvas' })).toBeVisible();
  await expect(again.getByText('Welcome back. Your answers are saved, so you can pick up here.')).toBeVisible();
  await again.getByRole('button', { name: 'Skip for now' }).click();
  await expect(again.getByText('Welcome back')).toHaveCount(0);
  await again.getByRole('button', { name: 'Skip for now' }).click();
  await again.getByRole('button', { name: 'Not now' }).click();
  await again.getByRole('button', { name: 'Start using Soma' }).click();
  await expect.poll(() => later.settings()).toMatchObject({ onboardingCompleted: true, birthYear: 2006, educationLevel: 'college' });
  expect(later.settings()).not.toHaveProperty('setupStep');
});

test('coming back keeps the university, and doesn’t ask for the birthday again', async ({ page }) => {
  await setup(page, { settings: { setupStep: 2, birthYear: 2006, educationLevel: 'college', university: berkeley }, createdAt: daysAgo(3) });
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'What best describes you?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('link', { name: 'Open bCourses' })).toBeVisible();
});

test('an account that never finished setup still gets it days later', async ({ page }) => {
  await setup(page, { createdAt: daysAgo(3) });
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'First, confirm your age' })).toBeVisible();
});

test('setup never opens for a finished account, an older one, or when settings can’t be read', async ({ page, context }) => {
  for (const o of [{ settings: finished, createdAt: daysAgo(3) }, { createdAt: '2026-05-01T00:00:00Z' }, { createdAt: daysAgo(3), settingsFail: true }]) {
    const p = await context.newPage();
    await setup(p, o);
    await p.goto('/dashboard');
    await expect(p.getByRole('heading', { name: 'Focus', exact: true })).toBeVisible();
    await p.waitForTimeout(500);
    await expect(p.getByText('First, confirm your age')).toHaveCount(0);
    await p.close();
  }
  await page.close();
});
