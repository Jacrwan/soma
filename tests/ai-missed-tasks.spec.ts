import { test, expect, type Page } from '@playwright/test';
import { triaged } from './triage';

// Reported 2026-12-04: "before the physics reading, i need to review the cs
// lectures i missed ... also can you split the physics reading to two
// sessions - 13 and 14?" The "Review: CS 61A lecture from …" tasks and
// "Physics reading: 13, 14" had all been missed on Wednesday. Soma had no id
// for any of them (taskBlocks skips tasks that have a block; lastWeek gave
// ids only to yesterday's), so it made "CS 61A: review lecture video 1–3" and
// two new reading tasks, and the originals stayed on the list.

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const at = (d: string, t: string) => new Date(`${d}T${t}:00`).toISOString();
const TODAY = '2026-12-04', WED = '2026-12-02';
type Row = Record<string, unknown>;

function rows() {
  const subjects = [
    { id: 'cs', name: 'CS 61A', color: '#66bb6a' },
    { id: 'phys', name: 'PHYSICS 5A', color: '#ab47bc' },
    { id: 'math', name: 'MATH 53', color: '#42a5f5' },
  ].map(s => ({ ...s, user_id: account.id, archived: false }));
  const todos: Row[] = [
    { id: 't-r1', text: 'Review: CS 61A lecture from Mon 11-02', subject_id: 'cs', status: 'nothing', date: WED },
    { id: 't-r2', text: 'Review: CS 61A lecture from Mon 11-09', subject_id: 'cs', status: 'nothing', date: WED },
    { id: 't-r3', text: 'Review: CS 61A lecture from Fri 11-13', subject_id: 'cs', status: 'nothing', date: WED },
    // Worked on (time logged): unfinished, not missed.
    { id: 't-worked', text: 'Review: CS 61A lecture from Mon 11-16', subject_id: 'cs', status: 'nothing', date: WED },
    // Checked off: not open at all.
    { id: 't-done', text: 'Review: CS 61A lecture from Wed 11-18', subject_id: 'cs', status: 'done', date: WED },
    { id: 't-phys', text: 'Physics reading: 13, 14 Special Relativity', subject_id: 'phys', status: 'nothing', date: WED },
    // Twenty-two dated tasks sort ahead of every undated review.
    ...Array.from({ length: 22 }, (_, i) => ({ id: `t-m${i}`, text: `Math 53 worksheet ${i + 1}`, subject_id: 'math', status: 'nothing', date: '', due_date: `2026-12-${String(10 + (i % 15)).padStart(2, '0')}` })),
  ].map(t => ({ ...t, user_id: account.id, estimated_minutes: 60 }));
  const todo_sessions: Row[] = [
    { id: 's-r1', todo_id: 't-r1', start: '09:00', end: '10:00' },
    { id: 's-r2', todo_id: 't-r2', start: '10:00', end: '11:00' },
    { id: 's-r3', todo_id: 't-r3', start: '11:00', end: '12:00' },
    { id: 's-worked', todo_id: 't-worked', start: '12:00', end: '13:00' },
    { id: 's-done', todo_id: 't-done', start: '13:00', end: '14:00' },
    { id: 's-phys', todo_id: 't-phys', start: '15:00', end: '17:00' },
  ].map(({ start, end, ...s }) => ({ ...s, user_id: account.id, date: WED, start_time: at(WED, start as string), end_time: at(WED, end as string) }));
  const timer_sessions: Row[] = [
    { id: 'h1', subject_id: 'cs', task_text: 'Review: CS 61A lecture from Mon 11-16', duration_seconds: 40 * 60, date: WED, start_time: at(WED, '12:05'), end_time: at(WED, '12:45') },
  ].map(h => ({ ...h, user_id: account.id }));
  return { subjects, todos, todo_sessions, timer_sessions };
}

