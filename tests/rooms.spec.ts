import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { USER_TABLES } from '../api/_deleteUserData';
import { FIRST, write } from '../src/lib/character';
import { seatUp, type Mate, type RoomsHome } from '../src/lib/rooms';

/**
 * Study rooms (2026-12-29): the list, making one, joining, inviting, leaving.
 * Who may enter and what others see is decided in the database; those rules
 * were run against a throwaway Postgres (see docs/CHANGES.md). The test browser
 * has no graphics chip, so the room is a row of names here.
 */
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: { full_name: 'Jordan Kim' } };
const CAT = 'cat.ink.amber.wizard.none.stripes.violet.night';
const mina: Mate = { username: 'mina', name: 'Mina', school: 'berkeley.edu', character: CAT, away: false, studying: { subject: 'Statistics', seconds: 1700 } };
const theo: Mate = { username: 'theo', name: 'Theo', school: 'stanford.edu', character: 'not a character', away: true, studying: null };
const empty: RoomsHome = { school: 'berkeley.edu', named: true, room: null, invites: [], rooms: [] };
const room = (people: Mate[], more = {}) => ({ id: 'r1', name: 'CS 61A midterm', school: 'berkeley.edu', open: true, people, invited: [] as string[], ...more });
const friend = (username: string, name: string) => ({ username, name, school: null, studying: null });
const friendsHome = { me: { username: 'jordan.k', name: 'Jordan', sharing: true }, invited: [], friends: [friend('mina', 'Mina'), friend('ana_r', 'Ana')], asks: [], sent: [], unnamed: 0, blocked: [] };

type Call = { fn: string; args: Record<string, unknown> };
async function setup(page: Page, home: RoomsHome, opts: { closed?: boolean; friends?: typeof friendsHome; settings?: object; answer?: (c: Call, s: { home: RoomsHome }) => string | undefined } = {}) {
  const state = { home, calls: [] as Call[], beats: [] as unknown[], reads: 0, down: false, friends: opts.friends ?? friendsHome };
  await page.addInitScript(user => localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user })), account);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), fn = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (fn === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light', ...opts.settings } } });
    if (fn === 'subjects') return route.fulfill({ json: [{ id: 's1', name: 'Math 54', color: '#4f7cff', source: 'manual', archived: false, order: 0, total_time_today: 0 }, { id: 's2', name: 'Old class', color: '#4f7cff', source: 'manual', archived: true, order: 1, total_time_today: 0 }] });
    if (fn === 'friends_home') return route.fulfill({ json: state.friends });
    if (fn === 'friend_save') { state.friends = friendsHome; state.home = { ...state.home, named: true }; return route.fulfill({ json: { result: 'saved', home: state.friends } }); }
    if (/\/rpc\/room/.test(url.pathname)) {
      if (opts.closed) return route.fulfill({ status: 404, json: { code: 'PGRST202', message: 'Could not find the function' } });
      if (state.down) return route.fulfill({ status: 500, json: { message: 'secret detail' } });
      if (fn === 'rooms_home') { state.reads++; expect(req.method()).toBe('GET'); return route.fulfill({ json: state.home }); }
      if (fn === 'room_beat') { state.beats.push(req.postDataJSON().p_character); return route.fulfill({ json: { result: 'done', room: state.home.room } }); }
      if (fn === 'room_chat') return route.fulfill({ json: { result: 'done', mark: 'm', messages: [] } });
      const call = { fn, args: req.postDataJSON() };
      state.calls.push(call);
      return route.fulfill({ json: { result: opts.answer?.(call, state) ?? 'done', home: state.home } });
    }
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? null : [] });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  return state;
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const nav = (page: Page) => page.getByRole('group', { name: 'Together' });

test('people keep their desk while others come and go', () => {
  let seats = seatUp([], ['ana', 'bo', 'cy']);
  expect(seats).toEqual(['ana', 'bo', 'cy', null, null]);
  seats = seatUp(seats, ['bo', 'cy']);
  expect(seats).toEqual([null, 'bo', 'cy', null, null]);
  expect(seatUp(seats, ['bo', 'cy', 'di', 'ed'])).toEqual(['di', 'bo', 'cy', 'ed', null]);
  expect(seatUp(seats, ['a', 'b', 'c', 'd', 'e', 'f'])).toHaveLength(5);
});

