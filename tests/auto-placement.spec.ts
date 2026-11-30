import { test, expect, type Page } from '@playwright/test';
import { triaged } from './triage';

// Reported: "the whole AI scheduler loses purpose if I have to tell it exactly
// when to schedule stuff". Soma chose clock times itself and put blocks on top
// of classes, at 10:59, or in the past. Now it names the day, length and any
// bounds, and the app puts the work in the first open slot.
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const offset = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const at = (n: number, t: string) => { const d = offset(n); const [h, m] = t.split(':').map(Number); d.setHours(h, m, 0, 0); return d.toISOString(); };
const TOMORROW = key(offset(1));
type Row = Record<string, unknown>;

// Tomorrow: a lecture 10:00–10:59 and a discussion 16:00–17:59, like the report.
const events = [
  { id: 'lec', summary: 'Comparative Literature Lecture', start: { dateTime: at(1, '10:00') }, end: { dateTime: at(1, '10:59') }, source: { connectionId: 'c', calendarId: 'k' } },
  { id: 'disc', summary: 'Physics 5A Discussion', start: { dateTime: at(1, '16:00') }, end: { dateTime: at(1, '17:59') }, source: { connectionId: 'c', calendarId: 'k' } },
];

async function setup(page: Page, reply: unknown, more: typeof events = [], clock?: Date, prefs: Record<string, unknown> = {}) {
  const db: Record<string, Row[]> = {
    subjects: [{ id: 'phys', user_id: account.id, name: 'Physics 5A', color: '#ab47bc', archived: false }],
    todos: [{ id: 't-hw', user_id: account.id, text: 'Physics HW 4', subject_id: 'phys', status: 'nothing', date: TOMORROW }],
    todo_sessions: [{ id: 's-hw', user_id: account.id, todo_id: 't-hw', date: TOMORROW, start_time: at(1, '20:00'), end_time: at(1, '21:00') }],
    timer_sessions: [],
  };
  const state = { db, prompt: '' };
  // Nine in the morning today, so all of tomorrow is ahead whatever the real clock says.
  const morning = new Date(); morning.setHours(9, 0, 0, 0);
  await page.clock.install({ time: clock ?? morning });
  await page.addInitScript(([a, extra]) => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a }));
    localStorage.setItem('soma_settings', JSON.stringify({ onboardingCompleted: true, theme: 'light', studyWindow: { start: '08:00', end: '23:00' }, ...extra }));
  }, [account, prefs] as const);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, theme: 'light' } } });
    const rows = db[table];
    if (req.method() === 'POST' && rows) {
      const b = req.postDataJSON();
      for (const r of (Array.isArray(b) ? b : [b]) as Row[]) { const i = rows.findIndex(x => x.id === r.id); if (i < 0) rows.push(r); else rows[i] = { ...rows[i], ...r }; }
      return route.fulfill({ json: null });
    }
    if (req.method() !== 'GET') return route.fulfill({ json: null });
    let out = rows ?? [];
    for (const k of ['id', 'todo_id']) { const f = url.searchParams.get(k); if (f?.startsWith('eq.')) out = out.filter(r => String(r[k]) === f.slice(3)); }
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? out[0] ?? null : out });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/memory', r => r.fulfill({ json: { revision: 0, enabled: true, entries: [] } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [...events, ...more], incomplete: false } }));
  await page.route('**/api/chat', route => { if (triaged(route)) return;
    const body = route.request().postDataJSON();
    state.prompt = `${body.systemPrompt}\n${body.context ?? ''}`;
    return route.fulfill({ json: { content: [{ text: JSON.stringify(reply) }] } });
  });
  await page.goto('/dashboard');
  await page.getByLabel('Next seven days').getByRole('button').nth(1).click();
  await expect(page.getByText('Physics HW 4')).toBeVisible();
  return state;
}
async function ask(page: Page, text: string) {
  await page.getByLabel('What do you need to work on?').fill(text);
  await page.getByRole('button', { name: 'Send to Soma' }).click();
}
const saved = (db: Record<string, Row[]>, title: string) => {
  const todo = db.todos.find(t => t.text === title)!;
  const s = db.todo_sessions.find(x => x.todo_id === todo.id)!;
  return [s.start_time, s.end_time];
};

