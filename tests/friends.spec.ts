import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { USER_TABLES } from '../api/_deleteUserData';
import { contactOf, studyLine, studyTime, type Home } from '../src/lib/friends';

/**
 * Friends (2026-12-29): usernames, requests, invite links, contacts and the
 * Friends online widget. Who may see what is decided in the database; those
 * rules were run against a throwaway Postgres (see docs/CHANGES.md).
 */
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', email_confirmed_at: '2025-01-01T00:00:00Z', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: { full_name: 'Jordan Kim' } };
const empty: Home = { me: null, invited: [], friends: [], asks: [], sent: [], unnamed: 0, blocked: [] };
const me = { username: 'jordan.k', name: 'Jordan', sharing: true };
const ana = { username: 'ana_r', name: 'Ana', school: 'berkeley.edu', studying: { subject: 'Organic Chem', seconds: 5760 } };
const jo = { username: 'jo.p', name: 'Jo', school: null, studying: null };
const kai = { username: 'kai.codes', name: 'Kai', school: 'stanford.edu' };
const full: Home = { ...empty, me, friends: [ana, { username: 'theo', name: 'Theo', school: 'stanford.edu', studying: { subject: 'CS 106B', seconds: 2460 } }, jo], asks: [kai], unnamed: 1 };

type Call = { fn: string; args: Record<string, unknown> };
type Answer = { result: string; [k: string]: unknown };
async function setup(page: Page, opts: { home?: Home; answer?: (c: Call, home: Home) => Answer | { status: number }; closed?: boolean; user?: typeof account; layout?: unknown; claim?: string } = {}) {
  const user = opts.user ?? account;
  const state = { home: opts.home ?? empty, calls: [] as Call[], reads: 0, claims: [] as unknown[], down: false };
  await page.addInitScript(u => localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: u })), user);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), name = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: user });
    if (name === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light', ...(opts.layout ? { dashboardLayout: opts.layout, dashboardBrief: true } : {}) } } });
    if (/\/rpc\/friend/.test(url.pathname)) {
      if (opts.closed) return route.fulfill({ status: 404, json: { code: 'PGRST202', message: 'Could not find the function' } });
      if (state.down) return route.fulfill({ status: 500, json: { message: 'secret detail' } });
      if (name === 'friends_home') { state.reads++; expect(req.method()).toBe('GET'); return route.fulfill({ json: state.home }); }
      const call = { fn: name, args: req.postDataJSON() };
      state.calls.push(call);
      const out = opts.answer?.(call, state.home) ?? { result: 'done' };
      if ('status' in out) return route.fulfill({ status: out.status as number, json: { message: 'secret detail' } });
      if ('home' in out) state.home = out.home as Home;
      return route.fulfill({ json: out });
    }
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? null : [] });
  });
  await page.route('**/api/stripe', route => {
    const body = route.request().postDataJSON();
    if (body.action === 'referral-status') return route.fulfill({ json: { code: 'abcd2345', counted: 2, needed: 5, waitUntil: null, windowDays: 60, totalFriends: 2, rewards: [] } });
    if (body.action === 'referral-claim') { state.claims.push(body.code); return route.fulfill({ json: { result: opts.claim ?? 'counted' } }); }
    return route.fulfill({ json: { status: 'active' } });
  });
  await page.route('**/api/google-calendar-events', route => route.fulfill({ json: { events: [], incomplete: false } }));
  return state;
}

test('what a friend is doing, in words, still counting since it was read', () => {
  expect([20, 60, 2460, 3600, 5760].map(studyTime)).toEqual(['just started', '1m', '41m', '1h', '1h 36m']);
  expect(studyLine(ana, Date.now())).toBe('Organic Chem, 1h 36m');
  expect(studyLine(ana, Date.now() - 5 * 60_000)).toBe('Organic Chem, 1h 41m');
  expect(studyLine({ ...ana, studying: { subject: '', seconds: 60 } }, Date.now())).toBe('Studying, 1m');
  expect(studyLine(jo, Date.now())).toBe('Not studying');
});

