import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { USER_TABLES } from '../api/_deleteUserData';
import { sendReport } from '../api/_support';
import { join, linked, type Message } from '../src/lib/messages';

/**
 * Messages (2026-12-29): direct messages between friends, and the chat in a
 * study room. Who may write to whom is decided in the database; those rules
 * were run against a throwaway Postgres (see docs/CHANGES.md).
 */
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: { full_name: 'Jordan Kim' } };
const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const friend = (username: string, name: string) => ({ username, name, school: 'berkeley.edu', studying: null });
const mina = { username: 'mina', name: 'Mina', school: 'berkeley.edu', character: 'cat.ink.amber.wizard.none.stripes.violet.night', away: false, studying: { subject: 'Statistics', seconds: 1700 } };
const room = { id: 'r1', name: 'CS 61A midterm', school: 'berkeley.edu', open: true, people: [mina], invited: [] };

type Call = { fn: string; args: Record<string, any> };
async function setup(page: Page, opts: { friends?: ReturnType<typeof friend>[]; closed?: boolean; named?: boolean; unread?: number; theme?: string } = {}) {
  // `said` is the conversation with Mina, `room` what's written in the room.
  const state = { said: [] as Message[], room: [] as Message[], calls: [] as Call[], reports: [] as any[], can: true, gone: false, more: false, down: false, answer: '', reportStatus: 200, unread: opts.unread ?? 0, next: 100 };
  await page.addInitScript(user => localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user })), account);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), fn = url.pathname.split('/').pop()!, args = req.method() === 'POST' ? req.postDataJSON() : Object.fromEntries(url.searchParams);
    const json = (body: unknown) => route.fulfill({ json: body });
    if (url.pathname.includes('/auth/v1/')) return json(account);
    if (fn === 'settings') return json({ data: { onboardingCompleted: true, walkthroughCompleted: true, theme: opts.theme ?? 'light' } });
    if (fn === 'friends_home') return json({ me: { username: 'jordan.k', name: 'Jordan', sharing: true }, invited: [], friends: opts.friends ?? [friend('mina', 'Mina'), friend('ana_r', 'Ana')], asks: [], sent: [], unnamed: 0, blocked: [] });
    if (fn === 'friend_act') { state.calls.push({ fn, args }); state.gone = true; return json({ result: 'done', home: { me: { username: 'jordan.k', name: 'Jordan', sharing: true }, invited: [], friends: [], asks: [], sent: [], unnamed: 0, blocked: [] } }); }
    if (fn === 'rooms_home') return json({ school: 'berkeley.edu', named: true, room, invites: [], rooms: [] });
    if (fn === 'room_beat') return json({ result: 'done', room, voice: false });
    if (/^(chats?_|room_chat|room_say)/.test(fn)) {
      if (opts.closed) return route.fulfill({ status: 404, json: { code: 'PGRST202', message: 'Could not find the function' } });
      if (state.down) return route.fulfill({ status: 500, json: { message: 'secret detail' } });
      if (fn === 'chats_home') {
        expect(req.method()).toBe('GET');
        const last = state.said.at(-1);
        return json({ named: opts.named ?? true, chats: last && !state.gone ? [{ username: 'mina', name: 'Mina', unread: state.unread, last: { mine: last.mine, text: last.text, at: last.at } }] : [] });
      }
      const inRoom = fn.startsWith('room_') || args.p_place === 'room', list = inRoom ? state.room : state.said;
      if (!/^(chat_open|room_chat)$/.test(fn) || args.p_before) state.calls.push({ fn, args });
      if (fn.endsWith('_say')) {
        if (state.answer) return json({ result: state.answer });
        list.push({ id: state.next++, mine: true, text: args.p_body, at: at(0), ...(inRoom && { username: 'jordan.k', name: 'Jordan' }) });
      }
      if (fn === 'chat_unsay') { list.splice(list.findIndex(m => m.id === args.p_id), 1); return json({ result: 'done' }); }
      if (args.p_before) return json({ result: 'done', mark: 'old', person: null, can: true, more: false, messages: [{ id: 1, mine: false, text: 'the very first', at: at(5000) }] });
      if (state.gone && !inRoom) return json({ result: 'gone' });
      if (fn === 'chat_open') state.unread = 0;
      const mark = JSON.stringify([list, state.can]);
      if (args.p_mark === mark) return json({ result: 'same' });
      return json({ result: 'done', mark, messages: list, ...(!inRoom && { person: { username: 'mina', name: 'Mina', school: 'berkeley.edu' }, can: state.can, more: state.more }) });
    }
    return json(req.headers().accept?.includes('vnd.pgrst.object') ? null : []);
  });
  await page.route('**/api/stripe', r => {
    const body = r.request().postDataJSON();
    if (!body.report) return r.fulfill({ json: { status: 'active' } });
    state.reports.push(body);
    return r.fulfill({ status: state.reportStatus, json: { ok: true } });
  });
  await page.route('**/api/room', r => r.fulfill({ json: { result: 'closed' } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  return state;
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const nav = (page: Page) => page.getByRole('group', { name: 'Together' });
const log = (page: Page) => page.getByRole('log');
const box = (page: Page) => page.getByPlaceholder('Write a message');
const them = (id: number, text: string, minutes = 5): Message => ({ id, mine: false, text, at: at(minutes) });

// ── Rules ─────────────────────────────────────────────────────────────────────

test('the migration keeps the tables out of reach, and deleting an account deletes what they wrote', () => {
  const sql = readFileSync('messages_migration.sql', 'utf8');
  expect(sql).toMatch(/REVOKE ALL ON direct_chats, direct_messages, live_room_messages, message_reports FROM anon, authenticated;/);
  expect(sql.match(/ENABLE ROW LEVEL SECURITY/g)).toHaveLength(4);
  const made = [...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(m => m[1]).sort();
  const shut = [...sql.matchAll(/REVOKE ALL ON FUNCTION public\.(\w+)\([^)]*\) FROM PUBLIC, anon, authenticated;/g)].map(m => m[1]).sort();
  expect(shut).toEqual(made);
  expect([...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\) TO authenticated/g)].map(m => m[1]).sort()).toEqual(['chat_open', 'chat_say', 'chat_unsay', 'chats_home', 'room_chat', 'room_say']);
  // Reports go through the server, which knows who is asking.
  expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.message_report\([^)]*\) TO service_role;/);
  expect(sql).not.toMatch(/GRANT [^;]*anon/);
  expect(USER_TABLES).toEqual(expect.arrayContaining(['direct_messages', 'live_room_messages']));
});