test('work given a day and a length is placed in order, around classes, on round times', async ({ page }) => {
  const state = await setup(page, { reply: 'Reading first, then the problem set.', blocks: [
    { title: 'Physics reading 5.1–5.4', subject: 'Physics 5A', date: TOMORROW, minutes: 60, after: '09:00' },
    { title: 'Physics problem set', subject: 'Physics 5A', date: TOMORROW, minutes: 90, after: '09:00' },
  ] });
  await ask(page, 'plan the reading and then the problem set tomorrow');
  const log = page.getByRole('log');
  await expect(page.getByRole('button', { name: 'Accept', exact: true }).first()).toBeVisible();
  await expect(log).not.toContainText("Couldn't place");
  expect(state.prompt).toContain('the app picks the clock time');
  await page.getByRole('button', { name: /^Accept all/ }).click();
  await expect.poll(() => state.db.todo_sessions.length).toBe(3);
  // 9:00–10:00 fits before the lecture; 90 minutes doesn't, so it goes after it
  // at 11:00, not 10:59.
  expect(saved(state.db, 'Physics reading 5.1–5.4')).toEqual([at(1, '09:00'), at(1, '10:00')]);
  expect(saved(state.db, 'Physics problem set')).toEqual([at(1, '11:00'), at(1, '12:30')]);
});

test('"before the discussion" keeps it before the discussion', async ({ page }) => {
  const state = await setup(page, { reply: 'Before discussion.', blocks: [
    { title: 'Physics reading 5.1–5.4', subject: 'Physics 5A', date: TOMORROW, minutes: 60, after: '14:30', before: '16:00' },
  ] });
  await ask(page, 'reading tomorrow afternoon before discussion');
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.length).toBe(2);
  expect(saved(state.db, 'Physics reading 5.1–5.4')).toEqual([at(1, '14:30'), at(1, '15:30')]);
});

test('a move without times is placed by the app too', async ({ page }) => {
  const state = await setup(page, { reply: 'Moved it earlier.', changes: [{ action: 'move', id: 's-hw', date: TOMORROW, after: '12:00' }] });
  await ask(page, 'do the homework earlier tomorrow');
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.find(s => s.id === 's-hw')!.start_time).toBe(at(1, '12:00'));
  expect(state.db.todo_sessions.find(s => s.id === 's-hw')!.end_time).toBe(at(1, '13:00'));
});

test('a time the student states goes there, even over a class, and says so', async ({ page }) => {
  await setup(page, { reply: 'There.', blocks: [{ title: 'Physics reading', subject: 'Physics 5A', date: TOMORROW, start: '16:30', end: '17:30' }] });
  await ask(page, 'reading tomorrow at 4:30');
  await expect(page.getByRole('log')).not.toContainText("Couldn't place");
  await expect(page.getByText(/Overlaps Physics 5A Discussion/).first()).toBeVisible();
});

test('skipping the class allows it', async ({ page }) => {
  await setup(page, { reply: 'Over discussion.', blocks: [{ title: 'Physics reading', subject: 'Physics 5A', date: TOMORROW, start: '16:30', end: '17:30' }] });
  await ask(page, "i'm skipping discussion tomorrow, read then");
  await expect(page.getByRole('log')).not.toContainText("Couldn't place");
});