test('a contact becomes a text or an email with the link, and nothing in it can break out', () => {
  const link = 'https://somastudy.app/?ref=abcd2345', text = encodeURIComponent(`Study with me on Soma: ${link}`);
  expect(contactOf({ name: ['Ella M.'], tel: ['+1 (510) 555-0101'], email: ['e@example.com'] }, link)).toEqual({ name: 'Ella M.', how: 'Text', href: `sms:+15105550101?body=${text}` });
  expect(contactOf({ name: ['Priya'], email: ['p+x@example.com?bcc=a@b.co'] }, link)!.href).toBe(`mailto:p%2Bx%40example.com%3Fbcc%3Da%40b.co?subject=Study%20with%20me%20on%20Soma&body=${text}`);
  expect(contactOf({ name: ['No way'], tel: [], email: [] }, link)).toBeNull();
});

test('the migration keeps the tables out of reach, and deleting an account deletes its friends', () => {
  const sql = readFileSync('friends_migration.sql', 'utf8');
  expect(sql).toMatch(/REVOKE ALL ON friend_profiles, friendships, friend_blocks, friend_tries FROM anon, authenticated;/);
  const made = [...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(m => m[1]).sort();
  const shut = [...sql.matchAll(/REVOKE ALL ON FUNCTION public\.(\w+)\([^)]*\) FROM PUBLIC, anon, authenticated;/g)].map(m => m[1]).sort();
  expect(shut).toEqual(made);
  expect([...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)/g)].map(m => m[1]).sort()).toEqual(['friend_act', 'friend_find', 'friend_save', 'friends_home']);
  expect(sql).not.toMatch(/GRANT [^;]*anon/);
  // A task's name is never read, only the subject's.
  expect(sql).not.toMatch(/task_text|todo_id|u\.email/);
  for (const t of ['friend_profiles', 'friend_blocks', 'friend_tries']) expect(USER_TABLES as readonly string[]).toContain(t);
  expect(sql.match(/REFERENCES auth\.users\(id\) ON DELETE CASCADE/g)).toHaveLength(6);
});

test('until the database is set up there is no Friends in the sidebar', async ({ page }) => {
  await setup(page, { closed: true });
  await page.goto('/friends');
  await expect(page.getByText('Friends isn’t open yet. Come back soon.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Friends', exact: true })).toHaveCount(0);
});

test('first a username: taken ones say so, and nothing is shared before', async ({ page }) => {
  let taken = true;
  const state = await setup(page, { answer: c => taken ? { result: 'not_available' } : { result: 'saved', home: { ...empty, me: { ...me, username: c.args.p_username } } } });
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Friends', exact: true }).click();
  await expect(page).toHaveTitle('Friends | Soma');
  await expect(page.getByRole('heading', { name: 'Pick a username' })).toBeVisible();
  await expect(page.getByText('Never your tasks, grades or calendar.')).toBeVisible();
  // The first name from the account, never the email.
  await expect(page.getByLabel('Name your friends see')).toHaveValue('Jordan');
  await page.getByLabel('Username').fill('@Jordan.K');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('alert')).toHaveText('That username isn’t available. Try another.');
  taken = false;
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Friends can add you as @jordan.k.')).toBeVisible();
  expect(state.calls.at(-1)).toEqual({ fn: 'friend_save', args: { p_username: 'jordan.k', p_name: 'Jordan', p_sharing: true } });
});

test('friends, who is studying, and a request to accept', async ({ page }) => {
  const state = await setup(page, { home: full, answer: (c, home) => ({ result: 'done', home: { ...home, asks: [], friends: [...home.friends, { ...kai, studying: null }] } }) });
  await page.goto('/friends');
  const row = (name: string) => page.getByRole('listitem').filter({ hasText: name });
  await expect(row('Ana')).toContainText('Organic Chem, 1h 36m');
  await expect(row('Ana')).toContainText('Berkeley');
  // Whoever is studying comes first, like who's playing in a game.
  await expect(page.getByRole('region', { name: 'Studying now' }).getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'Your friends' }).getByRole('listitem')).toHaveCount(1);
  await expect(row('Jo')).toContainText('Not studying');
  await expect(page.getByText('1 friend joined with your link and hasn’t picked a username yet.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Friends/ }).getByLabel('1 waiting for you')).toBeVisible();
  await page.getByRole('button', { name: 'Accept Kai' }).click();
  await expect(page.getByRole('heading', { name: 'Wants to be friends' })).toHaveCount(0);
  await expect(row('Kai')).toContainText('Not studying');
  await expect(page.getByLabel('1 waiting for you')).toHaveCount(0);
  expect(state.calls).toEqual([{ fn: 'friend_act', args: { p_action: 'accept', p_who: 'kai.codes' } }]);
});