type Ctx = { tasks: Record<string, string[]>; lastWeek: Record<string, string[]>; days: { d: string; w: string; h?: string }[]; free: Record<string, string[]> };
async function setup(page: Page, reply: (ctx: Ctx) => unknown, schedule?: unknown, clock = '13:00', edit?: (db: Record<string, Row[]>) => void) {
  const db: Record<string, Row[]> = rows();
  edit?.(db);
  const state = { db, prompt: '' };
  await page.clock.install({ time: new Date(`${TODAY}T${clock}:00`) });
  await page.addInitScript(([a, sched]) => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 30 * 86400, expires_in: 30 * 86400, user: a }));
    localStorage.setItem('soma_settings', JSON.stringify({ theme: 'light', studyWindow: { start: '08:00', end: '23:30' }, ...(sched ? { schedule: sched } : {}) }));
  }, [account, schedule] as const);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, theme: 'light' } } });
    const list = db[table];
    if (req.method() === 'POST' && list) {
      const b = req.postDataJSON();
      for (const r of (Array.isArray(b) ? b : [b]) as Row[]) { const i = list.findIndex(x => x.id === r.id); if (i < 0) list.push(r); else list[i] = { ...list[i], ...r }; }
      return route.fulfill({ json: null });
    }
    if (req.method() === 'DELETE' && list) { const id = url.searchParams.get('id')?.slice(3); db[table] = list.filter(r => r.id !== id); return route.fulfill({ json: [{ id }] }); }
    if (req.method() === 'PATCH' && list) {
      const b = req.postDataJSON() as Row;
      for (const r of list) if ([...url.searchParams].every(([k, v]) => !v.startsWith('eq.') || String(r[k]) === v.slice(3))) Object.assign(r, b);
      return route.fulfill({ json: null });
    }
    if (req.method() !== 'GET') return route.fulfill({ json: null });
    let out = list ?? [];
    for (const k of ['id', 'todo_id']) { const f = url.searchParams.get(k); if (f?.startsWith('eq.')) out = out.filter(r => String(r[k]) === f.slice(3)); }
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? out[0] ?? null : out });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/memory', r => r.fulfill({ json: { revision: 0, enabled: true, entries: [] } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  await page.route('**/api/chat', route => { if (triaged(route)) return;
    const body = route.request().postDataJSON();
    state.prompt = `${body.systemPrompt}\n${body.context ?? ''}`;
    const ctx = JSON.parse(state.prompt.match(/CONTEXT[^:]*: (\{[^\n]*\})/)![1]);
    return route.fulfill({ json: { content: [{ text: JSON.stringify(reply(ctx)) }] } });
  });
  await page.goto('/dashboard');
  await expect(page.getByLabel('What do you need to work on?')).toBeVisible();
  return state;
}
async function ask(page: Page, text: string) {
  await page.getByLabel('What do you need to work on?').fill(text);
  await page.getByRole('button', { name: 'Send to Soma' }).click();
}
const MESSAGE = 'before the physics reading, i need to review the cs lectures i missed. also can you split the physics reading to two sessions - 13 and 14?';
/** The id Soma was given for a task, from its line under tasks. */
const idOf = (ctx: Ctx, title: string) => Object.values(ctx.tasks).flat().find(l => l.includes(` ${title}`))?.split(' ')[0];

test('missed tasks are listed under tasks with an id, and a course the student names is not cut', async ({ page }) => {
  let seen: Ctx | undefined;
  await setup(page, ctx => { seen = ctx; return { reply: 'Noted.' }; });
  await ask(page, MESSAGE);
  await expect(page.getByRole('log')).toContainText('Noted.');
  const cs = seen!.tasks['CS 61A'];
  for (const date of ['Mon 11-02', 'Mon 11-09', 'Fri 11-13']) expect(cs.some(l => new RegExp(`^b[0-9a-z]{6} Review: CS 61A lecture from ${date} · missed Wed 2026-12-02$`).test(l))).toBe(true);
  // Time logged on it: unfinished, asked about under unchecked, not "missed". Checked off: gone.
  expect(cs.some(l => l.includes('11-16'))).toBe(false);
  expect(cs.some(l => l.includes('11-18'))).toBe(false);
  expect(seen!.tasks['PHYSICS 5A'].some(l => /^b[0-9a-z]{6} Physics reading: 13, 14 Special Relativity · missed Wed 2026-12-02$/.test(l))).toBe(true);
});

