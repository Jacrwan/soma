import { test, expect, type Locator, type Page } from '@playwright/test';
import { buildFeed, readNews } from '../api/canvas-ical';
import { cleanLink, currentCourses, feedAnnouncements, feedAssignments, feedChanges, feedFrom, feedUndated, isExtraCourse, leftOut, type FeedLink } from '../src/lib/canvasFeed';
import { mergeDeepSync, normalizeSnapshot, recentChanges, undatedWork } from '../src/lib/canvasDeepSync';

/**
 * The Canvas calendar link (2026-12-29): a student pastes it in sign-up,
 * Settings or Deadlines, and their courses, work and week are there. The feeds
 * below are made up, in the exact format Canvas writes (canvas-lms:
 * CalendarEvent::IcalEvent#to_ics and AbstractAssignment#to_atom).
 */

type Row = Record<string, unknown>;
const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');
const day = (n: number) => { const d = new Date(Date.now() + n * DAY); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const stamp = (n: number, utc: string) => `${day(n).replace(/-/g, '')}T${utc}00Z`;
const HOST = 'bcourses.berkeley.edu';
const LINK = `https://${HOST}/feeds/calendars/user_MadeUpCode123.ics`;

const event = (o: { id: number; title: string; code: string; course: number; due: string; uid?: string }) => [
  'BEGIN:VEVENT', `DTSTAMP:20261201T000000Z`, `UID:event-${o.uid ?? `assignment-${o.id}`}`,
  o.due.includes('T') ? `DTSTART:${o.due}` : `DTSTART;VALUE=DATE;VALUE=DATE:${o.due.replace(/-/g, '')}`,
  'CLASS:PUBLIC', `SUMMARY:${o.title.replace(/,/g, '\\,')} [${o.code}]`,
  `URL:https://${HOST}/calendar?include_contexts=course_${o.course}&month=01&year=`, ` 2027#assignment_${o.id}`,
  'END:VEVENT'].join('\r\n');
const ics = (events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:icalendar-ruby', ...events, 'END:VCALENDAR', ''].join('\r\n');
const entry = (kind: 'assignments' | 'discussion_topics', o: { id: number; course: number; author: string; title: string; content: string; due?: string; published?: string }) => `<entry>
    <author><name>${o.author}</name></author>
    <content type="html">${o.content.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</content>
    <id>tag:canvas.instructure.com,2026-08-24:/${kind}/assignment_${o.id}_${o.due ?? 'none'}</id>
    <link href="http://${HOST}/courses/${o.course}/${kind}/${o.id}"/>
    <published>${o.published ?? '2026-08-24T23:21:53Z'}</published>
    <title>${o.title}</title>
  </entry>`;
const atom = (entries: string[]) => `<?xml version="1.0" encoding="UTF-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom">\n  <title>Student Feed</title>\n  ${entries.join('\n  ')}\n</feed>`;

const PHYS = 'Introductory Mechanics and Relativity (Fall 2026)', LIT = 'Learning about Translation: Fiction (Fall 2026)', PREP = 'Golden Bear Prep International FL26';
const calendar = () => ics([
  event({ id: 11, title: 'Homework 3: Kinematics', code: 'PHYSICS 5A-LEC-001', course: 101, due: day(3) }),
  event({ id: 12, title: 'Lab report, part 2', code: 'PHYSICS 5A-LEC-001', course: 101, due: stamp(5, '0600') }),
  event({ id: 13, title: 'Essay draft (Section 2)', code: 'COMLIT R1B', course: 102, due: stamp(6, '1930'), uid: 'assignment-override-900' }),
  event({ id: 14, title: 'Old homework', code: 'PHYSICS 5A-LEC-001', course: 101, due: day(-6) }),
  event({ id: 15, title: 'Module 4 quiz', code: 'GBPREP', course: 103, due: day(4) }),
  ['BEGIN:VEVENT', 'UID:event-calendar-event-77', `DTSTART:${stamp(2, '1800')}`, 'SUMMARY:Office hours [PHYSICS 5A-LEC-001]', `URL:https://${HOST}/calendar?include_contexts=course_101#calendar_event_77`, 'END:VEVENT'].join('\r\n'),
]);
const news = () => atom([
  entry('assignments', { id: 11, course: 101, author: PHYS, title: `Assignment, ${PHYS}: Homework 3: Kinematics`, content: 'Due: Jan 1 by 11:59pm<br/><p>Problems <b>1</b> to 9</p>', due: '2027-01-01-23-59' }),
  entry('assignments', { id: 13, course: 102, author: LIT, title: `Assignment, ${LIT}: Essay draft`, content: 'Due: Jan 4 by 11:30am<br/>', due: '2027-01-04-11-30' }),
  entry('assignments', { id: 15, course: 103, author: PREP, title: `Assignment, ${PREP}: Module 4 quiz`, content: 'Due: Jan 2 by 11:59pm<br/>', due: '2027-01-02-23-59' }),
  entry('assignments', { id: 16, course: 101, author: PHYS, title: `Assignment, ${PHYS}: Homework 10`, content: 'Due: <br/><p>Chapter 9</p>' }),
  entry('discussion_topics', { id: 71, course: 101, author: 'A. Teacher', title: `Announcement and ${PHYS}: Midterm room`, content: '<p>It is in &amp; around Room 4.</p>', published: new Date(Date.now() - 2 * 3_600_000).toISOString() }),
  entry('discussion_topics', { id: 72, course: 101, author: 'A. Student', title: `Discussion and ${PHYS}: Hello`, content: 'hi' }),
]);
const link: FeedLink = { url: LINK, connectedAt: new Date(Date.now() - 60_000).toISOString() };
const read = (cal = calendar(), atomText: string | null = news(), prev: ReturnType<typeof feedFrom> = null, now = new Date()) => feedFrom(JSON.parse(JSON.stringify(buildFeed(cal, atomText, HOST))), link, prev, now)!;

test('Canvas’s own ids, whole titles, and work due at 11:59 PM stays at 11:59 PM', () => {
  const f = buildFeed(calendar(), news(), HOST), by = new Map(f.assignments.map(a => [a.id, a]));
  expect([...by.keys()].sort()).toEqual([11, 12, 13, 14, 15, 16]);
  expect(by.get(11)).toMatchObject({ name: 'Homework 3: Kinematics', courseId: 101, dueAt: day(3), description: 'Problems 1 to 9', htmlUrl: `https://${HOST}/courses/101/assignments/11` });
  // A student's own due date comes with an override's id; the assignment's is in the URL.
  expect(by.get(13)).toMatchObject({ name: 'Essay draft', courseId: 102 });
  expect(by.get(16)).toMatchObject({ dueAt: null, description: 'Chapter 9' });
  expect(f.courses).toContainEqual({ id: 102, name: LIT, code: 'COMLIT R1B' });
  expect(f.announcements).toEqual([expect.objectContaining({ id: 71, courseId: 101, title: 'Midterm room', message: 'It is in & around Room 4.' })]);
  const due = new Date(read().assignments.find(a => a.id === 11)!.dueAt!);
  expect([day(3), due.getHours(), due.getMinutes()]).toEqual([`${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}`, 23, 59]);
});

test('without the news feed the calendar is enough, under the course codes', () => {
  const f = read(calendar(), null);
  expect(feedAssignments(f).map(a => a.id)).toEqual([11, 15, 12, 13]);
  expect(f.courses.map(c => c.name)).toContain('PHYSICS 5A-LEC-001');
  // A later read that misses the news keeps the names and the undated work it had.
  const again = read(calendar(), null, read());
  expect(again.courses.map(c => c.name)).toContain(PHYS);
  expect(feedUndated(again).map(a => a.id)).toEqual([16]);
  expect(feedChanges(again).filter(c => c.type !== 'announcement')).toEqual([]);
});

test('the news feed is asked for on the same site, and a refusal is not an error', async () => {
  const asked: string[] = [];
  const lookup = (async () => [{ address: '93.184.216.34', family: 4 }]) as never;
  const ok = (async (u: string) => { asked.push(String(u)); return new Response(news(), { headers: { 'content-type': 'application/atom+xml; charset=utf-8' } }); }) as unknown as typeof fetch;
  expect(await readNews(LINK, { lookup, fetchImpl: ok })).toContain('<feed');
  expect(asked).toEqual([`https://${HOST}/feeds/users/user_MadeUpCode123.atom`]);
  const no = (async () => new Response('no', { status: 401 })) as unknown as typeof fetch;
  expect(await readNews(LINK, { lookup, fetchImpl: no })).toBeNull();
  const bounce = (async () => new Response(null, { status: 302, headers: { location: 'https://10.0.0.1/' } })) as unknown as typeof fetch;
  expect(await readNews(LINK, { lookup, fetchImpl: bounce })).toBeNull();
});

test('orientation and required training are left out; real classes are not', () => {
  for (const n of [PREP, 'L&S Golden Bear Advising First Year FL26 (A)', 'Bear Pact Quiz (Golden Bear Orientation FL26)', 'PartySafe Alcohol and Other Drugs Education', 'Hazing Prevention for Incoming Undergraduates - Fall 2026', 'New Student Orientation 2026'])
    expect(isExtraCourse(n), n).toBe(true);
  for (const [n, c] of [[PHYS], [LIT], ['Drugs and the Brain (Fall 2026)', 'MCELLBI 62'], ['Strength Training'], ['Teaching and Advising'], ['Violence Prevention and Public Health', 'PBHLTH 126'], ['Bear Biology']])
    expect(isExtraCourse(n, c), n).toBe(false);
  const f = read();
  expect(currentCourses(f).map(c => c.name)).toEqual([PHYS, LIT]);
  expect(leftOut(f).map(c => c.name)).toEqual([PREP]);
  expect(feedAssignments({ ...f, extras: true }).map(a => a.id)).toContain(15);
});

test('work already due when the student connected is not shown as late', () => {
  expect(feedAssignments(read()).map(a => a.id)).toEqual([11, 12, 13]);
  // What passes its date afterwards stays, like any work not checked off.
  const later = Date.now() + 4 * DAY;
  expect(feedAssignments(read(), later).map(a => a.id)).toContain(11);
});

test('a student with the extension too sees each assignment and announcement once, with what the extension knows', () => {
  const now = new Date().toISOString();
  const snap = normalizeSnapshot({
    v: 1, host: HOST, syncedAt: now, courses: [{ id: 101, name: PHYS, courseCode: 'PHYSICS 5A' }], groups: [],
    assignments: [
      { id: 11, courseId: 101, name: 'Homework 3: Kinematics', dueAt: new Date(`${day(3)}T23:59:00`).toISOString(), submittedAt: now, workflowState: 'submitted' },
      { id: 16, courseId: 101, name: 'Homework 10', dueAt: null, submittedAt: now, workflowState: 'submitted' },
    ],
    announcements: [], changes: [{ at: now, type: 'announcement', name: 'Midterm room', course: 'Introductory Mechanics and Rel', url: '' }],
  })!;
  const f = read(), all = mergeDeepSync(feedAssignments(f), { [HOST]: snap });
  expect(all.map(a => a.id)).toEqual([11, 12, 13]);
  expect(all[0]).toMatchObject({ status: 'done', deepSynced: true });
  // Handed in, as only the extension can tell.
  expect(undatedWork({ [HOST]: snap }, new Date(), feedUndated(f))).toEqual([]);
  expect(recentChanges(1, { [HOST]: snap }, Date.now(), feedChanges(f)).filter(c => c.type === 'announcement')).toHaveLength(1);
});

test('between reads: a moved due date, new work and a new announcement are news once', () => {
  const first = read(calendar(), atom([]));
  expect(feedChanges(first)).toEqual([]);
  const moved = calendar().replace(`DTSTART:${stamp(5, '0600')}`, `DTSTART:${stamp(8, '0600')}`).replace('END:VCALENDAR', `${event({ id: 20, title: 'Problem set 4', code: 'PHYSICS 5A-LEC-001', course: 101, due: day(9) })}\r\nEND:VCALENDAR`);
  const full = moved, second = read(full, news(), first), third = read(full, news(), second);
  const kinds = (f: typeof first) => feedChanges(f).map(c => `${c.type}:${c.name}`).sort();
  expect(kinds(second)).toEqual(['announcement:Midterm room', 'due_moved:Lab report, part 2', 'new:Homework 10', 'new:Problem set 4']);
  expect(kinds(third)).toEqual(kinds(second));
  expect(feedAnnouncements(third).map(n => n.id)).toEqual([71]);
  // Canvas drops an announcement after a week; Soma keeps it for two.
  const week = new Date(Date.now() + 9 * DAY), fortnight = new Date(Date.now() + 15 * DAY);
  expect(feedAnnouncements(read(full, atom([]), third, week))).toHaveLength(1);
  expect(feedAnnouncements(read(full, atom([]), third, fortnight))).toHaveLength(0);
});

test('a pasted link is cleaned up, and anything else is refused before it is sent', () => {
  for (const p of [LINK, ` ${LINK} `, LINK.replace('https', 'webcal'), LINK.replace('https', 'http'), `Calendar feed: ${LINK}`]) expect(cleanLink(p)).toBe(LINK);
  for (const p of ['', 'bcourses', `https://${HOST}/courses/1`, 'https://calendar.google.com/calendar/ical/x/basic.ics', `${LINK.replace('.ics', '.atom')}`]) expect(cleanLink(p)).toBeNull();
});

// ── In the app ──────────────────────────────────────────────────────────────

const account = { id: '33333333-3333-4333-8333-333333333333', email: 'new@example.com', aud: 'authenticated', role: 'authenticated', created_at: new Date().toISOString(), app_metadata: {}, user_metadata: { full_name: 'New Student' } };

/** A small stand-in for the database, so what sign-up saves is what the dashboard reads. */
async function setup(page: Page, o: { settings?: Row; progress?: Row; tables?: Record<string, Row[]> } = {}) {
  const db: Record<string, Row[]> = { subjects: [], todos: [], todo_sessions: [], timer_sessions: [], ...(o.tables ?? {}) };
  const state = { db, settings: { theme: 'light', ...(o.settings ?? {}) } as Row, asked: [] as string[], feed: { status: 200, body: buildFeed(calendar(), news(), HOST) as unknown } };
  await page.addInitScript(({ a, progress }) => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a }));
    if (progress && !sessionStorage.getItem('soma_ob_seeded')) { sessionStorage.setItem('soma_ob_progress', JSON.stringify(progress)); sessionStorage.setItem('soma_ob_seeded', '1'); }
  }, { a: account, progress: o.progress ?? null });
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') {
      if (req.method() === 'POST') { state.settings = (req.postDataJSON() as { data: Row }).data; return route.fulfill({ status: 201, json: null }); }
      return route.fulfill({ json: { data: state.settings } });
    }
    const list = db[table], one = req.headers().accept?.includes('vnd.pgrst.object');
    if (!list) return route.fulfill({ json: one ? null : [] });
    const hits = (r: Row) => [...url.searchParams].every(([k, v]) => !v.startsWith('eq.') || String(r[k] ?? '') === v.slice(3));
    if (req.method() === 'POST') {
      const sent = req.postDataJSON() as Row | Row[];
      for (const row of Array.isArray(sent) ? sent : [sent]) { const i = list.findIndex(r => r.id === row.id); if (i < 0) list.push(row); else list[i] = { ...list[i], ...row }; }
      return route.fulfill({ status: 201, json: Array.isArray(sent) ? sent : [sent] });
    }
    if (req.method() === 'PATCH') { const rows = list.filter(hits); for (const r of rows) Object.assign(r, req.postDataJSON()); return route.fulfill({ json: rows }); }
    if (req.method() === 'DELETE') { const gone = list.filter(hits); db[table] = list.filter(r => !gone.includes(r)); list.splice(0, list.length, ...db[table]); db[table] = list; return route.fulfill({ json: gone }); }
    const from = Number(url.searchParams.get('offset') ?? 0), rows = list.filter(hits).slice(from);
    return route.fulfill({ json: one ? rows[0] ?? null : rows });
  });
  await page.route('**/api/**', r => r.fulfill({ json: { connections: [], events: [], status: 'free' } }));
  await page.route('**/api/canvas-ical', r => { state.asked.push((r.request().postDataJSON() as { icalUrl: string }).icalUrl); return r.fulfill({ status: state.feed.status, json: state.feed.body }); });
  return state;
}
const onCanvasStep = { step: 3, birthday: '2006-05-01', education: 'college', university: { name: 'University of California, Berkeley', country: 'US' } };
const done = { onboardingCompleted: true, walkthroughCompleted: true };

