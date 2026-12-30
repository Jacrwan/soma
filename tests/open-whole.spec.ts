import { test, expect, type Page } from '@playwright/test';

/**
 * Pages open whole (2026-12-29): what a page showed last time is there at once
 * (src/lib/lastSeen.ts), and belongs to one account. Also: an account made
 * with Google can have a password, and a hovered message keeps to its row.
 */
const B = 'berkeley.edu', S = 'stanford.edu';
const google = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: { provider: 'google', providers: ['google'] }, user_metadata: { full_name: 'Jordan Kim' } as Record<string, unknown>, identities: [{ id: 'g', provider: 'google', identity_data: {} }] };
const someoneElse = { ...google, id: '22222222-2222-4222-8222-222222222222', email: 'other@example.com', user_metadata: { full_name: 'Riley Park' } };
const race = { today: '2027-02-05', season: 'Spring 2027', starts: '2027-01-19', ends: '2027-05-14', next_day: '2027-02-05', my_school: B,
  schools: [B, S].map(school => ({ school, need: 0, hours: 100, terms: [{ name: 'Spring', starts: '2027-01-19', ends: '2027-05-14' }] })),
  weeks: [{ week: '2027-02-01', ends: '2027-02-07', hours: { [B]: 1388, [S]: 1421 } }], mine: {} };
const said = [{ id: 1, mine: false, text: 'did you start the project?', at: new Date(Date.now() - 600_000).toISOString() }, { id: 2, mine: false, text: 'a second line', at: new Date(Date.now() - 590_000).toISOString() }];

async function setup(page: Page, user = google) {
  // `held`: the server has stopped answering, so only what the browser kept can show.
  const state = { user, held: false, sent: [] as { method: string; path: string; body: any; redirect: string | null }[], refuse: '' };
  await page.addInitScript(u => { if (!localStorage.getItem('signed-out')) localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: u })); }, user);
  await page.route('https://soma-regression.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), fn = url.pathname.split('/').pop()!, json = (b: unknown) => route.fulfill({ json: b });
    if (url.pathname.includes('/auth/v1/')) {
      if (req.method() !== 'GET') state.sent.push({ method: req.method(), path: fn, body: req.postDataJSON(), redirect: url.searchParams.get('redirect_to') });
      if (req.method() === 'PUT' && state.refuse) return route.fulfill({ status: 400, json: { code: 400, error_code: state.refuse, msg: 'secret detail' } });
      if (req.method() === 'PUT') state.user = { ...state.user, user_metadata: { ...state.user.user_metadata, ...req.postDataJSON().data } };
      return json(state.user);
    }
    if (fn === 'settings') return json({ data: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light', educationLevel: 'college' } });
    if (state.held) return;
    if (fn === 'friends_home') return json({ me: { username: 'jordan.k', name: 'Jordan', sharing: true }, invited: [], friends: [{ username: 'mina', name: 'Mina', school: B, studying: null }], asks: [], sent: [], unnamed: 0, blocked: [] });
    if (fn === 'chats_home') return json({ named: true, chats: [{ username: 'mina', name: 'Mina', unread: 0, last: { ...said[1] } }] });
    if (fn === 'chat_open') return json({ result: 'done', mark: 'x', messages: said, person: { username: 'mina', name: 'Mina', school: B }, can: true, more: false });
    if (fn === 'rooms_home') return json({ school: B, named: true, room: null, invites: [], rooms: [{ id: 'r1', name: 'CS 61A midterm', count: 3, friends: ['Mina'], characters: [] }] });
    if (fn === 'school_race') return json(race);
    if (fn === 'school_waitlist') return json([{ school: B, email: 'jordan@berkeley.edu' }]);
    return json(req.headers().accept?.includes('vnd.pgrst.object') ? null : []);
  });
  await page.route('**/api/stripe', r => { if (state.held) return; const b = r.request().postDataJSON(); return r.fulfill({ json: b.action === 'referral-status' ? { code: 'abcd2345', counted: 2, needed: 5, waitUntil: null, windowDays: 60, totalFriends: 2, rewards: [] } : b.action === 'team-counts' ? { schools: [] } : b.action === 'get-ai-budget' ? { used: 3, available: 10, percent: 30, resetsAt: new Date(Date.now() + 9e8).toISOString(), trial: false, topups: 0 } : { status: 'active', currentPeriodEnd: '2027-02-20T00:00:00Z' } }); });
  return state;
}
const kept = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('soma_last:')).sort());

const PAGES: [string, string, (p: Page) => ReturnType<Page['getByText']>][] = [
  ['friends', '/friends', p => p.getByRole('main').getByText('Mina', { exact: true })],
  ['chats', '/messages', p => p.getByRole('main').getByText('Mina', { exact: true })],
  ['rooms', '/rooms', p => p.getByText('CS 61A midterm')],
  ['race', '/leaderboard', p => p.getByText('1,388h')],
  ['referrals', '/settings?section=invite', p => p.getByText('2 of 5 friends')],
];
for (const [name, url, shown] of PAGES) test(`${name}: on the second visit the page is there before the server has answered`, async ({ page }) => {
  const state = await setup(page);
  await page.goto(url);
  await expect(shown(page)).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => kept(page)).toContain(`soma_last:${name}`);
  state.held = true;
  await page.goto(url);
  await expect(shown(page)).toBeVisible();
  // The team's name is in the sidebar straight away too.
  await expect(page.getByRole('button', { name: 'Berkeley team' })).toBeVisible();
});