test('adding by username: one step, only a whole one is looked up, and nothing on the page moves', async ({ page }) => {
  const state = await setup(page, { home: { ...empty, me, friends: [ana, jo] }, answer: (c, home) => c.args.p_who !== 'noor.reads' ? { result: 'nobody', home }
    : { result: 'done', home: { ...home, sent: c.args.p_action === 'ask' ? [{ username: 'noor.reads', name: 'Noor' }] : [] } } });
  await page.goto('/friends');
  const box = page.getByRole('textbox', { name: 'Their username' });
  // The owner's list jumped when Add opened (2026-12-30): now there's nothing to open.
  const where = async () => JSON.stringify(await Promise.all((await page.getByRole('button', { name: /^More for/ }).all()).map(b => b.boundingBox())));
  await expect(page.getByRole('button', { name: 'More for Jo' })).toBeVisible();
  const before = await where();
  await box.fill('noo');
  expect(state.calls).toEqual([]);
  await box.press('Enter');
  await expect(page.getByText('Nobody goes by “noo”.')).toBeVisible();
  expect(await where()).toBe(before);
  await box.fill('@Noor.reads');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('Request sent to Noor.')).toBeVisible();
  await expect(box).toHaveValue('');
  expect(await where()).toBe(before);
  await expect(page.getByRole('heading', { name: 'Waiting for an answer' })).toBeVisible();
  await page.getByRole('button', { name: 'Take back your request to Noor' }).click();
  await expect.poll(() => state.calls.at(-1)!.args).toEqual({ p_action: 'remove', p_who: 'noor.reads' });
  // Someone who is a friend already isn't asked again.
  const calls = state.calls.length; await box.fill('ana_r'); await box.press('Enter');
  await expect(page.getByText('You and Ana are friends already.')).toBeVisible(); expect(state.calls.length).toBe(calls);
});

test('remove and block from the three dots, asked first and without anything moving', async ({ page }) => {
  const state = await setup(page, { home: full, answer: (c, home) => c.fn === 'friend_save' ? { result: 'saved', home: { ...home, me: { ...me, sharing: c.args.p_sharing } } }
    : c.args.p_action === 'unblock' ? { result: 'done', home: { ...home, blocked: [] } }
    : { result: 'done', home: { ...home, friends: home.friends.filter(f => f.username !== c.args.p_who), blocked: c.args.p_action === 'block' ? [{ username: 'theo', name: 'Theo' }] : [] } } });
  await page.goto('/friends');
  const dots = (name: string) => page.getByRole('button', { name: `More for ${name}` }), dialog = page.getByRole('dialog'), at = await dots('Jo').boundingBox();
  await dots('Jo').click();
  await expect(page.getByRole('menuitem', { name: 'Remove friend' })).toBeFocused();
  expect(await dots('Jo').boundingBox()).toEqual(at);
  await page.keyboard.press('ArrowDown'); await expect(page.getByRole('menuitem', { name: 'Block' })).toBeFocused();
  await page.keyboard.press('Escape'); await expect(page.getByRole('menu')).toHaveCount(0); await expect(dots('Jo')).toBeFocused();
  await dots('Jo').click(); await page.getByRole('menuitem', { name: 'Remove friend' }).click();
  await expect(dialog).toContainText('Remove Jo?');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0); expect(state.calls).toEqual([]);
  await dots('Jo').click(); await page.getByRole('menuitem', { name: 'Remove friend' }).click();
  await dialog.getByRole('button', { name: 'Remove friend' }).click();
  await expect(page.getByText('Not studying')).toHaveCount(0);
  await dots('Theo').click(); await page.getByRole('menuitem', { name: 'Block' }).click();
  await dialog.getByRole('button', { name: 'Block' }).click();
  await expect(page.getByText('Theo', { exact: true })).toHaveCount(0);
  expect(state.calls.map(c => c.args.p_action)).toEqual(['remove', 'block']);
});