test('scheduling a missed task by its id moves that block; no new task is made', async ({ page }) => {
  const state = await setup(page, ctx => ({ reply: "I'll put the 11-02 review first.", changes: [{ action: 'move', id: idOf(ctx, 'Review: CS 61A lecture from Mon 11-02'), minutes: 50, after: '14:00' }] }));
  await ask(page, MESSAGE);
  await expect(page.getByText(/Moves from/).first()).toBeVisible();
  await page.getByRole('button', { name: /Accept all \(1\)/ }).click();
  await expect(page.getByRole('button', { name: /Accept all/ })).toHaveCount(0);
  const r1 = state.db.todo_sessions.find(s => s.id === 's-r1')!;
  expect(new Date(String(r1.start_time)).toDateString()).toBe(new Date(`${TODAY}T12:00:00`).toDateString());
  expect(state.db.todos.filter(t => String(t.text).startsWith('Review: CS 61A')).length).toBe(5);
});

test('a new block that repeats a missed task is that task moved, not a copy', async ({ page }) => {
  const state = await setup(page, () => ({ reply: "I'll do the reading at 4.", blocks: [{ title: 'Physics reading: 13, 14 Special Relativity', subject: 'PHYSICS 5A', minutes: 120, after: '16:00' }] }));
  await ask(page, 'do the physics reading at 4');
  await expect(page.getByText(/Moves from/).first()).toBeVisible();
  await page.getByRole('button', { name: /Accept all \(1\)/ }).click();
  await expect(page.getByRole('button', { name: /Accept all/ })).toHaveCount(0);
  expect(state.db.todos.filter(t => String(t.text).startsWith('Physics reading')).length).toBe(1);
  expect(new Date(String(state.db.todo_sessions.find(s => s.id === 's-phys')!.start_time)).toDateString()).toBe(new Date(`${TODAY}T12:00:00`).toDateString());
});

test('splitting a missed task renames it into the first part; the original does not stay', async ({ page }) => {
  const state = await setup(page, ctx => ({ reply: "I'll split the reading.", changes: [{ action: 'update', id: idOf(ctx, 'Physics reading: 13, 14 Special Relativity'), title: 'Physics reading: 13 Special Relativity', minutes: 60, after: '15:00' }], blocks: [{ title: 'Physics reading: 14 Special Relativity', subject: 'PHYSICS 5A', minutes: 60, after: '17:00' }] }));
  await ask(page, MESSAGE);
  await page.getByRole('button', { name: /Accept all \(2\)/ }).click();
  await expect(page.getByRole('button', { name: /Accept all/ })).toHaveCount(0);
  const reading = state.db.todos.filter(t => String(t.text).startsWith('Physics reading')).map(t => t.text).sort();
  expect(reading).toEqual(['Physics reading: 13 Special Relativity', 'Physics reading: 14 Special Relativity']);
});

test('Soma is told to reuse existing tasks, split in place, and keep "X before Y" in order', async ({ page }) => {
  const state = await setup(page, () => ({ reply: 'Noted.' }));
  await ask(page, MESSAGE);
  await expect(page.getByRole('log')).toContainText('Noted.');
  expect(state.prompt).toContain('never make new blocks with made-up titles');
  expect(state.prompt).toContain('take the oldest, name them in the reply, and ask in one short line whether those are the right ones');
  expect(state.prompt).toContain('SPLITTING:');
  expect(state.prompt).toContain('The original never stays beside the parts');
  expect(state.prompt).toContain('"X before Y"');
  expect(state.prompt).toContain('never the reading at its old time');
});

// Tried on 2026-12-04 after the fix above: Soma sent "Physics reading: 13" and
// "Physics reading: 14" as two new blocks, and the original stayed beside them.
test('two new parts of an open task split it: the first part is the original, renamed', async ({ page }) => {
  const state = await setup(page, () => ({ reply: "I'll split the reading.", blocks: [
    { title: 'Physics reading: 13 Special Relativity', subject: 'PHYSICS 5A', minutes: 60, after: '15:00' },
    { title: 'Physics reading: 14 Special Relativity', subject: 'PHYSICS 5A', minutes: 60, after: '16:00' },
  ] }));
  await ask(page, MESSAGE);
  await expect(page.getByText(/Renamed from "Physics reading: 13, 14 Special Relativity"/).first()).toBeVisible();
  await page.getByRole('button', { name: /Accept all \(2\)/ }).click();
  await expect(page.getByRole('button', { name: /Accept all/ })).toHaveCount(0);
  const reading = state.db.todos.filter(t => String(t.text).startsWith('Physics reading'));
  expect(reading.map(t => t.text).sort()).toEqual(['Physics reading: 13 Special Relativity', 'Physics reading: 14 Special Relativity']);
  // The original task, with its course and everything on it, is part 13.
  expect(reading.find(t => t.id === 't-phys')?.text).toBe('Physics reading: 13 Special Relativity');
});