// Changed 2026-10-21: work that didn't fit its window ran on past it that day.
// Changed again 2026-11-30: "before the discussion" is a deadline. HW10 ran on
// to 7–9 PM, after the discussion it was needed for. A bare clock bound
// ("before 9") still runs on (ai-make-room.spec.ts); a class the student
// names comes back as a question with what is open instead.
test('when it doesn\'t fit before the class the student named, it asks instead of going after it', async ({ page }) => {
  await setup(page, { reply: 'Trying.', blocks: [{ title: 'Long essay', subject: 'Physics 5A', date: TOMORROW, minutes: 240, after: '13:00', before: '16:00' }] });
  await ask(page, 'essay tomorrow afternoon before discussion');
  const log = page.getByRole('log');
  await expect(log).toContainText('Trying.');
  await expect(log).toContainText(/there isn't 240 min open/);
  await expect(page.getByText(/Didn't fit before 4:00 PM/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Accept', exact: true })).toHaveCount(0);
});

// The reported Monday: CS lecture ends 1 PM, Math discussion 2–3 PM, Physics discussion at 4 PM.
const math = [{ id: 'math', summary: 'MATH 53 Discussion', start: { dateTime: at(1, '14:00') }, end: { dateTime: at(1, '14:59') }, source: { connectionId: 'c', calendarId: 'k' } }];

test('a task too long for one gap is offered split, for Accept, instead of refused', async ({ page }) => {
  const state = await setup(page, { reply: 'Trying.', changes: [{ action: 'move', id: 's-hw', date: TOMORROW, minutes: 76, after: '13:00', before: '16:00' }] }, math);
  await ask(page, 'homework tomorrow afternoon before discussion');
  const log = page.getByRole('log');
  await expect(log).toContainText("doesn't fit in one open slot, so it is split across your gaps");
  await expect(log).not.toContainText("Couldn't place");
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.filter(s => s.todo_id === 't-hw').length).toBe(2);
});

test('"in the gaps" splits one task across them, and Accept saves both sessions', async ({ page }) => {
  const state = await setup(page, { reply: 'Split across your gaps.', changes: [{ action: 'move', id: 's-hw', date: TOMORROW, minutes: 76, after: '13:00', before: '16:00', split: true }] }, math);
  await ask(page, 'do the homework in the gaps between classes before discussion');
  const log = page.getByRole('log');
  await expect(log).not.toContainText("Couldn't place");
  // The card says where it goes (the reply no longer lists times, 2026-11-16).
  await expect(page.getByText(/In 2 pieces: also 3:00 PM–3:30 PM/)).toBeVisible();
  // Changed on purpose 2026-11-30: splitting is the app's call from the
  // student's words ("in the gaps"), so the prompt no longer offers "split".
  expect(state.prompt).not.toContain('"split"');
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.filter(s => s.todo_id === 't-hw').length).toBe(2);
  const sessions = state.db.todo_sessions.filter(s => s.todo_id === 't-hw').map(s => [s.start_time, s.end_time]).sort();
  // No piece under the 30-minute minimum: 46 + 30, not 60 + a 16-minute scrap.
  expect(sessions).toEqual([[at(1, '13:00'), at(1, '13:46')], [at(1, '15:00'), at(1, '15:30')]]);
  expect(state.db.todos.filter(t => t.text === 'Physics HW 4')).toHaveLength(1);   // one task, two sessions
});

test('"in the gaps" splits even when Soma forgets to ask for it', async ({ page }) => {
  // What the model actually sent: one 120-minute block, no split.
  const state = await setup(page, { reply: 'Monday afternoon.', changes: [{ action: 'move', id: 's-hw', date: TOMORROW, minutes: 120, after: '12:59', before: '16:00' }] }, math);
  await ask(page, 'do the physics homework in the gaps between classes before the discussion on Monday');
  await expect(page.getByRole('log')).not.toContainText("Couldn't place");
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.filter(s => s.todo_id === 't-hw').length).toBe(2);
  const sessions = state.db.todo_sessions.filter(s => s.todo_id === 't-hw').map(s => [s.start_time, s.end_time]).sort();
  expect(sessions).toEqual([[at(1, '13:00'), at(1, '14:00')], [at(1, '15:00'), at(1, '16:00')]]);
});

