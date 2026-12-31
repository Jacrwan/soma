import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { cleanEmail, codeEmail, joinTeam, newCode, schoolOf, sendTeamCode, teamCounts } from '../api/_schoolTeam';
import { deleteUserData } from '../api/_deleteUserData';
import { sideOf } from '../src/lib/schoolTeam';
import stripeModule from '../api/stripe';

const handler = ((stripeModule as any).default ?? stripeModule) as (req: any, res: any) => Promise<unknown>;

// The school-team waitlist, 2026-12-28: a school email, checked with a code
// sent to it. All addresses here are made up.

const SECRET = 'test-secret';
/** Stands in for the two database functions, minus their clocks. */
function fakeAdmin(answer?: Record<string, unknown>) {
  const calls: { fn: string; args: Record<string, any> }[] = [];
  const codes = new Map<string, string>(), rows = new Map<string, Record<string, any>>();
  return {
    calls, codes, rows,
    rpc: async (fn: string, args: Record<string, any> = {}) => {
      calls.push({ fn, args });
      if (answer && fn in answer) return answer[fn] as { data: unknown; error: unknown };
      if (fn === 'school_waitlist_start') { codes.set(args.p_email, args.p_code_hash); return { data: 'send', error: null }; }
      if (fn === 'school_waitlist_finish') {
        if (codes.get(args.p_email) !== args.p_code_hash) return { data: 'wrong', error: null };
        rows.set(args.p_email, args); return { data: 'joined', error: null };
      }
      return { data: [], error: null };
    },
  };
}
const mailer = (status = 200) => {
  const sent: { url: string; init: RequestInit; body: any }[] = [];
  const send = (async (url: string, init: RequestInit) => { sent.push({ url, init, body: JSON.parse(String(init.body)) }); return new Response('{}', { status }); }) as unknown as typeof fetch;
  return { sent, send };
};

test('one address per inbox, and its school from the domain', () => {
  expect(cleanEmail('  Oski+Soma@Berkeley.EDU ')).toBe('oski@berkeley.edu');
  for (const bad of ['', 'oski', 'oski@', '@berkeley.edu', 'a b@berkeley.edu', 'a@berkeley', 'a@b@berkeley.edu', 'a@berkeley.edu\nBcc: x@y.edu', '<a@berkeley.edu>', null, {}]) expect(cleanEmail(bad)).toBeNull();
  expect(schoolOf('a@berkeley.edu')).toBe('berkeley.edu');
  expect(schoolOf('a@cs.berkeley.edu')).toBe('berkeley.edu');
  expect(schoolOf('a@alumni.stanford.edu')).toBe('stanford.edu');
  expect(schoolOf('a@student.ox.ac.uk')).toBe('ox.ac.uk');
  expect(schoolOf('a@unimelb.edu.au')).toBe('unimelb.edu.au');
  expect(schoolOf('a@mail.utoronto.ca')).toBe('mail.utoronto.ca');
  // Not a look-alike.
  expect(schoolOf('a@notberkeley.edu')).toBe('notberkeley.edu');
  for (const mine of ['a@gmail.com', 'a@yahoo.co.uk', 'a@icloud.com', 'a@outlook.com', 'a@proton.me', 'a@qq.com']) expect(schoolOf(mine)).toBeNull();
  expect(sideOf('a@berkeley.edu')).toBe('berkeley.edu');
  expect(sideOf('a@cs.stanford.edu')).toBe('stanford.edu');
  expect(sideOf('a@notberkeley.edu')).toBe('other');
  expect(sideOf('a@berk')).toBeNull();
});