test('a link is only ever a web address, shown in full', () => {
  expect(linked('see https://a.edu/x?y=1, ok')).toEqual([{ text: 'see ' }, { text: 'https://a.edu/x?y=1', href: 'https://a.edu/x?y=1' }, { text: ',' }, { text: ' ok' }]);
  expect(linked('(https://en.wikipedia.org/wiki/Set_(mathematics)).')[1].href).toBe('https://en.wikipedia.org/wiki/Set_(mathematics)');
  for (const text of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc', 'www.a.com', 'https://', '<a href="x">y</a>']) expect(linked(text).some(p => p.href)).toBe(false);
  const both = 'a https://b.co "https://c.co" d';
  expect(linked(both).map(p => p.text).join('')).toBe(both);
});

test('older messages already on screen stay when newer ones come in, and deleted ones go', () => {
  const m = (...ids: number[]) => ids.map(id => them(id, `${id}`)), ids = (list: Message[]) => list.map(x => x.id);
  expect(ids(join(m(1, 2, 3, 4), m(3, 4, 5), true))).toEqual([1, 2, 3, 4, 5]);
  expect(ids(join(m(1, 2, 3, 4), m(3, 5), true))).toEqual([1, 2, 3, 5]);
  expect(ids(join(m(1, 2), m(2), false))).toEqual([2]);
  expect(ids(join(m(1, 2), [], false))).toEqual([]);
});

test('a report: the database decides, and Discord never gets what was written', async () => {
  const asked: any[] = [], posts: any[] = [], answers: any = { data: { result: 'done', report: 7 }, error: null };
  const admin = { rpc: async (fn: string, args: object) => { asked.push([fn, args]); return answers; } };
  const post = (async (_: string, init: RequestInit) => { posts.push(JSON.parse(init.body as string)); return new Response('ok'); }) as typeof fetch;
  const hook = 'https://discord.com/api/webhooks/1/x', me = { id: 'stu', email: 'stu@berkeley.edu' }, send = (raw: unknown) => sendReport(admin, me, raw, post, hook);
  expect((await send({ place: 'room', id: 12, reason: 'mean', body: 'made up' })).status).toBe(200);
  // Whoever is signed in reports, whatever the page says.
  expect(asked[0]).toEqual(['message_report', { p_me: 'stu', p_place: 'room', p_id: 12, p_reason: 'mean' }]);
  expect(posts[0].content).toContain('Report 7 from stu@berkeley.edu');
  expect(posts[0].content).toContain('?support=stu');
  expect(posts[0].allowed_mentions).toEqual({ parse: [] });
  expect(JSON.stringify(posts)).not.toContain('made up');
  for (const raw of [null, 'x', {}, { place: 'zap', id: 1, reason: 'mean' }, { place: 'room', id: '1', reason: 'mean' }, { place: 'room', id: 1.5, reason: 'mean' }, { place: 'room', id: 1, reason: 'because' }]) expect((await send(raw)).status).toBe(400);
  expect(asked).toHaveLength(1);
  answers.data = { result: 'again' };
  expect((await send({ place: 'direct', id: 12, reason: 'spam' })).status).toBe(200);
  answers.data = { result: 'gone' };
  expect((await send({ place: 'direct', id: 13, reason: 'spam' })).status).toBe(404);
  Object.assign(answers, { data: null, error: { code: 'XX000', message: 'secret detail' } });
  const out = await send({ place: 'direct', id: 14, reason: 'spam' });
  expect(out.status).toBe(503);
  expect(JSON.stringify(out)).not.toContain('secret');
  expect(posts).toHaveLength(1);
});

// ── Direct messages ───────────────────────────────────────────────────────────

test('a new message shows in the sidebar; opening it shows it and clears the count', async ({ page }) => {
  const state = await setup(page, { unread: 2 });
  state.said = [them(1, 'did you start the orgo set'), them(2, 'Q4 makes no sense')];
  await page.goto('/tasks');
  await nav(page).getByRole('button', { name: 'Messages, 2 new' }).click();
  await expect(page.getByText('Pick a friend to write to.')).toBeVisible();
  // Friends you haven't written with are there to start with.
  await expect(page.getByRole('button', { name: 'Ana @ana_r' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Conversations' }).getByRole('button', { name: /Mina/ }).click();
  await expect(log(page).getByText('Q4 makes no sense')).toBeVisible();
  await expect(page).toHaveURL(/with=mina/);
  await expect(nav(page).getByRole('button', { name: 'Messages', exact: true })).toBeVisible();
});

test('writing: Enter sends, Shift+Enter is a new line, and what is written stays text', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/friends');
  await button(page, 'Message Mina').click();
  await expect(page.getByText('Say hi to Mina.')).toBeVisible();
  await expect(button(page, 'Send')).toBeDisabled();
  await box(page).fill('   ');
  await box(page).press('Enter');
  await box(page).fill('<img src=x onerror=alert(1)>');
  await box(page).press('Shift+Enter');
  await box(page).pressSequentially('see https://a.edu/x');
  await box(page).press('Enter');
  await expect(log(page).getByText('<img src=x onerror=alert(1)>')).toBeVisible();
  await expect(log(page).locator('img')).toHaveCount(0);
  const link = log(page).getByRole('link', { name: 'https://a.edu/x' });
  await expect(link).toHaveAttribute('rel', /noopener noreferrer/);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(box(page)).toHaveValue('');
  await expect(box(page)).toBeFocused();
  await expect(page.getByText('Sending…')).toHaveCount(0);
  const sent = state.calls.filter(c => c.fn === 'chat_say');
  expect(sent).toHaveLength(1);
  expect(sent[0].args).toEqual({ p_who: 'mina', p_body: '<img src=x onerror=alert(1)>\nsee https://a.edu/x', p_key: expect.stringMatching(/^[0-9a-f-]{36}$/) });
});

test('not sent: it says so and keeps it, and trying again sends the same one', async ({ page }) => {
  const state = await setup(page);
  state.said = [them(1, 'hey')];
  await page.goto('/messages?with=mina');
  await expect(log(page).getByText('hey')).toBeVisible();
  state.down = true;
  await box(page).fill('are you coming');
  await button(page, 'Send').click();
  await expect(page.getByRole('alert')).toContainText('Not sent. Couldn’t reach Soma.');
  await expect(page.getByText('secret detail')).toHaveCount(0);
  await expect(log(page).getByText('hey')).toBeVisible();
  state.down = false; state.answer = 'slow';
  await button(page, 'Try again').click();
  await expect(page.getByRole('alert')).toContainText('That’s a lot of messages');
  state.answer = '';
  await button(page, 'Try again').click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(log(page).getByText('are you coming')).toHaveCount(1);
  expect(new Set(state.calls.filter(c => c.fn === 'chat_say').map(c => c.args.p_key)).size).toBe(1);
});

test('their answer comes in by itself, and earlier messages on request', async ({ page }) => {
  const state = await setup(page);
  state.said = [them(50, 'hey')]; state.more = true;
  await page.goto('/messages?with=mina');
  await button(page, 'Show earlier messages').click();
  await expect(log(page).getByText('the very first')).toBeVisible();
  await expect(button(page, 'Show earlier messages')).toHaveCount(0);
  expect(state.calls).toEqual([{ fn: 'chat_open', args: { p_who: 'mina', p_before: 50 } }]);
  state.said = [...state.said, them(51, 'you there?', 0)];
  await expect(log(page).getByText('you there?')).toBeVisible({ timeout: 8000 });
  await expect(log(page).getByText('the very first')).toBeVisible();
});

test('reading further up isn’t interrupted by a new message', async ({ page }) => {
  const state = await setup(page);
  state.said = Array.from({ length: 50 }, (_, i) => them(i + 1, `line ${i + 1}`));
  await page.goto('/messages?with=mina');
  await expect(log(page).getByText('line 50', { exact: true })).toBeInViewport();
  await log(page).evaluate(el => { el.scrollTop = 0; });
  state.said = [...state.said, them(51, 'line 51', 0)];
  await button(page, 'New messages').click({ timeout: 8000 });
  await expect(log(page).getByText('line 51')).toBeInViewport();
  await expect(button(page, 'New messages')).toHaveCount(0);
});

test('your own can be deleted; someone else’s can be reported, or the person blocked', async ({ page }) => {
  const state = await setup(page);
  state.said = [{ ...them(1, 'oops'), mine: true }, them(2, 'you are dumb')];
  await page.goto('/messages?with=mina');
  await button(page, 'Delete “oops”').click(); await page.getByRole('menuitem', { name: 'Delete' }).click();
  expect(state.calls).toEqual([]);
  await button(page, 'Delete for everyone').click();
  await expect(log(page).getByText('oops')).toHaveCount(0);
  expect(state.calls).toEqual([{ fn: 'chat_unsay', args: { p_place: 'direct', p_id: 1 } }]);

  // The circle has the same space around it on all three sides.
  const [top, left, bottom] = await log(page).locator('[data-starts]').last().evaluate(el => { const a = el.getBoundingClientRect(), b = el.firstElementChild!.getBoundingClientRect(); return [b.top - a.top, b.left - a.left, a.bottom - b.bottom]; });
  expect(Math.max(top, left, bottom) - Math.min(top, left, bottom)).toBeLessThan(1);
  await button(page, 'Report or block Mina').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Report message', 'Block Mina']);
  await page.getByRole('menuitem', { name: 'Report message' }).click();
  state.reportStatus = 503;
  await button(page, 'Bullying or threats').click();
  await expect(page.getByRole('alert')).toContainText('Couldn’t send the report');
  state.reportStatus = 200;
  await button(page, 'Bullying or threats').click();
  await expect(page.getByText('Reported. We read every report.')).toBeVisible();
  expect(state.reports.at(-1)).toEqual({ action: 'support-send', report: { place: 'direct', id: 2, reason: 'mean' } });
  await button(page, 'Block Mina').click(); await button(page, 'Block').click();
  await expect(log(page)).toHaveCount(0);
  expect(state.calls.at(-1)).toEqual({ fn: 'friend_act', args: { p_action: 'block', p_who: 'mina' } });
});

test('no longer friends: you can read but not write; a stranger’s link opens nothing', async ({ page }) => {
  const state = await setup(page);
  state.said = [them(1, 'hey')]; state.can = false;
  await page.goto('/messages?with=mina');
  await expect(log(page).getByText('hey')).toBeVisible();
  await expect(page.getByText('You and Mina aren’t friends right now')).toBeVisible();
  await expect(box(page)).toHaveCount(0);
  state.gone = true;
  await page.goto('/messages?with=%3Cb%3Enobody');
  await expect(page.getByText('There’s no conversation with @<b>nobody.')).toBeVisible();
  await expect(box(page)).toHaveCount(0);
});

test('nobody to write to yet, no username yet, and before the database is set up', async ({ page }) => {
  await setup(page, { friends: [] });
  await page.goto('/messages');
  await button(page, 'Add friends').click();
  await expect(page).toHaveURL(/\/friends/);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await setup(page, { named: false });
  await page.goto('/messages');
  await expect(page.getByRole('heading', { name: 'Pick a username first' })).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await setup(page, { closed: true });
  await page.goto('/messages');
  await expect(page.getByText('Messages aren’t open yet.')).toBeVisible();
  await expect(nav(page).getByRole('button', { name: /^Messages/ })).toHaveCount(0);
  await page.goto('/friends');
  await expect(page.getByText('Mina').first()).toBeVisible();
  await expect(button(page, 'Message Mina')).toHaveCount(0);
  await page.goto('/rooms');
  await expect(button(page, 'People')).toBeVisible();
  await expect(button(page, 'Chat')).toHaveCount(0);
});

test('on a phone it’s the list, then the conversation, and back', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await setup(page);
  state.said = [them(1, `https://a.edu/${'x'.repeat(300)}`), { ...them(2, 'W'.repeat(400)), mine: true }];
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), people = page.getByRole('navigation', { name: 'Conversations' });
  await page.goto('/messages');
  await people.getByRole('button', { name: /Mina/ }).click();
  await expect(people).toBeHidden();
  await expect(box(page)).toBeInViewport();
  expect(await over()).toBeLessThanOrEqual(0);
  await button(page, 'Back to your messages').click();
  await expect(people).toBeVisible();
  await expect(log(page)).toHaveCount(0);
});

// ── In a room ─────────────────────────────────────────────────────────────────

test('room chat: what was said before, writing, and who can read it', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/rooms');
  await button(page, 'Chat').click();
  await expect(page.getByText('Everyone in the room can read this, also people who join later.')).toBeVisible();
  state.room = [{ ...them(1, 'question 3?'), username: 'mina', name: 'Mina' }];
  await expect(log(page).getByText('question 3?')).toBeVisible({ timeout: 8000 });
  await box(page).fill('it’s recursive');
  await box(page).press('Enter');
  await expect(log(page).getByText('it’s recursive')).toBeVisible();
  await expect(page.getByText('Sending…')).toHaveCount(0);
  expect(state.calls).toEqual([{ fn: 'room_say', args: { p_body: 'it’s recursive', p_key: expect.any(String) } }]);
  await button(page, 'Report or block Mina').click(); await page.getByRole('menuitem', { name: 'Report message' }).click();
  await button(page, 'Spam or a scam').click();
  await expect(page.getByText('Reported.')).toBeVisible();
  expect(state.reports.at(-1).report).toEqual({ place: 'room', id: 1, reason: 'spam' });
});