// Same day: Friday's study hours end at 7 PM (Hours by day), and Soma put
// "Physics reading: 14" at 7–8 PM. It placed with the usual hours only.
test("Soma places work inside that day's own study hours", async ({ page }) => {
  const friday = { days: { '5': { start: '10:00', end: '19:00' } } };
  let seen: Ctx | undefined;
  // 6:30 PM: half an hour is left of Friday's hours (four by the usual ones).
  const state = await setup(page, ctx => { seen = ctx; return { reply: "I'll fit the reading in tonight.", blocks: [{ title: 'Physics reading: 14 Special Relativity', subject: 'PHYSICS 5A', minutes: 60 }] }; }, friday, '18:30');
  await ask(page, 'fit the physics reading in tonight');
  // Not 6:30–7:30 PM today: today is full, so it goes to Saturday morning.
  await expect(page.getByText('Proposal · Today is full')).toBeVisible();
  await expect(page.getByText('8:00 AM–9:00 AM')).toBeVisible();
  await expect(page.getByText(/6:30 PM–7:30 PM/)).toHaveCount(0);
  expect(seen!.days.find(d => d.d === TODAY)).toMatchObject({ w: 'Fri', h: '10:00–19:00' });
  expect(seen!.days.find(d => d.d === '2026-12-05')?.h).toBeUndefined();
  expect(seen!.free[TODAY].at(-1)).toMatch(/–19:00$/);
  expect(state.db.todos.some(t => t.text === 'Physics reading: 14 Special Relativity')).toBe(false);
});

// 2026-12-05: Soma pushed the two readings to Saturday in an order the student
// gave ("one more cs video before physics"), pinned them, then refused to move
// them back: "stays at 1:00 PM–2:00 PM: you put it there". Owner's rule: a
// block is pinned only when the student said when (a time or a day).
const pinnedKeysOf = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('soma_pinned_blocks') ?? 'null')?.keys ?? []) as string[]);
const readings = (db: Record<string, Row[]>) => {
  db.todos.push(
    { id: 't-13', user_id: account.id, text: 'Physics reading: 13 Special Relativity', subject_id: 'phys', status: 'nothing', date: TODAY, estimated_minutes: 60 },
    { id: 't-14', user_id: account.id, text: 'Physics reading: 14 Special Relativity', subject_id: 'phys', status: 'nothing', date: TODAY, estimated_minutes: 60 });
  db.todo_sessions.push(
    { id: 's-13', user_id: account.id, todo_id: 't-13', date: TODAY, start_time: at(TODAY, '16:00'), end_time: at(TODAY, '17:00'), pinned: true },
    { id: 's-14', user_id: account.id, todo_id: 't-14', date: TODAY, start_time: at(TODAY, '17:00'), end_time: at(TODAY, '18:00'), pinned: true });
};

test('an order the student gives does not pin; a day they name does', async ({ page }) => {
  let n = 0;
  await setup(page, ctx => (++n === 1
    ? { reply: "I'll do the 11-02 review, then the reading.", sequence: { anchor: '15:00', items: [idOf(ctx, 'Review: CS 61A lecture from Mon 11-02'), idOf(ctx, 'Physics reading: 13, 14 Special Relativity')] } }
    : { reply: "I'll move the 11-09 review to tomorrow.", changes: [{ action: 'move', id: idOf(ctx, 'Review: CS 61A lecture from Mon 11-09'), date: '2026-12-05', minutes: 60 }] }));
  await ask(page, 'one cs video before the physics reading');
  await page.getByRole('button', { name: /Accept all \(2\)/ }).click();
  await expect(page.getByRole('button', { name: /Accept all/ })).toHaveCount(0);
  expect((await pinnedKeysOf(page)).filter(k => k.startsWith('t-r1@') || k.startsWith('t-phys@'))).toEqual([]);
  await ask(page, 'move the cs 11-09 review to tomorrow');
  await page.getByRole('button', { name: /Accept all \(1\)/ }).click();
  await expect(page.getByRole('button', { name: /Accept all/ })).toHaveCount(0);
  // A named day is a boundary, not a pin (owner, 2026-12-05): kept to Saturday, any time that day.
  const keys = await pinnedKeysOf(page);
  expect(keys).toContain('t-r2@2026-12-05');
  expect(keys.filter(k => k.startsWith('t-r2@2026-12-05T'))).toEqual([]);
});