test('a code goes to the school inbox, and only that code joins', async () => {
  const admin = fakeAdmin(), { sent, send } = mailer();
  const out = await sendTeamCode(admin, { email: 'Oski+x@berkeley.edu' }, SECRET, send, 'key', '042917');
  expect(out).toEqual({ status: 200, body: { sent: true, email: 'oski@berkeley.edu' } });
  expect(sent[0].url).toBe('https://api.resend.com/emails');
  expect(sent[0].body.to).toEqual(['oski@berkeley.edu']);
  expect(sent[0].body.text).toContain('042917');
  // The database gets a hash, never the code.
  expect(JSON.stringify(admin.calls)).not.toContain('042917');
  // Nor does the reply.
  expect(JSON.stringify(out)).not.toContain('042917');

  expect((await joinTeam(admin, null, { email: 'oski@berkeley.edu', code: '042918' }, SECRET)).status).toBe(400);
  expect(admin.rows.size).toBe(0);
  const joined = await joinTeam(admin, 'user-1', { email: 'oski@berkeley.edu', code: ' 042 917 ', ref: 'ABCD2345' }, SECRET);
  expect(joined).toEqual({ status: 200, body: { joined: true, school: 'berkeley.edu' } });
  expect(admin.rows.get('oski@berkeley.edu')).toMatchObject({ p_school: 'berkeley.edu', p_user_id: 'user-1', p_utm_source: null, p_referral_code: 'abcd2345' });
  // A code belongs to its address.
  await sendTeamCode(admin, { email: 'tree@stanford.edu' }, SECRET, send, 'key', '111111');
  expect((await joinTeam(admin, null, { email: 'oski@berkeley.edu', code: '111111' }, SECRET)).status).toBe(400);
  // A junk code is dropped, not saved.
  await joinTeam(admin, null, { email: 'tree@stanford.edu', code: '111111', ref: 'x'.repeat(200) }, SECRET);
  expect(admin.rows.get('tree@stanford.edu')).toMatchObject({ p_referral_code: null, p_user_id: null });
  for (let i = 0; i < 50; i++) expect(newCode()).toMatch(/^\d{6}$/);
  expect(JSON.stringify(codeEmail('a@b.edu', '123456'))).not.toContain('—');
});

test('no code goes out to a personal address, past a limit, or before setup', async () => {
  const { sent, send } = mailer();
  const start = (data: unknown, error: unknown = null) => fakeAdmin({ school_waitlist_start: { data, error } });
  expect((await sendTeamCode(fakeAdmin(), { email: 'a@gmail.com' }, SECRET, send, 'key')).status).toBe(400);
  expect((await sendTeamCode(fakeAdmin(), { email: 'nope' }, SECRET, send, 'key')).status).toBe(400);
  expect((await sendTeamCode(start('limit'), { email: 'a@berkeley.edu' }, SECRET, send, 'key')).status).toBe(429);
  expect((await sendTeamCode(start('busy'), { email: 'a@berkeley.edu' }, SECRET, send, 'key')).status).toBe(429);
  // A double tap: the first code still works, and nothing more is sent.
  expect((await sendTeamCode(start('wait'), { email: 'a@berkeley.edu' }, SECRET, send, 'key')).status).toBe(200);
  expect((await sendTeamCode(fakeAdmin(), { email: 'a@berkeley.edu' }, SECRET, send, '')).body).toEqual({ error: 'not_set_up' });
  expect((await sendTeamCode(start(null, { code: 'PGRST202' }), { email: 'a@berkeley.edu' }, SECRET, send, 'key')).body).toEqual({ error: 'not_set_up' });
  expect(sent).toHaveLength(0);
  // A refused email or a database error is said plainly, without its details.
  expect((await sendTeamCode(fakeAdmin(), { email: 'a@berkeley.edu' }, SECRET, mailer(403).send, 'key')).status).toBe(502);
  const broken = await sendTeamCode(start(null, { code: 'XX000', message: 'secret detail' }), { email: 'a@berkeley.edu' }, SECRET, send, 'key');
  expect(broken.status).toBe(503); expect(JSON.stringify(broken)).not.toContain('secret detail');
});

test('numbers show from 10 people, and only for domains a school can hold', async () => {
  const data = [{ school: 'berkeley.edu', people: 12 }, { school: 'stanford.edu', people: 9 }, { school: 'ox.ac.uk', people: 10 }, { school: 'buy-my-thing.com', people: 400 }];
  expect((await teamCounts(fakeAdmin({ school_waitlist_counts: { data, error: null } }))).body).toEqual({ schools: [{ school: 'berkeley.edu', people: 12 }, { school: 'ox.ac.uk', people: 10 }] });
});

test('other actions in the same function still need an account', async () => {
  const out = { status: 0 };
  const res: any = { setHeader() {}, status(s: number) { out.status = s; return this; }, json() {}, end() {} };
  await handler({ method: 'POST', headers: {}, body: { action: 'get-subscription' } }, res);
  expect(out.status).toBe(401);
  await handler({ method: 'POST', headers: {}, body: { action: 'team-everything' } }, res);
  expect(out.status).toBe(400);
});