for (const [name, size] of [['laptop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
  test(`a new Berkeley account pastes the link and has a filled week (${name})`, async ({ page }) => {
    await page.setViewportSize(size);
    const state = await setup(page, { progress: onCanvasStep });
    await page.goto('/dashboard');
    const started = Date.now();
    await expect(page.getByRole('link', { name: 'Open bCourses' })).toHaveAttribute('href', `https://${HOST}/calendar`);
    const field = page.getByLabel('Paste it here');
    await field.fill('https://bcourses.berkeley.edu/courses/1');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('isn’t a Canvas calendar link');
    expect(state.asked).toEqual([]);

    await field.fill(LINK.replace('https:', 'webcal:'));
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(page.getByText('Canvas is connected')).toBeVisible();
    await expect(page.getByText('2 courses, 3 things due ahead.')).toBeVisible();
    await expect(page.getByText(/Left out because it looks like orientation or training/)).toContainText(PREP);
    expect(state.asked).toEqual([LINK]);
    expect(state.settings.canvasFeed).toMatchObject({ url: LINK });
    expect(state.db.subjects.map(s => s.name)).toEqual([PHYS, LIT]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Skip for now' }).click();
    await page.getByRole('button', { name: 'Not now' }).click();
    await page.getByRole('button', { name: 'Start using Soma' }).click();
    // The week is planned: every piece of work has study time before it's due.
    await expect.poll(() => new Set(state.db.todo_sessions.map(s => s.todo_id)).size, { timeout: 12_000 }).toBe(3);
    expect(state.db.todos.map(t => [t.text, t.assignment_id]).sort()).toEqual([['Essay draft', 13], ['Homework 3: Kinematics', 11], ['Lab report, part 2', 12]]);
    for (const s of state.db.todo_sessions) expect(String(s.end_time) <= new Date(String(state.db.todos.find(t => t.id === s.todo_id)!.due_date)).toISOString()).toBe(true);
    await expect(page.getByText('Homework 3: Kinematics').first()).toBeAttached();
    expect(Date.now() - started).toBeLessThan(180_000);
  });
}

test('orientation courses can be added after all', async ({ page }) => {
  const state = await setup(page, { progress: onCanvasStep });
  await page.goto('/dashboard');
  await page.getByLabel('Paste it here').fill(LINK);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await page.getByRole('button', { name: 'Add it' }).click();
  await expect(page.getByText('3 courses, 4 things due ahead.')).toBeVisible();
  expect(state.settings.canvasFeed).toMatchObject({ extras: true });
  await expect(page.getByText(/Left out because/)).toHaveCount(0);
});

test('a link Canvas refuses says so, and nothing is saved', async ({ page }) => {
  const state = await setup(page, { settings: done });
  state.feed = { status: 400, body: { error: 'Canvas didn’t accept that link. Copy it again from your Canvas calendar.' } };
  await page.goto('/deadlines');
  await page.getByLabel('Paste it here').fill(LINK);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('didn’t accept that link');
  expect(state.settings.canvasFeed).toBeUndefined();
  // A fault of ours never shows its own words.
  state.feed = { status: 500, body: { error: 'SUPABASE_SERVICE_ROLE_KEY missing' } };
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('isn’t answering right now');
});

test('when Canvas moves a due date, the task made from it moves too', async ({ page }) => {
  const subject = { id: 's1', user_id: account.id, name: PHYS, color: '#42a5f5', archived: false, source: 'canvas', canvas_course_id: 101 };
  const todo = (over: Row) => ({ user_id: account.id, status: 'nothing', subject_id: 's1', date: day(0), kind: 'homework', ...over });
  const state = await setup(page, { settings: { ...done, canvasFeed: link }, tables: { subjects: [subject], todos: [
    todo({ id: 't12', text: 'Lab report, part 2', assignment_id: 12, due_date: new Date(Date.now() + 2 * DAY).toISOString() }),
  ] } });
  await page.goto('/dashboard');
  const due = buildFeed(calendar(), news(), HOST).assignments.find(a => a.id === 12)!.dueAt!;
  await expect.poll(() => new Date(String(state.db.todos.find(t => t.id === 't12')!.due_date)).toISOString(), { timeout: 12_000 }).toBe(new Date(due).toISOString());
  expect(state.db.todos.filter(t => t.assignment_id === 12)).toHaveLength(1);
});

test('Settings connects, reads again and disconnects the link; courses and tasks stay', async ({ page }) => {
  const state = await setup(page, { settings: done });
  await page.goto('/settings?section=integrations');
  const row = page.getByTestId('canvas-link');
  await row.getByRole('button', { name: 'Add link' }).click();
  await row.getByLabel('Paste it here').fill(LINK);
  await row.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(row).toContainText(`${HOST}: 2 courses, 3 assignments`);
  await row.getByRole('button', { name: 'Check now' }).click();
  await expect.poll(() => state.asked.length).toBe(2);
  // Opened again soon after, it isn't read again.
  await page.reload();
  await expect(row).toContainText('3 assignments');
  await page.waitForTimeout(400);
  expect(state.asked).toHaveLength(2);

  page.once('dialog', d => void d.accept());
  await row.getByRole('button', { name: 'Disconnect' }).click();
  await expect(row.getByRole('button', { name: 'Add link' })).toBeVisible();
  expect(state.settings.canvasFeed).toBeNull();
  expect(state.db.subjects).toHaveLength(2);
  expect(await page.evaluate(() => localStorage.getItem('soma_canvas_feed'))).toBeNull();
});

test('Settings: "Add to Chrome" reads the same as the button above it', async ({ page }) => {
  await setup(page, { settings: done });
  await page.goto('/settings?section=integrations');
  const color = (l: Locator) => l.evaluate(el => getComputedStyle(el).color);
  const add = page.getByRole('link', { name: 'Add to Chrome' });
  await expect(add).toBeVisible();
  expect(await color(add)).toBe(await color(page.getByTestId('canvas-link').getByRole('button', { name: 'Add link' })));
});

test('a link saved before 2026-10-27 does not come back by itself', async ({ page }) => {
  const state = await setup(page, { settings: { ...done, canvasIcalUrl: LINK } });
  await page.goto('/deadlines');
  await expect(page.getByLabel('Paste it here')).toBeVisible();
  await page.waitForTimeout(300);
  expect(state.asked).toEqual([]);
});