test('a room message while the chat isn’t open: a count, and it shows at their desk for a moment', async ({ page }) => {
  const state = await setup(page);
  state.room = [{ ...them(1, 'from before you came'), username: 'mina', name: 'Mina' }];
  await page.goto('/rooms');
  await button(page, 'Chat').click();
  await expect(log(page).getByText('from before you came')).toBeVisible();
  await button(page, 'Close chat').click();
  const desk = page.locator('p', { hasText: 'Mina' }).filter({ hasText: /Statistics|over here/ });
  await expect(desk).toContainText('Statistics');
  state.room = [...state.room, { ...them(2, 'over here', 0), username: 'mina', name: 'Mina' }];
  await expect(desk).toContainText('over here', { timeout: 8000 });
  await expect(button(page, 'Chat, 1 new')).toBeVisible();
  await expect(desk).toContainText('Statistics', { timeout: 12_000 });
  await page.getByRole('button', { name: /^Chat/ }).click();
  await expect(log(page).getByText('over here')).toBeVisible();
  await expect(button(page, 'Chat')).toBeVisible();
});

test('the camera goes on while you’re in the chat, and off with the room', async ({ page }) => {
  test.setTimeout(60_000);
  await setup(page);
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const c = document.createElement('canvas'), x = c.getContext('2d')!; let n = 0;
      setInterval(() => { x.fillStyle = `hsl(${n += 9} 50% 50%)`; x.fillRect(0, 0, 300, 150); }, 50);
      return (window as any).seen = c.captureStream(20);
    };
  });
  await page.goto('/rooms');
  await button(page, 'Chat').click();
  await expect(button(page, 'Chat')).toHaveAttribute('aria-pressed', 'true');
  // From the chat straight away: it takes you to where you can see yourself.
  await button(page, 'Camera off').click();
  await expect(button(page, 'You')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'Camera on')).toBeVisible({ timeout: 35_000 });
  await box(page).click();
  await expect(page.getByRole('heading', { name: 'Only you see this' })).toHaveCount(0);
  // What the face is read from is still there, and still playing.
  const time = () => page.evaluate(() => { const v = document.querySelector<HTMLVideoElement>('video[aria-label^="Your camera"]'); return v && !v.paused ? v.currentTime : -1; });
  const before = await time();
  expect(before).toBeGreaterThan(0);
  // On a busy computer the page can stand still for a while as the face model loads.
  await expect.poll(time, { timeout: 20_000 }).toBeGreaterThan(before);
  await button(page, 'Camera on').click();
  await expect(button(page, 'Camera off')).toBeVisible();
  expect(await page.evaluate(() => (window as any).seen.getTracks()[0].readyState)).toBe('ended');
});