test('Settings, Social: sharing, the name friends see, and who is blocked', async ({ page }) => {
  const state = await setup(page, { home: { ...full, blocked: [{ username: 'theo', name: 'Theo' }] }, answer: (c, home) => c.fn === 'friend_save' ? { result: 'saved', home: { ...home, me: { username: c.args.p_username as string, name: c.args.p_name as string, sharing: c.args.p_sharing as boolean } } } : { result: 'done', home: { ...home, blocked: [] } } });
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Social', exact: true }).click();
  await expect(page.getByText('@jordan.k')).toBeVisible();
  // Before the database change, and without Premium: no way to change the username.
  await expect(page.getByRole('button', { name: 'Change username' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Unblock Theo' }).click();
  await expect(page.getByText('Nobody. You can block someone')).toBeVisible();
  await page.getByRole('button', { name: 'Change name your friends see' }).click();
  await page.getByLabel('Name your friends see').fill('Jordy'); await page.keyboard.press('Enter');
  await expect(page.getByText('Jordy', { exact: true })).toBeVisible();
  const share = page.getByLabel('Show friends when I’m studying');
  await expect(share).toBeChecked();
  await share.click();
  await expect(page.getByText('Friends and people in study rooms don’t see your subject or time.')).toBeVisible();
  await expect(share).not.toBeChecked();
  expect(state.calls.map(c => c.args.p_action ?? [c.args.p_username, c.args.p_name, c.args.p_sharing])).toEqual(['unblock', ['jordan.k', 'Jordy', true], ['jordan.k', 'Jordy', false]]);
  await page.goto('/friends'); await expect(page.getByLabel('Show friends when I’m studying')).toHaveCount(0);
});

test('a username stays: only Premium changes it, every 3 months', async ({ page }) => {
  const at = (days: number) => new Date(Date.now() + days * 864e5).toISOString(), change = page.getByRole('button', { name: 'Change username' });
  const state = await setup(page, { home: { ...empty, me: { ...me, rename: 'plan' } }, answer: (c, home) => c.args.p_username === 'taken' ? { result: 'not_available' } : { result: 'saved', home: { ...home, me: { ...me, username: c.args.p_username as string, rename: at(90) } } } });
  const open = async () => { await page.goto('/settings?section=social'); await expect(page.getByText('@jordan.k')).toBeVisible(); };
  await open(); await expect(page.getByText('With Soma Premium you can change it every 3 months.')).toBeVisible(); await expect(change).toHaveCount(0);
  state.home = { ...empty, me: { ...me, rename: at(20) } };
  await open(); await expect(page.getByText('You can change it again on')).toBeVisible(); await expect(change).toHaveCount(0);
  state.home = { ...empty, me: { ...me, rename: at(-1) } };
  await open(); await change.click();
  await page.getByLabel('Username').fill('taken'); await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert')).toHaveText('That username isn’t available. Try another.');
  await page.getByLabel('Username').fill('@Jordan2'); await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('@jordan2')).toBeVisible(); await expect(change).toHaveCount(0);
  // The database is what holds it: a change needs friend_rename's yes there.
  const sql = readFileSync('username_changes_migration.sql', 'utf8'), made = [...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(m => m[1]).sort();
  expect([...sql.matchAll(/REVOKE ALL ON FUNCTION public\.(\w+)\([^)]*\) FROM PUBLIC, anon, authenticated;/g)].map(m => m[1]).sort()).toEqual(made);
  expect([...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)/g)].map(m => m[1]).sort()).toEqual(['friend_save', 'friends_home']);
  expect(sql).not.toMatch(/GRANT [^;]*anon/);
});