test('the migration keeps the tables out of reach, and deleting an account takes them out of rooms', () => {
  const sql = readFileSync('study_rooms_migration.sql', 'utf8');
  expect(sql).toMatch(/REVOKE ALL ON live_rooms, live_room_people, live_room_invites FROM anon, authenticated;/);
  expect(sql.match(/ENABLE ROW LEVEL SECURITY/g)).toHaveLength(3);
  const made = [...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(m => m[1]).sort();
  const shut = [...sql.matchAll(/REVOKE ALL ON FUNCTION public\.(\w+)\([^)]*\) FROM PUBLIC, anon, authenticated;/g)].map(m => m[1]).sort();
  expect(shut).toEqual(made);
  expect([...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)/g)].map(m => m[1]).sort()).toEqual(['room_act', 'room_beat', 'room_join', 'room_make', 'rooms_home']);
  expect(sql).not.toMatch(/GRANT [^;]*anon/);
  expect(sql).not.toContain('task_text');
  expect(USER_TABLES).toEqual(expect.arrayContaining(['live_room_people', 'live_room_invites']));
});

test('making a room: named for a class, open or by invite, and then you are in it', async ({ page }) => {
  const state = await setup(page, empty, { answer: (c, s) => { if (c.args.p_name === 'bad.com') return 'bad_name'; s.home = { ...s.home, room: room([], { name: c.args.p_name, open: c.args.p_open }) }; } });
  await page.goto('/rooms');
  await expect(page.getByText('Nobody has a room open right now.')).toBeVisible();
  await expect(button(page, 'Open the room')).toBeDisabled();
  await expect(button(page, 'Old class')).toHaveCount(0);
  const name = page.getByLabel('What are you studying?');
  await name.fill('bad.com');
  await button(page, 'Open the room').click();
  await expect(page.getByRole('alert')).toContainText('without links');
  await button(page, 'Math 54').click();
  await expect(name).toHaveValue('Math 54');
  await button(page, 'Only people invited').click();
  await button(page, 'Open the room').click();
  await expect(page.getByRole('heading', { name: 'Math 54' })).toBeVisible();
  await expect(page.getByText('Only people invited. 1 of 6 here.')).toBeVisible();
  expect(state.calls.at(-1)).toEqual({ fn: 'room_make', args: { p_name: 'Math 54', p_open: false, p_character: write(FIRST) } });
});

