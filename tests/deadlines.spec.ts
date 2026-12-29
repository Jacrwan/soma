import { test, expect, type Page } from '@playwright/test';

/**
 * The Deadlines page (formerly Canvas). It used to render nothing but a
 * "Connect Canvas" card whenever the feed was not connected, which hid the
 * deadlines a student had imported from a course site — the very students the
 * import exists for. It also listed Canvas assignments only, so imported and
 * hand-written work never appeared next to them.
 */

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const offset = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return key(d); };
type Row = Record<string, unknown>;

const CS61A = { id: 'cs61a', name: 'CS 61A', color: '#42a5f5', archived: false, source: 'manual' };
const BIO = { id: 'bio', name: 'Biology 101', color: '#66bb6a', archived: false, source: 'canvas', canvas_course_id: 456 };

/** A Canvas assignment due tomorrow, so it lands in a predictable group. */
const canvasAssignments = [{
  id: 123, name: 'Cell structure homework', courseId: 456, courseName: 'Biology 101',
  dueAt: `${offset(1)}T18:00:00Z`, htmlUrl: 'https://school.instructure.com/a/123', status: 'not_started',
}];

async function setup(page: Page, { subjects = [] as Row[], todos = [] as Row[], canvas = false } = {}) {
  const state = { subjects: [...subjects], todos: [...todos] };
  if (canvas) {
    // Canvas reaches Soma through the extension, which keeps this copy in the browser.
    const snap = { v: 1, host: 'school.instructure.com', syncedAt: new Date().toISOString(),
      courses: [{ id: 456, name: 'Biology 101', courseCode: 'BIO 101', currentScore: null, currentGrade: null, weighted: false }],
      groups: [], announcements: [],
      assignments: canvasAssignments.map(a => ({ id: a.id, courseId: a.courseId, name: a.name, dueAt: a.dueAt, htmlUrl: a.htmlUrl, description: '', pointsPossible: 10, groupId: null, workflowState: 'unsubmitted' })) };
    await page.addInitScript(x => localStorage.setItem('soma_canvas_deep_sync', JSON.stringify({ [x.host]: x })), snap);
  }
  await page.addInitScript(a => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a }));
  }, account);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, theme: 'light', ...(canvas ? { canvasIcalUrl: 'https://school.instructure.com/feed.ics' } : {}) } } });
    const list = table === 'subjects' ? state.subjects : table === 'todos' ? state.todos : null;
    if (list && req.method() === 'POST') {
      const body = req.postDataJSON();
      for (const row of (Array.isArray(body) ? body : [body]) as Row[]) { const i = list.findIndex(r => r.id === row.id); if (i < 0) list.push(row); else list[i] = row; }
    }
    if (list) return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? list[0] ?? null : list });
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? null : [] });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/canvas-ical', r => r.fulfill({ json: { assignments: canvasAssignments } }));
  return state;
}

/** One imported deadline, exactly as CourseSiteImport saves it. */
const importedTask = (over: Row = {}) => ({
  id: 'task-lab3', text: 'Lab 3', status: 'nothing', subject_id: 'cs61a',
  due_date: offset(2), date: offset(2), kind: 'lab', ...over,
});

test('imported deadlines show even when Canvas was never connected', async ({ page }) => {
  await setup(page, { subjects: [CS61A], todos: [importedTask()] });
  await page.goto('/deadlines');

  // The bug: this used to be the "Connect Canvas" card and nothing else.
  await expect(page.getByText('Lab 3')).toBeVisible();
  await expect(page.getByText('Connect Canvas')).toHaveCount(0);
  // Canvas is still offered, just not in the way.
  await expect(page.getByRole('link', { name: 'Add your Canvas link' })).toBeVisible();
});

test('the setup card still shows when there is genuinely nothing due', async ({ page }) => {
  await setup(page);
  await page.goto('/deadlines');
  await expect(page.getByLabel('Paste it here')).toBeVisible();
  // The extension is one tap further (2026-12-29).
  await page.getByRole('button', { name: 'Use the Chrome extension instead' }).click();
  await expect(page.getByRole('link', { name: 'Add to Chrome' })).toBeVisible();
});

test('Canvas assignments and imported deadlines share one list', async ({ page }) => {
  await setup(page, { subjects: [BIO, CS61A], todos: [importedTask()], canvas: true });
  await page.goto('/deadlines');

  await expect(page.getByText('Cell structure homework')).toBeVisible();
  await expect(page.getByText('Lab 3')).toBeVisible();
  // Grouped by day, so the Canvas item (tomorrow) sorts before the task (+2).
  await expect(page.getByText('Tomorrow', { exact: false }).first()).toBeVisible();
});

test('a task with no course still appears rather than being dropped', async ({ page }) => {
  await setup(page, { todos: [importedTask({ id: 'loose', text: 'Problem set 4', subject_id: null, kind: 'homework' })] });
  await page.goto('/deadlines');
  await expect(page.getByText('Problem set 4')).toBeVisible();
  await expect(page.getByText('No course', { exact: true }).last()).toBeVisible();
});