// Reported at 11:41 AM: "from now until 1" was read as until 1 AM.
test('"until 1" in the morning means 1 PM, as a bound and as a stated time', async ({ page }) => {
  const late = new Date(); late.setHours(11, 41, 0, 0);
  const TODAY = key(offset(0));
  // A bound the model gives as 01:00.
  const state = await setup(page, { reply: 'Until 1.', blocks: [{ title: 'Physics reading 4.7–4.9', subject: 'Physics 5A', date: TODAY, minutes: 60, before: '01:00' }] }, [], late);
  await ask(page, 'the physics reading from now until 1');
  await expect(page.getByRole('log')).not.toContainText('1:00 AM');
  await expect(page.getByRole('log')).not.toContainText("Couldn't place");
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.length).toBe(2);
  const [start, end] = saved(state.db, 'Physics reading 4.7–4.9');
  expect(new Date(String(end)) <= new Date(at(0, '13:00'))).toBe(true);
  expect(new Date(String(start)) >= new Date(at(0, '11:41'))).toBe(true);
});

test('stated "11:45 until 01:00" in the morning ends at 1 PM', async ({ page }) => {
  const late = new Date(); late.setHours(11, 41, 0, 0);
  const TODAY = key(offset(0));
  const state = await setup(page, { reply: 'Now until 1.', blocks: [{ title: 'Physics reading 4.7–4.9', subject: 'Physics 5A', date: TODAY, start: '11:45', end: '01:00' }] }, [], late);
  await ask(page, 'from now until 1');
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.length).toBe(2);
  // "From now" is 11:41, the time the student sent it.
  expect(saved(state.db, 'Physics reading 4.7–4.9')).toEqual([at(0, '11:41'), at(0, '13:00')]);
});

test('"I skipped the discussion" still counts on the next message', async ({ page }) => {
  await setup(page, { reply: 'Over discussion.', blocks: [{ title: 'Physics reading', subject: 'Physics 5A', date: TOMORROW, start: '16:30', end: '17:30' }] });
  await ask(page, "i'm skipping physics discussion tomorrow");
  await expect(page.getByRole('log')).toContainText('Over discussion.');
  await ask(page, 'ok put the reading then');
  await expect(page.getByRole('log')).not.toContainText('on your calendar');
});

test('a range that already reads forwards is left alone ("after 11:40, before 12:52")', async ({ page }) => {
  const eleven = new Date(); eleven.setHours(11, 0, 0, 0);
  const TODAY = key(offset(0));
  const state = await setup(page, { reply: 'Late morning.', blocks: [{ title: 'Physics reading 4.6–4.9', subject: 'Physics 5A', date: TODAY, minutes: 30, after: '11:40', before: '12:52' }] }, [], eleven);
  await ask(page, 'reading between 11:40 and 12:52');
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.length).toBe(2);
  expect(saved(state.db, 'Physics reading 4.6–4.9')).toEqual([at(0, '11:40'), at(0, '12:10')]);
});

// Reported: "fill the rest of my time from now until 10 with physics homework"
// at 9 PM, with gym 9–10 PM, just said it didn't fit.
test('tonight with no room, it asks: the hour after gym, or the first full slot', async ({ page }) => {
  const nine = new Date(); nine.setHours(21, 0, 0, 0);
  const TODAY = key(offset(0));
  const gym = [{ id: 'gym', summary: 'gym', start: { dateTime: at(0, '21:00') }, end: { dateTime: at(0, '21:59') }, source: { connectionId: 'c', calendarId: 'k' } }];
  await setup(page, { reply: 'Filling tonight.', blocks: [{ title: 'Physics HW 4', subject: 'Physics 5A', date: TODAY, minutes: 105, after: '21:00', before: '23:00' }] }, gym, nine);
  await ask(page, 'fill the rest of my time from now until 10 for physics homework');
  const log = page.getByRole('log');
  await expect(log).toContainText("there isn't 105 min open");
  await expect(log).toContainText('10:00 PM–11:00 PM (60 min)');
  await expect(log).toContainText('the first open 105-minute slot');
  await expect(log).toContainText('Which do you want?');
});