// "move them both to tomorrow ... it can shuffle around but only within that day" (owner, 2026-12-05).
const keptToday = async (page: Page) => page.addInitScript(id => localStorage.setItem('soma_pinned_blocks', JSON.stringify({ userId: id, keys: ['t-13@2026-12-04', 't-14@2026-12-04'] })), account.id);
const unpinned = (db: Record<string, Row[]>) => { readings(db); for (const s of db.todo_sessions) if (s.todo_id === 't-13' || s.todo_id === 't-14') s.pinned = false; };
const planId = (ctx: Ctx, part: string) => (ctx as unknown as { plan: Record<string, string[]> }).plan[TODAY].find(l => l.includes(part))!.split(' ')[0];

test('a block kept to a day moves within it, and Soma knows it is kept there', async ({ page }) => {
  let seen: Ctx | undefined;
  await keptToday(page);
  await setup(page, ctx => { seen = ctx; return { reply: "I'll push the readings to the evening.", changes: [
    { action: 'move', id: planId(ctx, 'reading: 13'), after: '19:00', minutes: 60 },
    { action: 'move', id: planId(ctx, 'reading: 14'), after: '20:00', minutes: 60 },
  ] }; }, undefined, '13:00', unpinned);
  await ask(page, 'clear my afternoon for math');
  await expect(page.getByRole('button', { name: /Accept all \(2\)/ })).toBeVisible();
  await expect(page.getByRole('log')).not.toContainText('stays on');
  const line13 = (seen as unknown as { plan: Record<string, string[]> }).plan[TODAY].find(l => l.includes('reading: 13'))!;
  expect(line13).toContain('kept to this day');
  expect(line13).not.toMatch(/ · pinned( |$)/);
});

test('a block kept to a day does not leave it unless the student asks for it', async ({ page }) => {
  await keptToday(page);
  await setup(page, ctx => ({ reply: "I'll free up today.", changes: [
    { action: 'move', id: planId(ctx, 'reading: 14'), date: '2026-12-05', after: '10:00', minutes: 60 },
  ] }), undefined, '13:00', unpinned);
  await ask(page, 'make some room for math this week');
  await expect(page.getByText(/Physics reading: 14 Special Relativity stays on Friday: you asked for that day\. It can move within the day; tell me to move it by name to change the day\./)).toBeVisible();
});

test('a block kept to a day leaves it when the student names it', async ({ page }) => {
  await keptToday(page);
  await setup(page, ctx => ({ reply: "I'll move reading 14 to tomorrow.", changes: [
    { action: 'move', id: planId(ctx, 'reading: 14'), date: '2026-12-05', after: '10:00', minutes: 60 },
  ] }), undefined, '13:00', unpinned);
  await ask(page, 'move the physics reading 14 to tomorrow');
  await expect(page.getByRole('button', { name: /Accept/ }).first()).toBeVisible();
  await expect(page.getByRole('log')).not.toContainText('stays on');
});