test('the list says how many are there and which friends, and a full room can’t be joined', async ({ page }) => {
  const listed = { ...empty, rooms: [{ id: 'r1', name: 'CS 61A midterm', count: 5, friends: ['Ana'], characters: [CAT, 'nonsense'] }, { id: 'r2', name: 'Math 54 <b>', count: 6, friends: [], characters: [] }] };
  const state = await setup(page, listed, { answer: (_, s) => { s.home = { ...s.home, rooms: [{ ...listed.rooms[0], count: 6 }] }; return 'full'; } });
  await page.goto('/rooms');
  await expect(page.getByText('5 of 6 here, with Ana')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Math 54 <b>' })).toBeVisible();
  await expect(button(page, 'Math 54 <b> is full')).toBeDisabled();
  await button(page, 'Join CS 61A midterm').click();
  await expect(page.getByRole('alert')).toContainText('That room is full');
  await expect(button(page, 'CS 61A midterm is full')).toBeDisabled();
  expect(state.calls).toEqual([{ fn: 'room_join', args: { p_room: 'r1', p_character: write(FIRST) } }]);
});

test('an invite shows in the sidebar, and can be turned down or taken', async ({ page }) => {
  const invite = (id: string, name: string) => ({ id, name, school: 'stanford.edu', from: 'Theo', count: 2 });
  const state = await setup(page, { ...empty, invites: [invite('a', 'Orgo'), invite('b', 'Essays')] }, { answer: (c, s) => { s.home = c.fn === 'room_join' ? { ...s.home, invites: [], room: room([mina]) } : { ...s.home, invites: s.home.invites.filter(i => i.id !== c.args.p_who) }; } });
  await page.goto('/tasks');
  await nav(page).getByRole('button', { name: 'Study rooms, 2 invites' }).click();
  await expect(page.getByText('2 people are there now, at Stanford.').first()).toBeVisible();
  await button(page, 'No thanks').first().click();
  await expect(page.getByText('Theo invited you to Orgo')).toHaveCount(0);
  await expect(nav(page).getByRole('button', { name: 'Study rooms, 1 invite' })).toBeVisible();
  await button(page, 'Join').click();
  await expect(page.getByRole('heading', { name: 'CS 61A midterm' })).toBeVisible();
  expect(state.calls.map(c => c.fn)).toEqual(['room_act', 'room_join']);
});

test('in a room: who is there, what they study, inviting a friend, and leaving', async ({ page }) => {
  const state = await setup(page, { ...empty, room: room([mina, theo]) }, { answer: (c, s) => { s.home = { ...s.home, room: c.args.p_action === 'leave' ? null : room([mina, theo], { invited: ['ana_r'] }) }; } });
  await page.goto('/rooms');
  await expect(page.getByText('Open to everyone at Berkeley. 3 of 6 here.')).toBeVisible();
  await expect(page.getByText('MinaStatistics, 28m')).toBeVisible();
  await expect(page.getByText('TheoAway')).toBeVisible();
  await button(page, 'People').click();
  await expect(button(page, 'Invite Mina')).toHaveCount(0);
  await button(page, 'Invite Ana').click();
  await expect(page.getByText('Invited', { exact: true })).toBeVisible();
  await button(page, 'Leave').click();
  await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();
  await expect(page.getByText('your seat in')).toHaveCount(0);
  expect(state.calls.map(c => c.args)).toEqual([{ p_action: 'invite', p_who: 'ana_r' }, { p_action: 'leave' }]);
  expect(state.beats[0]).toBe(write(FIRST));
});

test('the room keeps up with who comes and goes, and says when your seat was freed', async ({ page }) => {
  await page.clock.install();
  const state = await setup(page, { ...empty, room: room([mina]) });
  await page.goto('/rooms');
  await expect(page.getByText('2 of 6 here.')).toBeVisible();
  const beats = state.beats.length;
  state.home = { ...empty, room: room([mina, theo]) };
  await page.clock.runFor(15_000);
  await expect(page.getByText('3 of 6 here.')).toBeVisible();
  expect(state.beats.length).toBeGreaterThan(beats);
  state.down = true;
  await page.clock.runFor(15_000); await expect.poll(() => page.getByText('Open to everyone').count()).toBe(1);
  await page.clock.runFor(15_000);
  await expect(page.getByText('Couldn’t reach Soma for a moment.')).toBeVisible();
  await expect(page.getByText('secret detail')).toHaveCount(0);
  state.down = false; state.home = empty;
  await page.clock.runFor(15_000);
  await expect(page.getByText('You were away for a few minutes, so your seat in CS 61A midterm was freed.')).toBeVisible();
});

test('your timer runs in the room, and is the only timer on the page', async ({ page }) => {
  await setup(page, { ...empty, room: room([]) });
  await page.goto('/rooms');
  await button(page, 'Focus').click(); await page.getByRole('region', { name: 'Focus' }).getByRole('button', { name: 'Math 54' }).click();
  const timer = page.getByRole('group', { name: 'Focus timer' });
  await expect(timer).toContainText('Math 54');
  await expect(page.getByRole('complementary', { name: 'Focus timer' })).toHaveCount(0);
  await button(page, 'Pause timer').click();
  await expect(button(page, 'Resume timer')).toBeVisible();
  await nav(page).getByRole('button', { name: 'Friends' }).click();
  await expect(page.getByRole('complementary', { name: 'Focus timer' })).toBeVisible();
});

test('rooms need a checked school email, then a name', async ({ page }) => {
  const state = await setup(page, { ...empty, school: null, named: false }, { friends: { ...friendsHome, me: null } as unknown as typeof friendsHome });
  await page.goto('/rooms');
  await expect(page.getByRole('heading', { name: 'Which school are you at?' })).toBeVisible();
  await expect(page.getByText('Make a room')).toHaveCount(0);
  state.home = { ...empty, named: false };
  await page.reload();
  await page.getByLabel('Username').fill('jordan.k');
  await expect(page.getByLabel('Name your friends see')).toHaveValue('Jordan');
  await button(page, 'Continue').click();
  await expect(page.getByRole('heading', { name: 'Make a room' })).toBeVisible();
  expect(state.calls).toEqual([]);
});

test('what others can see follows the choice made in Settings', async ({ page }) => {
  await setup(page, { ...empty, room: room([]) }, { friends: { ...friendsHome, me: { ...friendsHome.me, sharing: false } } });
  await page.goto('/rooms');
  await expect(page.getByText('Your subject and time are hidden, as you chose in Settings.')).toBeVisible();
});

test('before the database is set up, and when it can’t be reached', async ({ page }) => {
  await setup(page, empty, { closed: true });
  await page.goto('/rooms');
  await expect(page.getByText('Study rooms aren’t open yet.')).toBeVisible();
  const other = await page.context().newPage(), state = await setup(other, empty);
  state.down = true;
  await other.goto('/rooms');
  await expect(other.getByRole('alert')).toContainText('Couldn’t load the rooms.');
  await expect(other.getByText('secret detail')).toHaveCount(0);
  state.down = false;
  await button(other, 'Try again').click();
  await expect(other.getByRole('heading', { name: 'Make a room' })).toBeVisible();
});

test('it fits a phone, in and out of a room', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const long = 'W'.repeat(40);
  const state = await setup(page, { ...empty, rooms: [{ id: 'r1', name: long, count: 5, friends: ['A', 'B', 'C'], characters: [CAT, CAT, CAT] }] });
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await page.goto('/rooms');
  await expect(page.getByRole('heading', { name: long })).toBeVisible();
  expect(await over()).toBeLessThanOrEqual(0);
  state.home = { ...empty, room: room([mina, theo], { name: long }) };
  await page.reload();
  await expect(button(page, 'Leave')).toBeVisible();
  expect(await over()).toBeLessThanOrEqual(0);
  await expect(button(page, 'Leave')).toBeInViewport();
});