// ── The reported evening and Tuesday ─────────────────────────────────────
// "Start a block from now until 11 pm" at 9:57 PM, with "Study with Dojin"
// 10–11 PM on the calendar: Soma sent a 63-minute length instead of times.
test('"from now until 11" goes exactly there, even over a calendar event', async ({ page }) => {
  const late = new Date(); late.setHours(21, 57, 0, 0);
  const TODAY = key(offset(0));
  const dojin = [{ id: 'dojin', summary: 'Study with Dojin', start: { dateTime: at(0, '22:00') }, end: { dateTime: at(0, '23:00') }, source: { connectionId: 'c', calendarId: 'k' } }];
  const state = await setup(page, { reply: 'Until 11.', blocks: [{ title: 'Physics HW 4 tonight', subject: 'Physics 5A', date: TODAY, minutes: 63, after: '21:57', before: '23:00' }] }, dojin, late);
  await ask(page, 'just start a block from now until 11 pm today');
  await expect(page.getByRole('log')).not.toContainText('Needs your call');
  await expect(page.getByText(/Overlaps Study with Dojin/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.length).toBe(2);
  expect(saved(state.db, 'Physics HW 4 tonight')).toEqual([at(0, '21:57'), at(0, '23:00')]);
});

// "Every single gap after the lecture and office hour until the quiz; it can
// overlap the flower arrangement thing."
test('fill uses every gap in the window, and overlapOk lets named events be overlapped', async ({ page }) => {
  const tue = [
    { id: 'oh', summary: 'Physics 5A OH', start: { dateTime: at(1, '13:30') }, end: { dateTime: at(1, '14:30') }, source: { connectionId: 'c', calendarId: 'k' } },
    { id: 'flower', summary: 'Japanese Flower Arrangement Demonstration & Workshop', start: { dateTime: at(1, '14:30') }, end: { dateTime: at(1, '16:00') }, source: { connectionId: 'c', calendarId: 'k' } },
    { id: 'quiz', summary: 'CS 61A Quiz 3 - Recursion', start: { dateTime: at(1, '15:05') }, end: { dateTime: at(1, '15:15') }, source: { connectionId: 'c', calendarId: 'k' } },
  ];
  const state = await setup(page, { reply: 'Every gap.', changes: [{ action: 'move', id: 's-hw', date: TOMORROW, after: '11:00', before: '15:05', fill: true, overlapOk: ['Japanese Flower Arrangement'] }] }, tue);
  await ask(page, 'every single gap after the lecture and office hour until the quiz, it can overlap the flower thing');
  await expect(page.getByRole('log')).not.toContainText('Needs your call');
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.filter(s => s.todo_id === 't-hw').length).toBe(2);
  const sessions = state.db.todo_sessions.filter(s => s.todo_id === 't-hw').map(s => [s.start_time, s.end_time]).sort();
  // 11:00 after the lecture until OH, then after OH until the quiz, over the workshop.
  expect(sessions).toEqual([[at(1, '11:00'), at(1, '13:30')], [at(1, '14:30'), at(1, '15:05')]]);
});

// The stuck "Delete Quiz 3 (was 8–9 PM)" card: a delete suggested before the
// block was moved must not delete the moved block.
test('accepting a move retires the other suggestions for that block', async ({ page }) => {
  let n = 0;
  const state = await setup(page, {} as never);
  await page.unroute('**/api/chat');
  await page.route('**/api/chat', route => triaged(route) ? undefined : route.fulfill({ json: { content: [{ text: JSON.stringify(++n === 1
    ? { reply: 'Delete it?', changes: [{ action: 'remove', id: 's-hw' }] }
    : { reply: 'Moved.', changes: [{ action: 'move', id: 's-hw', date: TOMORROW, start: '12:00', end: '13:00' }] }) }] } }));
  await ask(page, 'delete the homework');
  await expect(page.getByRole('log')).toContainText('Delete it?');
  await ask(page, 'actually move it to noon');
  await expect(page.getByRole('log')).toContainText('Suggested: move.');
  await expect(page.getByRole('button', { name: /^Accept all/ })).toBeVisible();
  await page.getByRole('button', { name: /^Accept all/ }).click();
  await expect(page.getByRole('button', { name: /^Accept/ })).toHaveCount(0);
  // Moved, not deleted.
  expect(state.db.todo_sessions.find(s => s.id === 's-hw')!.start_time).toBe(at(1, '12:00'));
  expect(state.db.todos.some(t => t.id === 't-hw')).toBe(true);
});