test('pinned blocks the student names by kind ("the two readings") still move', async ({ page }) => {
  let seen: Ctx | undefined;
  const state = await setup(page, ctx => { seen = ctx; return { reply: "I'll push both readings later.", changes: [
    { action: 'move', id: (ctx as unknown as { plan: Record<string, string[]> }).plan[TODAY].find(l => l.includes('reading: 13'))!.split(' ')[0], after: '19:00', minutes: 60 },
    { action: 'move', id: (ctx as unknown as { plan: Record<string, string[]> }).plan[TODAY].find(l => l.includes('reading: 14'))!.split(' ')[0], after: '20:00', minutes: 60 },
  ] }; }, undefined, '13:00', readings);
  await ask(page, 'push the two readings later');
  await expect(page.getByRole('button', { name: /Accept all \(2\)/ })).toBeVisible();
  await expect(page.getByRole('log')).not.toContainText("can't move it");
  // Soma is told they're pinned.
  expect((seen as unknown as { plan: Record<string, string[]> }).plan[TODAY].find(l => l.includes('reading: 13'))).toMatch(/ · pinned( |$)/);
  expect(state.db.todos.length).toBeGreaterThan(0);
});

test("a pinned block Soma would move as a side effect says it's pinned, plainly", async ({ page }) => {
  await setup(page, ctx => ({ reply: "I'll clear the afternoon.", changes: [
    { action: 'move', id: (ctx as unknown as { plan: Record<string, string[]> }).plan[TODAY].find(l => l.includes('reading: 13'))!.split(' ')[0], after: '19:00', minutes: 60 },
    { action: 'move', id: (ctx as unknown as { plan: Record<string, string[]> }).plan[TODAY].find(l => l.includes('reading: 14'))!.split(' ')[0], after: '20:00', minutes: 60 },
  ] }), undefined, '13:00', readings);
  await ask(page, 'clear my afternoon for math');
  await expect(page.getByText(/Physics reading: 13 Special Relativity is pinned at 4:00 PM–5:00 PM, so I can't move it\. Tap its pin to unpin it, or tell me to move it by name\./)).toBeVisible();
  await expect(page.getByText(/you put it there/)).toHaveCount(0);
});

test('"I\'m rolling back" with nothing sent is sent back once, then cut', async ({ page }) => {
  let n = 0;
  await setup(page, () => { n++; return { reply: "You're right, my mistake. I'm rolling back, removing that extra CS lecture." }; });
  await ask(page, 'can you go back to when i didnt have the extra cs lecture');
  await expect(page.getByRole('log')).toContainText("You're right, my mistake.");
  await expect(page.getByRole('log')).not.toContainText('rolling back');
  expect(n).toBe(2);
});

// 2026-12-05: "just move both its fine" after Soma said 14 runs past Friday's
// 7 PM: Soma kept 14 on Saturday. The student's word comes first.
test('"just move both, it\'s fine" after a study-hours warning goes past them', async ({ page }) => {
  const friday = { days: { '5': { start: '10:00', end: '19:00' } } };
  let n = 0;
  await setup(page, ctx => (++n === 1
    ? { reply: 'Only one fits before your study hours end at 7. Tell me how late you can go.' }
    : { reply: "I'll put both readings tonight.", changes: [
      { action: 'move', id: (ctx as unknown as { plan: Record<string, string[]> }).plan['2026-12-05'].find(l => l.includes('reading: 13'))!.split(' ')[0], date: TODAY, minutes: 60, after: '18:00' },
      { action: 'move', id: (ctx as unknown as { plan: Record<string, string[]> }).plan['2026-12-05'].find(l => l.includes('reading: 14'))!.split(' ')[0], date: TODAY, minutes: 60, after: '19:00' },
    ] }), friday, '17:30', db => {
    readings(db);
    // On Saturday now, where Soma had pushed them, not pinned.
    for (const s of db.todo_sessions) if (s.id === 's-13' || s.id === 's-14') Object.assign(s, { date: '2026-12-05', start_time: at('2026-12-05', s.id === 's-13' ? '13:00' : '14:00'), end_time: at('2026-12-05', s.id === 's-13' ? '14:00' : '15:00'), pinned: false });
  });
  await ask(page, 'move the two readings back to today');
  await expect(page.getByRole('log')).toContainText('Tell me how late you can go.');
  await ask(page, 'just move both its fine');
  await expect(page.getByRole('button', { name: /Accept all \(2\)/ })).toBeVisible();
  await expect(page.getByRole('log')).not.toContainText("Couldn't place");
  // Both tonight: 14 at 7–8 PM, past Friday's 7 PM, not pushed to another day.
  await expect(page.getByText('7:00 PM–8:00 PM').first()).toBeVisible();
  await expect(page.getByText(/full/)).toHaveCount(0);
});