test('deleting an account takes its waitlist row, also one joined before the account existed', async () => {
  const gone: string[] = [];
  const admin = {
    from: (t: string) => ({ delete: () => ({ eq: async (c: string, v: string) => { gone.push(`${t}.${c}=${v}`); return { error: null }; } }) }),
    storage: { from: () => ({ list: async () => ({ data: [], error: null }), remove: async () => ({ error: null }) }) },
  };
  await deleteUserData(admin, 'user-1', 'Oski@Berkeley.edu');
  expect(gone).toEqual(expect.arrayContaining(['school_waitlist.user_id=user-1', 'school_waitlist.email=oski@berkeley.edu', 'school_waitlist_codes.email=oski@berkeley.edu']));
});

test('the page claims no rating Soma doesn’t have', () => {
  const html = readFileSync('index.html', 'utf8');
  expect(html).not.toContain('aggregateRating');
  const data = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1]);
  expect(data.offers.price).toBe('0');
});

type Reply = { status?: number; json: Record<string, unknown> };
async function server(page: Page, reply: (body: Record<string, any>) => Reply) {
  const asked: Record<string, any>[] = [];
  await page.route('**/api/stripe', async route => {
    const body = route.request().postDataJSON() ?? {};
    asked.push(body);
    const r = reply(body); await route.fulfill({ status: r.status ?? 200, json: r.json });
  });
  await page.route('https://soma-regression.supabase.co/**', route => route.fulfill({ json: [] }));
  return asked;
}
const open = (counts: unknown[] = []) => (body: Record<string, any>): Reply =>
  body.action === 'team-counts' ? { json: { schools: counts } }
  : body.action === 'team-code' ? (body.email.endsWith('gmail.com') ? { status: 400, json: { error: 'That’s a personal address. Use the email your school gave you.' } } : { json: { sent: true, email: body.email } })
  : body.code === '123456' ? { json: { joined: true, school: body.email.split('@')[1] } } : { status: 400, json: { error: 'That code doesn’t match. Check the newest email from us.' } };

test('from the landing page to joined, by keyboard, without an account', async ({ page }) => {
  const asked = await server(page, open([{ school: 'berkeley.edu', people: 14 }]));
  await page.goto('/?ref=abcd2345');
  await expect(page.locator('.ln-team')).toContainText('14 joined');
  await expect(page.locator('.ln-team .is-stanford')).toHaveText('Stanford');
  await page.getByRole('link', { name: 'Join your school’s team' }).click();
  await expect(page).toHaveURL(/\/team$/);

  const email = page.getByLabel('School email');
  await email.fill('oski@gmail.com'); await email.press('Enter');
  await expect(page.getByRole('alert')).toContainText('personal address');
  await expect(email).toBeFocused();
  await email.fill('oski@berkeley.edu');
  await expect(page.locator('[data-side="berkeley.edu"]')).toBeVisible();
  await email.press('Enter');

  const code = page.getByLabel('Code', { exact: true });
  await expect(code).toBeFocused();
  await expect(page.getByText('oski@berkeley.edu')).toBeVisible();
  await expect(page.getByRole('button', { name: /Send a new code in \d+s/ })).toBeDisabled();
  await page.keyboard.type('999999');
  await expect(page.getByRole('alert')).toContainText('doesn’t match');
  await code.fill('123 456');
  await expect(page.getByRole('heading', { name: 'You’re on the Berkeley team.' })).toBeFocused();
  await expect(page.getByText('You’re one of 14.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Make a free account' })).toHaveAttribute('href', '/signup');
  expect(asked.filter(a => a.action === 'team-join').at(-1)).toMatchObject({ email: 'oski@berkeley.edu', code: '123456', ref: 'abcd2345' });
});

test('before setup the page says so, and the landing page shows no numbers', async ({ page }) => {
  await server(page, () => ({ status: 503, json: { error: 'not_set_up' } }));
  await page.goto('/team');
  await page.getByLabel('School email').fill('tree@stanford.edu');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByRole('alert')).toContainText('isn’t open just yet');
  await page.goto('/');
  await expect(page.locator('.ln-team')).toBeVisible();
  await expect(page.locator('.ln-team')).not.toContainText('joined');
});

test('nothing runs off a phone, at any step', async ({ page }) => {
  await server(page, open([{ school: 'berkeley.edu', people: 1204 }, { school: 'stanford.edu', people: 988 }]));
  await page.setViewportSize({ width: 390, height: 780 });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollLeft === 0);
  await page.goto('/team');
  await page.getByLabel('School email').fill('a.very.long.name.for.a.student@berkeley.edu');
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByLabel('Code', { exact: true })).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByLabel('Code', { exact: true }).fill('123456');
  await expect(page.getByRole('heading', { name: /Berkeley team/ })).toBeVisible();
  expect(await fits()).toBe(true);
});