test('a suggestion made before its block changed is refused with the reason', async ({ page }) => {
  const state = await setup(page, { reply: 'Delete it?', changes: [{ action: 'remove', id: 's-hw' }] });
  await ask(page, 'delete the homework');
  await expect(page.getByRole('log')).toContainText('Delete it?');
  // The block moves elsewhere (another tab, the editor) before Accept.
  state.db.todo_sessions.find(s => s.id === 's-hw')!.start_time = at(1, '18:00');
  state.db.todo_sessions.find(s => s.id === 's-hw')!.end_time = at(1, '19:00');
  await page.getByRole('button', { name: /^Accept all/ }).click();
  await expect(page.getByRole('alert').first()).toContainText('"Physics HW 4" has changed since Soma suggested this');
  expect(state.db.todos.some(t => t.id === 't-hw')).toBe(true);
});

// Reported at 11:23 PM: "schedule physics hw 4: KK -4 from now until 12:30 am".
// Soma sent "60 minutes after 11:23, before 00:30", and study hours end at 11.
test('the times typed in the message win over Soma\'s arithmetic and study hours', async ({ page }) => {
  const late = new Date(); late.setHours(23, 23, 0, 0);
  const TODAY = key(offset(0));
  const state = await setup(page, { reply: 'Until 12:30.', blocks: [{ title: 'Physics HW 4 tonight', subject: 'Physics 5A', date: TODAY, minutes: 60, after: '23:23', before: '00:30' }] }, [], late);
  await ask(page, 'schedule physics hw 4: KK -4 from now until 12:30 am');
  await expect(page.getByRole('log')).not.toContainText('Needs your call');
  await expect(page.getByText(/Past your usual study hours/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.length).toBe(2);
  expect(saved(state.db, 'Physics HW 4 tonight')).toEqual([at(0, '23:23'), at(1, '00:30')]);
});

test('a time Soma picks on its own still keeps to study hours', async ({ page }) => {
  const TODAY = key(offset(0));
  await setup(page, { reply: 'Early.', blocks: [{ title: 'Dawn review', subject: 'Physics 5A', date: key(offset(1)), start: '06:00', end: '07:00' }] });
  void TODAY;
  await ask(page, 'plan an early review tomorrow');
  await expect(page.getByRole('log')).toContainText('outside your study hours');
});

// ── Splitting only when nothing fits (smallest piece in Settings, default 30) ──
const problemSet = (extra: Record<string, unknown> = {}) => ({ reply: 'Problem set tomorrow.', blocks: [{ title: 'Problem set 5', subject: 'Physics 5A', date: TOMORROW, minutes: 180, after: '11:00', ...extra }] });
const sessionsOf = (db: Record<string, Row[]>, title: string) => {
  const todo = db.todos.find(t => t.text === title);
  if (!todo) return [];   // not saved yet
  return db.todo_sessions.filter(x => x.todo_id === todo.id).map(x => [x.start_time, x.end_time]).sort();
};

test('long work that fits in one slot stays in one piece', async ({ page }) => {
  const state = await setup(page, problemSet());
  await ask(page, 'plan problem set 5 tomorrow, 3 hours');
  await expect(page.getByRole('log')).not.toContainText('pieces');
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => sessionsOf(state.db, 'Problem set 5').length).toBe(1);
  expect(sessionsOf(state.db, 'Problem set 5')).toEqual([[at(1, '11:00'), at(1, '14:00')]]);
  expect(state.prompt).toContain('"smallestPiece":"30 min"');
});