test('the people in a room look up when you reach for it, by mouse or keyboard, and stay up while you’re let in', async ({ page }) => {
  const state = await setup(page, { ...empty, rooms: [{ id: 'r1', name: 'CS 61A midterm', count: 2, friends: [], characters: [CAT, CAT] }, { id: 'r2', name: 'Math 54', count: 1, friends: [], characters: [CAT] }] });
  let answer = () => {};
  await page.route('**/rpc/room_join', async r => { await new Promise<void>(go => { answer = go; }); state.home = { ...empty, room: room([mina]) as never }; await r.fulfill({ json: { result: 'done', home: state.home } }); });
  await page.goto('/rooms');
  const row = page.getByRole('listitem').filter({ hasText: 'CS 61A midterm' }), other = page.getByRole('listitem').filter({ hasText: 'Math 54' });
  const up = (of: typeof row) => of.locator('[class*="window"] div canvas').evaluateAll(all => all.map(c => Math.round(new DOMMatrix(getComputedStyle(c).transform).f)));
  await expect.poll(() => up(row)).toEqual([9, 9]);
  await row.hover();
  await expect.poll(() => up(row)).toEqual([0, 0]);
  expect(await up(other)).toEqual([9]);
  await page.mouse.move(2, 2);
  await expect.poll(() => up(row)).toEqual([9, 9]);
  const join = button(page, 'Join CS 61A midterm'), size = await join.boundingBox();
  await join.focus();
  await expect.poll(() => up(row)).toEqual([0, 0]);
  await page.keyboard.press('Enter');
  const joining = button(page, 'Joining CS 61A midterm');
  await expect(joining).toBeDisabled();
  expect((await joining.boundingBox())!.width).toBe(size!.width);
  await expect.poll(() => up(row)).toEqual([0, 0]);
  answer();
  await expect(page.getByRole('heading', { name: 'CS 61A midterm' })).toBeVisible();
});