test('the invite link to copy, and contacts only where the browser has them', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await setup(page, { home: { ...empty, me } });
  await page.goto('/friends');
  await page.getByRole('button', { name: 'Invite link' }).click();
  await expect(page.getByRole('button', { name: 'Choose contacts' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Your invite link' })).toHaveValue('https://somastudy.app/?ref=abcd2345');
  await expect(page.getByText('3 more sign-ups within 2 months earn you a free week.')).toBeVisible();
  await page.getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://somastudy.app/?ref=abcd2345');
});

test('picked contacts get a text or email to send, and never leave the phone', async ({ page }) => {
  const state = await setup(page, { home: { ...empty, me } });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'ContactsManager', { value: class {} });
    Object.defineProperty(navigator, 'contacts', { value: { select: async () => [{ name: ['Ella M.'], tel: ['+1 510 555 0101'], email: [] }, { name: ['Priya S.'], tel: [], email: ['priya@example.com'] }] } });
  });
  const sent: string[] = [];
  page.on('request', r => sent.push(`${r.url()} ${r.postData() ?? ''}`));
  await page.goto('/friends');
  await page.getByRole('button', { name: 'Invite link' }).click();
  await page.getByRole('button', { name: 'Choose contacts' }).click();
  await expect(page.getByRole('link', { name: 'Text Ella M.' })).toHaveAttribute('href', /^sms:\+15105550101\?body=.*abcd2345$/);
  await expect(page.getByRole('link', { name: 'Email Priya S.' })).toHaveAttribute('href', /^mailto:priya%40example\.com\?/);
  await page.waitForTimeout(300);
  expect(sent.filter(s => /5550101|priya|Ella/i.test(s))).toEqual([]);
  expect(state.calls).toEqual([]);
});