test('what was written in messages is never kept in the browser', async ({ page }) => {
  await setup(page);
  await page.goto('/messages?with=mina');
  await expect(page.getByRole('log').getByText('a second line')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => kept(page)).toContain('soma_last:chats');
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('second line');
});

test('another account on this browser sees nothing of it, and signing out clears it', async ({ page, context }) => {
  await setup(page);
  await page.goto('/friends');
  await expect(page.getByRole('main').getByText('Mina', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => kept(page)).toContain('soma_last:friends');

  const other = await context.newPage(), theirs = await setup(other, someoneElse);
  theirs.held = true;
  await page.close();
  await other.goto('/friends');
  await expect(other.getByRole('heading', { name: 'Friends', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(other.getByText('Mina', { exact: true })).toHaveCount(0);
  await expect(other.getByRole('button', { name: 'Berkeley team' })).toHaveCount(0);
  expect(await kept(other)).toEqual([]);

  theirs.held = false;
  await other.goto('/friends');
  await expect.poll(() => kept(other)).toContain('soma_last:friends');
  await other.evaluate(() => { localStorage.setItem('signed-out', '1'); localStorage.removeItem('sb-soma-regression-auth-token'); });
  await other.goto('/login');
  await expect.poll(() => kept(other)).toEqual([]);
});

test('the sidebar has its whole list before Friends, Messages and the team have answered', async ({ page }) => {
  const state = await setup(page);
  state.held = true;
  await page.goto('/tasks');
  for (const name of ['Friends', 'Messages', 'School team']) await expect(page.getByRole('button', { name, exact: true })).toBeVisible({ timeout: 15_000 });
  const before = await page.getByRole('navigation').first().getByRole('button').count();
  state.held = false;
  await page.goto('/tasks');
  await expect(page.getByRole('button', { name: 'Berkeley team' })).toBeVisible();
  expect(await page.getByRole('navigation').first().getByRole('button').count()).toBe(before);
});

test('an account made with Google can add a password, and both ways in are named', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/settings');
  await expect(page.getByText('Add a password', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('With a password you can also log in with student@example.com')).toBeVisible();
  await page.getByLabel('New password').fill('correct-horse-9');
  await page.getByLabel('Confirm password').fill('correct-horse-9');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'You can log in with Google, or with student@example.com and this password.' })).toBeVisible();
  expect(state.sent.find(c => c.method === 'PUT')!.body).toMatchObject({ password: 'correct-horse-9', data: { password_set: true } });
  await expect(page.getByText('Change password', { exact: true })).toBeVisible();
});

test('when Supabase wants to be sure it’s them, the link is sent instead of an error', async ({ page }) => {
  const state = await setup(page);
  state.refuse = 'reauthentication_needed';
  await page.goto('/settings');
  await page.getByLabel('New password').fill('correct-horse-9');
  await page.getByLabel('Confirm password').fill('correct-horse-9');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'open the link we sent to student@example.com' })).toBeVisible();
  expect(state.sent.some(c => c.path === 'recover')).toBe(true);
  await expect(page.getByText('secret detail')).toHaveCount(0);
});

test('the emailed link opens on the box for the new password, for a Google account too', async ({ page }) => {
  await setup(page);
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url'), exp = Math.floor(Date.now() / 1000) + 3600;
  await page.goto(`/settings#access_token=${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: google.id, exp, aud: 'authenticated', role: 'authenticated' })}.c2ln&expires_in=3600&expires_at=${exp}&refresh_token=r&token_type=bearer&type=recovery`);
  await expect(page.getByText('Set your new password', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel('New password')).toBeFocused();
});

test('a login that doesn’t match says what to do when the account was made with Google', async ({ page }) => {
  await page.route('https://soma-regression.supabase.co/**', r => r.fulfill({ status: 400, json: { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' } }));
  await page.goto('/login');
  await page.getByPlaceholder('Email').fill('student@example.com');
  await page.getByPlaceholder('Password').fill('correct-horse-9');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).toContainText('If you signed up with Google, use the button above, or set a password with the link here.');
  await page.getByRole('button', { name: 'Forgot password, or never set one?' }).click();
  await expect(page.getByText('It works for accounts made with Google too.')).toBeVisible();
});

for (const width of [1440, 390]) test(`a hovered message keeps its button inside the row, and the row inside the list (${width})`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 });
  await setup(page);
  await page.goto('/messages?with=mina');
  const text = page.getByRole('log').getByText('a second line');
  await text.hover({ timeout: 15_000 });
  const at = await text.evaluate(el => {
    const row = el.closest('[class*="one"]')!, box = (e: Element) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
    return { row: box(row), dots: box(row.querySelector('[class*="dots"]')!), list: box(el.closest('[role="log"]')!), radius: parseFloat(getComputedStyle(row).borderTopRightRadius) };
  });
  expect(at.dots.r).toBeLessThanOrEqual(at.row.r); expect(at.dots.l).toBeGreaterThanOrEqual(at.row.l);
  expect(at.dots.t).toBeGreaterThanOrEqual(at.row.t - 1); expect(at.dots.b).toBeLessThanOrEqual(at.row.b + 1);
  expect(at.row.r).toBeLessThan(at.list.r - 3); expect(at.row.l).toBeGreaterThan(at.list.l + 3);
  expect(at.radius).toBeGreaterThan(0);
  // On a phone the help button would sit on Send.
  if (width === 390) await expect(page.getByRole('button', { name: /Report a problem|Message the developer|Feedback/ })).toHaveCount(0);
});