test('work to prepare is left off; work to hand in is not', async ({ page }) => {
  await setup(page, { subjects: [CS61A], todos: [
    importedTask(),
    importedTask({ id: 'reading', text: 'Read chapter 3.1-3.7', kind: 'reading' }),
    importedTask({ id: 'disc', text: 'Discussion post 2', kind: 'discussion' }),
    importedTask({ id: 'exam', text: 'Midterm 1', kind: 'exam' }),
  ] });
  await page.goto('/deadlines');

  await expect(page.getByText('Lab 3')).toBeVisible();
  await expect(page.getByText('Midterm 1')).toBeVisible();
  await expect(page.getByText('Read chapter 3.1-3.7')).toHaveCount(0);
  await expect(page.getByText('Discussion post 2')).toHaveCount(0);
});

test('a task linked to a Canvas assignment counts whatever its kind', async ({ page }) => {
  await setup(page, { subjects: [CS61A], todos: [
    importedTask({ id: 'linked', text: 'Reading quiz', kind: 'reading', assignment_id: 999 }),
  ] });
  await page.goto('/deadlines');
  await expect(page.getByText('Reading quiz')).toBeVisible();
});

test('tasks with no kind are named in their own group, not silently dropped', async ({ page }) => {
  await setup(page, { subjects: [CS61A], todos: [
    importedTask(),
    importedTask({ id: 'old', text: 'Lab 2', kind: null }),
  ] });
  await page.goto('/deadlines');

  // Not among the deadlines: nothing says whether it is handed in.
  await expect(page.getByText('Lab 3')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Not sorted' })).toBeVisible();
  await expect(page.getByText('Lab 2')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 're-import the course site' })).toBeVisible();

  await page.getByRole('button', { name: 'Show' }).click();
  await expect(page.getByText('Lab 2')).toBeVisible();
});

// The notice used to blame every task with no kind on an old course-site
// import and say re-importing would sort it. A task written by hand (or added
// by the AI) has no kind either, and no import will ever give it one, so the
// count never went down.
test('a hand-written task can be sorted into deadlines with Hand in', async ({ page }) => {
  const state = await setup(page, { subjects: [CS61A], todos: [
    importedTask({ id: 'mine', text: 'Project proposal', kind: null }),
  ] });
  await page.goto('/deadlines');
  await page.getByRole('button', { name: 'Show' }).click();
  await page.getByRole('button', { name: 'Hand in: Project proposal' }).click();

  // Now a deadline, with a status control like any other.
  await expect(page.getByRole('combobox', { name: 'Status: Project proposal' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Not sorted' })).toHaveCount(0);
  await expect.poll(() => state.todos.find(t => t.id === 'mine')?.kind).toBe('project');
});

test('Prepare takes a task with no kind off the page', async ({ page }) => {
  const state = await setup(page, { subjects: [CS61A], todos: [
    importedTask(),
    importedTask({ id: 'mine', text: 'Read chapter 4', kind: null }),
  ] });
  await page.goto('/deadlines');
  await page.getByRole('button', { name: 'Show' }).click();
  await page.getByRole('button', { name: 'Prepare: Read chapter 4' }).click();

  await expect(page.getByText('Read chapter 4')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Not sorted' })).toHaveCount(0);
  await expect(page.getByText('Lab 3')).toBeVisible();
  await expect.poll(() => state.todos.find(t => t.id === 'mine')?.kind).toBe('other');
});

test('marking an imported deadline done writes through to the task', async ({ page }) => {
  const state = await setup(page, { subjects: [CS61A], todos: [importedTask()] });
  await page.goto('/deadlines');

  await page.getByLabel('Status: Lab 3').selectOption('done');
  await expect.poll(() => (state.todos[0] as Row).status).toBe('done');

  // Done work leaves the active list and is reachable under the Done filter.
  await expect(page.getByText('Lab 3')).toHaveCount(0);
  await page.getByLabel('Filter by status').selectOption('done');
  await expect(page.getByText('Lab 3')).toBeVisible();
});

test('the course filter covers imported courses, not just Canvas ones', async ({ page }) => {
  await setup(page, { subjects: [BIO, CS61A], todos: [importedTask()], canvas: true });
  await page.goto('/deadlines');

  await page.getByLabel('Filter by course').selectOption('CS 61A');
  await expect(page.getByText('Lab 3')).toBeVisible();
  await expect(page.getByText('Cell structure homework')).toHaveCount(0);
});

test('the old /canvas link still lands on the page', async ({ page }) => {
  await setup(page, { subjects: [CS61A], todos: [importedTask()] });
  await page.goto('/canvas');
  await expect(page.getByText('Lab 3')).toBeVisible();
});