test('a friend’s link opened by someone already on Soma asks first, then adds them', async ({ page }) => {
  const state = await setup(page, { home: { ...empty, me }, answer: (c, home) => c.fn === 'friend_find' ? { result: 'found', person: { username: 'maya', name: 'Maya' }, tie: null }
    : { result: 'done', home: { ...home, friends: [{ username: 'maya', name: 'Maya', school: null, studying: null }] } } });
  await page.goto('/?ref=wxyz6789');
  await expect(page).toHaveURL(/\/friends$/);
  await expect(page.getByRole('heading', { name: 'Add Maya?' })).toBeVisible();
  expect(state.calls).toEqual([{ fn: 'friend_find', args: { p_code: 'wxyz6789' } }]);
  // An old account is never counted as a sign-up.
  expect(state.claims).toEqual([]);
  await page.getByRole('button', { name: 'Add friend' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Maya' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Add Maya?' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('listitem').filter({ hasText: 'Maya' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Add Maya?' })).toHaveCount(0);
});

test('a link from someone who removed you only asks; your own link says so', async ({ page }) => {
  let own = false;
  await setup(page, { home: { ...empty, me }, answer: (c, home) => own ? { result: 'self' } : c.fn === 'friend_find' ? { result: 'found', person: { username: 'maya', name: 'Maya' }, tie: null }
    : { result: 'asked', home: { ...home, sent: [{ username: 'maya', name: 'Maya' }] } } });
  await page.goto('/?ref=wxyz6789');
  await page.getByRole('button', { name: 'Add friend' }).click();
  await expect(page.getByRole('heading', { name: 'You asked Maya' })).toBeVisible();
  await page.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByRole('heading', { name: 'You asked Maya' })).toHaveCount(0);
  own = true;
  await page.goto('/?ref=abcd2345');
  await expect(page.getByText('This is your own invite link. Send it to a friend.')).toBeVisible();
});

test('a new account made with a link is told who invited them; the sign-up counts as before', async ({ page }) => {
  const user = { ...account, id: '33333333-3333-4333-8333-333333333333', created_at: new Date().toISOString() };
  const state = await setup(page, { user, home: { ...empty, invited: ['Maya'] } });
  await page.goto('/?ref=wxyz6789');
  await expect.poll(() => state.claims).toEqual(['wxyz6789']);
  await page.goto('/dashboard');
  await page.getByRole('button', { name: /^Friends/ }).click();
  await expect(page.getByRole('heading', { name: 'Maya invited you' })).toBeVisible();
});

test('a failed load can be tried again, and a failed change keeps the list', async ({ page }) => {
  const state = await setup(page, { home: full, answer: () => ({ status: 500 }) });
  state.down = true;
  await page.goto('/friends');
  await expect(page.getByRole('alert')).toContainText('Couldn’t load your friends.');
  state.down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByRole('button', { name: 'Accept Kai' }).click();
  await expect(page.getByRole('alert')).toHaveText('Couldn’t reach Soma. Check your connection and try again.');
  await expect(page.getByRole('button', { name: 'Accept Kai' })).toBeEnabled();
  await expect(page.getByText('secret detail')).toHaveCount(0);
});

test('Friends online is added from Customize and shows only who is studying', async ({ page }) => {
  const state = await setup(page, { home: full, layout: [{ id: 'focus', size: 'small', x: 0, y: 0 }] });
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Friends online' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Customize' }).click();
  await page.getByRole('button', { name: /Add Friends online/ }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  const widget = page.getByRole('region', { name: 'Friends online' });
  await expect(widget.getByRole('listitem')).toHaveCount(2);
  await expect(widget).toContainText('CS 106B, 41m');
  await expect(widget).not.toContainText('Jo');
  state.home = { ...full, asks: [], friends: [jo] };
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(widget).toContainText('Your friend isn’t studying right now.');
  await widget.getByRole('link', { name: 'Add' }).click();
  await expect(page).toHaveURL(/\/friends\?add$/);
  await expect(page.getByRole('textbox', { name: 'Their username' })).toBeFocused();
});

test('another account signing in here never sees the last one’s friends', async ({ page }) => {
  const state = await setup(page, { home: full });
  await page.goto('/friends');
  await expect(page.getByText('Ana', { exact: true })).toBeVisible();
  state.home = empty;
  await page.evaluate(() => { for (const l of ['sb-soma-regression-auth-token']) { const s = JSON.parse(localStorage.getItem(l)!); s.user.id = '99999999-9999-4999-8999-999999999999'; s.access_token = 'other'; localStorage.setItem(l, JSON.stringify(s)); new BroadcastChannel(l).postMessage({ event: 'SIGNED_IN', session: s }); } });
  await expect(page.getByRole('heading', { name: 'Pick a username' })).toBeVisible();
  await expect(page.getByText('Ana', { exact: true })).toHaveCount(0);
});

for (const width of [390, 1440]) test(`nothing runs off the page at ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await setup(page, { home: { ...full, friends: [{ ...ana, name: 'Wilhelmina-Alexandra Featherst', studying: { subject: 'Introduction to Comparative Literature and Critical Theory', seconds: 60 } }, ...full.friends.slice(1)] } });
  await page.goto('/friends');
  await page.getByRole('button', { name: /More for Wil/ }).click();
  expect(await page.evaluate(() => { const m = document.querySelector('main')!; return Math.max(document.documentElement.scrollWidth - innerWidth, m.scrollWidth - m.clientWidth); })).toBeLessThanOrEqual(0);
});

test('the pages with other people sit together under their own heading, below the rest', async ({ page }) => {
  await setup(page, { home: full });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/dashboard');
  const together = page.getByRole('group', { name: 'Together' }), friends = together.getByRole('button', { name: /^Friends/ });
  await expect(friends).toBeVisible();
  await expect(together.getByRole('button')).toHaveText([/Leaderboard/, /Map/, /Friends/, /Study rooms/, /Your character/, /Join your school’s team/]);
  const top = async (b: typeof friends) => (await b.boundingBox())!.y;
  const heading = together.getByText('Together');
  expect(await top(heading)).toBeGreaterThan(await top(page.getByRole('button', { name: 'Insights', exact: true })));
  expect(await top(friends)).toBeGreaterThan(await top(heading));
  // Collapsed, only the words go: every icon stays at its height.
  const icon = friends.locator('svg'), before = (await icon.boundingBox())!;
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(heading).toBeHidden();
  // Its count sits on the corner instead of pushing the icon aside.
  await expect.poll(async () => { const now = (await icon.boundingBox())!; return Math.max(Math.abs(now.x - before.x), Math.abs(now.y - before.y)); }).toBeLessThan(1);
  await expect(friends).toHaveAccessibleName('Friends, 1 waiting for you');
  // The phone's bar has no room for a heading.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(heading).toBeHidden();
  await expect(friends).toBeAttached();
});