const account = { id: '77777777-7777-4777-8777-777777777777', email: 'oski@berkeley.edu', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
/** Signed in, with the waitlist table in one of three states. */
async function signedIn(page: Page, table: 'missing' | 'not joined' | 'joined') {
  await page.addInitScript(user => localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user })), account);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const url = new URL(route.request().url()), name = url.pathname.split('/').pop();
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (name === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, theme: 'light' } } });
    if (name === 'school_waitlist') return table === 'missing' ? route.fulfill({ status: 404, json: { code: 'PGRST205', message: 'Could not find the table' } }) : route.fulfill({ json: table === 'joined' ? [{ school: 'berkeley.edu', email: 'oski@berkeley.edu' }] : [] });
    return route.fulfill({ json: route.request().headers().accept?.includes('vnd.pgrst.object') ? null : [] });
  });
}

test('the app offers it until this account has joined, and joining there sends the account', async ({ page }) => {
  await signedIn(page, 'not joined');
  let auth = '';
  await page.route('**/api/stripe', async route => {
    const body = route.request().postDataJSON();
    if (body.action === 'team-join') auth = route.request().headers().authorization ?? '';
    const r = open()(body); await route.fulfill({ status: r.status ?? 200, json: r.json });
  });
  await page.goto('/insights');
  await page.getByRole('button', { name: 'Join your school’s team' }).click();
  await expect(page).toHaveURL(/\/team$/);
  await page.getByLabel('School email').fill('oski@berkeley.edu');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code', { exact: true }).fill('123456');
  await expect(page.getByRole('main').getByRole('link', { name: 'Back to Soma' })).toBeVisible();
  expect(auth).toBe('Bearer test-token');
});

test('the app’s button is hidden when the waitlist isn’t set up', async ({ page }) => {
  await signedIn(page, 'missing');
  const asked = page.waitForResponse(/school_waitlist/);
  await page.goto('/insights');
  await asked;
  await expect(page.getByRole('button', { name: 'Insights' })).toBeVisible();
  await page.waitForTimeout(200);
  await expect(page.getByRole('button', { name: 'Join your school’s team' })).toHaveCount(0);
});

// Reported by the owner, 2026-12-28: after joining, the tab still said "Join" and opened an empty form.
test('once joined, the app names the team, and the page says so instead of asking again', async ({ page }) => {
  await signedIn(page, 'joined');
  await page.route('**/api/stripe', route => route.fulfill({ json: { schools: [], status: 'free' } }));
  await page.goto('/insights');
  await expect(page.getByRole('button', { name: 'Berkeley team' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Join your school’s team' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Berkeley team' }).click();
  await expect(page.getByRole('heading', { name: 'You’re on the Berkeley team.' })).toBeVisible();
  await expect(page.getByText('We’ll email oski@berkeley.edu when it opens.')).toBeVisible();
  await expect(page.getByLabel('School email')).toHaveCount(0);
  await page.getByRole('button', { name: 'Join with another email' }).click();
  await expect(page.getByLabel('School email')).toHaveValue('');
});

test('someone without an account is remembered on this browser, by school only', async ({ page }) => {
  await server(page, open());
  await page.goto('/team');
  await page.getByLabel('School email').fill('tree@stanford.edu');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code', { exact: true }).fill('123456');
  await expect(page.getByRole('heading', { name: /Stanford team/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'You’re on the Stanford team.' })).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('tree@');
});

const paper = (page: Page) => page.locator('[class*="burst"]');
test('joining is celebrated once: not on coming back, and without paper when less motion is asked for', async ({ page }) => {
  await server(page, open([{ school: 'berkeley.edu', people: 14 }]));
  const join = async () => {
    await page.getByLabel('School email').fill('oski@berkeley.edu'); await page.getByLabel('School email').press('Enter');
    await page.getByLabel('Code', { exact: true }).fill('123456');
    await expect(page.getByRole('heading', { name: 'You’re on the Berkeley team.' })).toBeFocused();
  };
  const flying = () => paper(page).evaluate(b => b.getAnimations({ subtree: true }).length);
  await page.goto('/team');
  await join();
  expect(await flying()).toBeGreaterThan(10);
  await expect.poll(flying, { timeout: 4000 }).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'You’re on the Berkeley team.' })).toBeVisible();
  await expect(paper(page)).toHaveCount(0);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'Join with another email' }).click();
  await join();
  expect(await flying()).toBe(0);
});