// Changed 2026-11-30: before the discussion is a deadline, so it isn't put
// after it; it still never splits into a scrap under the smallest piece.
test('with a larger smallest piece, a split that would leave a scrap is not made; it asks', async ({ page }) => {
  // 76 minutes across two 60-minute gaps can't be two pieces of at least 45.
  await setup(page, { reply: 'Trying.', changes: [{ action: 'move', id: 's-hw', date: TOMORROW, minutes: 76, after: '13:00', before: '16:00' }] }, math, undefined, { chunks: { min: 45 } });
  await ask(page, 'homework tomorrow afternoon before discussion');
  await expect(page.getByRole('log')).toContainText('Trying.');
  await expect(page.getByRole('log')).toContainText(/there isn't 76 min open/);
  await expect(page.getByText(/In \d pieces/)).toHaveCount(0);
  await expect(page.getByText(/Didn't fit before 4:00 PM/)).toHaveCount(0);
});

// Reported 2026-10-06 at 12:45 AM: "start the plan now, I'm not sleeping until
// I'm done with everything." Study hours (10 AM–11 PM) pushed the work to the
// next morning, then refused "from NOW". Study hours can now be turned off.
test('with study hours off, "from now" work runs through the night back to back', async ({ page }) => {
  const TODAY = key(offset(0));
  const night = new Date(); night.setHours(0, 45, 0, 0);
  const state = await setup(page, { reply: 'Physics, then math.', blocks: [
    { title: 'Physics HW 5 tonight', subject: 'Physics 5A', date: TODAY, minutes: 160, after: 'now' },
    { title: 'Math homework tonight', subject: 'Physics 5A', date: TODAY, minutes: 180, after: 'now' },
  ] }, [], night, { studyWindow: { start: '10:00', end: '23:00', off: true } });
  await ask(page, "start the plan now, im not sleeping until im done with everything");
  await expect(page.getByRole('log')).not.toContainText("Couldn't place");
  await expect(page.getByRole('log')).not.toContainText('Needs your call');
  await page.getByRole('button', { name: /^Accept all/ }).click();
  await expect.poll(() => state.db.todo_sessions.length).toBe(3);
  expect(state.prompt).toContain('"studyHours":"off"');
  // From the next quarter hour, then straight on: no waiting for 10 AM.
  expect(saved(state.db, 'Physics HW 5 tonight')).toEqual([at(0, '01:00'), at(0, '03:40')]);
  expect(saved(state.db, 'Math homework tonight')).toEqual([at(0, '03:40'), at(0, '06:40')]);
});

test('with study hours on, a start at this minute is "now" and goes there anyway', async ({ page }) => {
  const TODAY = key(offset(0));
  const night = new Date(); night.setHours(0, 45, 0, 0);
  const state = await setup(page, { reply: 'Starting now.', blocks: [{ title: 'Physics HW 5 tonight', subject: 'Physics 5A', date: TODAY, start: '00:45', end: '03:25' }] }, [], night, { studyWindow: { start: '10:00', end: '23:00' } });
  await ask(page, 'no FROm NOW. until im done with everything.');
  await expect(page.getByRole('log')).not.toContainText('outside your study hours');
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.length).toBe(2);
  expect(saved(state.db, 'Physics HW 5 tonight')).toEqual([at(0, '00:45'), at(0, '03:25')]);
});

test('with study hours off, open time runs across midnight in one piece', async ({ page }) => {
  const TODAY = key(offset(0));
  const evening = new Date(); evening.setHours(22, 0, 0, 0);
  const state = await setup(page, { reply: 'Late one.', blocks: [{ title: 'Late physics', subject: 'Physics 5A', date: TODAY, minutes: 240, after: 'now' }] }, [], evening, { studyWindow: { start: '10:00', end: '23:00', off: true } });
  await ask(page, 'four hours of physics from now');
  await expect(page.getByRole('log')).not.toContainText('split');
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => state.db.todo_sessions.length).toBe(2);
  // Open time starts at the next quarter hour after now.
  expect(saved(state.db, 'Late physics')).toEqual([at(0, '22:15'), at(1, '02:15')]);
});

// ── 2026-11-30, the reported Monday: "i need to do the physics homework for
// about 2-3 hours … before the physics 5a discussion". HW10 went 12–1 and
// 7–9 PM (after the discussion), while Quiz 8, due at 11:59 PM, kept the
// afternoon. Now the discussion is a deadline the app reads from the
// student's words, and work due later (the quiz) moves to make room. ──
async function hw10Day(page: Page, minutes: number) {
  const DAY2 = key(offset(2));
  const state = await setup(page, { reply: 'HW10 before discussion.', blocks: [{ title: 'Physics 5A: HW10', subject: 'Physics 5A', date: TOMORROW, minutes }] }, math, undefined, { studyWindow: { start: '11:00', end: '23:00' } });
  state.db.todos.push(
    { id: 't-hw10', user_id: account.id, text: 'Physics 5A: HW10', subject_id: 'phys', status: 'nothing', date: TOMORROW, due_date: DAY2, kind: 'homework', auto_schedule: false },
    { id: 't-quiz', user_id: account.id, text: 'Quiz 8: SQL', subject_id: 'phys', status: 'nothing', date: TOMORROW, due_date: TOMORROW, kind: 'quiz', auto_schedule: false },
  );
  state.db.todo_sessions.push(
    { id: 's-q1', user_id: account.id, todo_id: 't-quiz', date: TOMORROW, start_time: at(1, '11:00'), end_time: at(1, '12:30') },
    { id: 's-q2', user_id: account.id, todo_id: 't-quiz', date: TOMORROW, start_time: at(1, '15:00'), end_time: at(1, '15:50') },
  );
  await page.reload();
  await page.getByLabel('Next seven days').getByRole('button').nth(1).click();
  await expect(page.getByText('Quiz 8: SQL').first()).toBeVisible();
  return state;
}

test('"before the physics discussion" is a deadline: HW10 goes before it and the later-due quiz moves', async ({ page }) => {
  const state = await hw10Day(page, 180);
  await ask(page, 'i need to do the physics homework for about 3 hours before the physics 5a discussion tomorrow');
  await expect(page.getByText(/Done before Physics 5A Discussion \(4:00 PM\)/).first()).toBeVisible();
  await page.getByRole('button', { name: /^Accept all/ }).click();
  await expect.poll(() => state.db.todo_sessions.filter(x => x.todo_id === 't-hw10').length).toBeGreaterThan(0);
  const hw = state.db.todo_sessions.filter(x => x.todo_id === 't-hw10');
  // Every piece ends by 4 PM, and none is shorter than 30 minutes.
  for (const x of hw) {
    expect(+new Date(String(x.end_time))).toBeLessThanOrEqual(+new Date(at(1, '16:00')));
    expect(+new Date(String(x.end_time)) - +new Date(String(x.start_time))).toBeGreaterThanOrEqual(30 * 60000);
  }
  expect(hw.reduce((n, x) => n + (+new Date(String(x.end_time)) - +new Date(String(x.start_time))) / 60000, 0)).toBe(180);
  // The quiz moved out of the way, still before it's due (tomorrow 11:59 PM).
  const q1 = state.db.todo_sessions.find(x => x.id === 's-q1')!;
  expect(String(q1.start_time)).not.toBe(at(1, '11:00'));
  expect(+new Date(String(q1.end_time))).toBeLessThanOrEqual(+new Date(at(1, '23:59')));
});

test('when even moving other work can\'t fit it before the discussion, it asks and puts nothing after it', async ({ page }) => {
  await hw10Day(page, 300);
  await ask(page, 'i need to do the physics homework for about 5 hours before the physics 5a discussion tomorrow');
  const log = page.getByRole('log');
  await expect(log).toContainText('HW10 before discussion.');
  await expect(log).toContainText(/there isn't 300 min open/);
  await expect(page.getByRole('button', { name: 'Accept', exact: true })).toHaveCount(0);
});
