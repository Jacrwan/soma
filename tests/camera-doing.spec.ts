import { test, expect, type Page } from '@playwright/test';
import { watch, type Part, type Thing } from '../src/components/Character/doing';
import { REST, doing, me, others, puppet, type Doing } from '../src/components/Character/pose';

/**
 * With a camera on in a study room, your character does what you do: laptop,
 * book, notebook or phone (2026-12-30). Finding things in real pictures was
 * tried in Chrome with photos (docs/CHANGES.md); here is what's made of it.
 */
const thing = (is: Thing['is'], x = .5, more: Partial<Thing> = {}): Thing => ({ is, sure: .8, x, y: .6, size: .1, ...more });
/** Looks every 700 ms from `from`, the face read in between. What it says after each look. */
function run(w: ReturnType<typeof watch>, from: number, looks: number, see: (i: number) => Thing[], nod: number | null = 0) {
  const said: (Doing | null)[] = [];
  for (let i = 0; i < looks; i++) { const t = from + i * 700; w.look(see(i), t); said.push(w.now(nod, t + 10)); }
  return said;
}
const sway = (i: number) => .5 + (i % 2) * .03;

test('a phone in the hand shows within two seconds, and goes when it’s put away', () => {
  const w = watch(), said = run(w, 1000, 6, i => [thing('phone', sway(i))]);
  expect(said[0], 'one look is not enough').toBe('type');
  expect(said.slice(2)).toEqual(['phone', 'phone', 'phone', 'phone']);
  const after = run(w, 1000 + 6 * 700, 8, () => []);
  expect(after[0], 'a hand in front of it changes nothing').toBe('phone');
  expect(after[7]).toBe('type');
});

test('nobody is shown on a phone that only lies there, or that it isn’t sure of', () => {
  expect(run(watch(), 1000, 40, () => [thing('phone')])).not.toContain('phone');
  expect(run(watch(), 1000, 40, i => [thing('phone', sway(i), { sure: .42 })])).not.toContain('phone');
  // Looking down with nothing to see could be a phone in the lap. It says writing.
  expect(run(watch(), 1000, 40, () => [], .9)).not.toContain('phone');
  // Put down in view, it counts for a little while and then no more.
  const w = watch(); run(w, 1000, 5, i => [thing('phone', sway(i))]);
  expect(run(w, 1000 + 5 * 700, 40, () => [thing('phone')]).at(-1)).toBe('type');
});

/** Looks where the watcher asks to. The phone is seen only in the parts it's in, and stands in the same place in the whole picture. */
function follow(w: ReturnType<typeof watch>, looks: number, at: (i: number) => { x: number; y: number }, sure: (near: number) => number, nod: number) {
  const said: (Doing | null)[] = [], parts: Part[] = [];
  for (let i = 0; i < looks; i++) {
    const p = w.where(), { x, y } = at(i), t = 1000 + i * 700; parts.push(p);
    w.look(x > p.x && x < p.x + p.w && y > p.y && y < p.y + p.w ? [{ is: 'phone', sure: sure(1 / p.w), x, y, size: .02 }] : [], t); said.push(w.now(nod, t + 10));
  }
  return { said, parts };
}

test('it looks closer at the bottom of the picture, where a phone is mostly held, and then closer at the phone', () => {
  const { parts } = follow(watch(), 6, () => ({ x: 2, y: 2 }), () => 0, 0);
  expect(new Set(parts.map(p => p.w)), 'the whole picture and parts of it').toEqual(new Set([1, .625]));
  for (const x of [.05, .35, .5, .65, .95]) expect(parts.some(p => p.w < 1 && x > p.x && x < p.x + p.w && p.y + p.w === 1), `closer at ${x}`).toBe(true);
  // Too small to be sure of from afar, clear from closer up: held low in the left corner.
  const { said, parts: then } = follow(watch(), 9, i => ({ x: .2 + i % 4 * .01, y: .93 }), near => near > 1 ? .7 : .4, 0);
  expect(said.indexOf('phone')).toBeGreaterThan(0); expect(said.indexOf('phone')).toBeLessThanOrEqual(6); expect(said.at(-1)).toBe('phone');
  const near = then.filter(p => p.w === .5); expect(near.length).toBeGreaterThan(2);
  for (const p of near) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.y + p.w).toBeLessThanOrEqual(1); expect(p.x + p.w).toBeGreaterThan(.23); }
});

test('head down over a phone it is never quite sure of: it takes longer, but it shows; not with the head up', () => {
  const low = (i: number) => ({ x: .5 + i % 4 * .01, y: .9 });
  const down = follow(watch(), 12, low, () => .42, .7).said; expect(down.at(-1)).toBe('phone'); expect(down.slice(0, 2)).not.toContain('phone');
  expect(follow(watch(), 12, low, () => .42, 0).said).not.toContain('phone');
  // Lying still, half covered by a notebook, while they write.
  expect(follow(watch(), 30, () => ({ x: .5, y: .9 }), () => .8, .9).said).not.toContain('phone');
});

test('a phone that dips below the picture is still in their hands while they look down, not once they look up', () => {
  const w = watch(); run(w, 1000, 5, i => [thing('phone', sway(i), { y: .8 })], .7);
  const said = run(w, 1000 + 5 * 700, 40, () => [], .7); expect(said.slice(0, 14).every(d => d === 'phone')).toBe(true); expect(said.at(-1), 'not for ever').toBe('write');
  const v = watch(); run(v, 1000, 5, i => [thing('phone', sway(i), { y: .8 })], .7);
  expect(run(v, 1000 + 5 * 700, 8, () => [], 0).at(-1)).toBe('type');
});

test('a book in the hands is reading, books on the shelf behind are not', () => {
  expect(run(watch(), 1000, 6, i => [thing('book', sway(i))]).at(-1)).toBe('read');
  expect(run(watch(), 1000, 20, () => [.1, .3, .7, .9].map(x => thing('book', x)))).not.toContain('read');
  expect(run(watch(), 1000, 20, i => [thing('book', sway(i), { size: .01 })])).not.toContain('read');
});

test('head down for a while is writing, a glance is not, and a laptop in view is typing', () => {
  const w = watch();
  expect(run(w, 1000, 3, () => [], .9)).toEqual(['type', 'type', 'type']);
  expect(run(w, 1000 + 3 * 700, 3, () => [], .9).at(-1)).toBe('write');
  expect(run(w, 1000 + 6 * 700, 2, () => [], .1), 'a look up is still writing').toEqual(['write', 'write']);
  expect(run(w, 1000 + 8 * 700, 4, () => [], .1).at(-1)).toBe('type');
  expect(run(watch(), 1000, 10, () => [thing('laptop')], .9).at(-1)).toBe('type');
  // Bent over the book they just held up.
  const r = watch(); run(r, 1000, 6, i => [thing('book', sway(i))]);
  expect(run(r, 1000 + 6 * 700, 8, () => [], .9).at(-1)).toBe('read');
  expect(run(watch(), 1000, 10, () => [], null).every(d => d === null), 'nobody there').toBe(true);
});

test('others see it, and only while a camera says so', () => {
  const at = { face: { ...REST }, doing: 'phone' as Doing | null, at: 0, loud: () => 0 }, p = puppet(2, true); p.be(2, 'mina'); others.set('mina', at);
  for (let t = 1000; t < 3000; t += 50) { at.at = t; p.step(t, false); }
  expect(p.hands.what).toBe('phone');
  at.doing = null; at.at = 3000; p.step(3000, false); expect(p.hands).toMatchObject({ what: 'type', busy: 0 });
  // The camera goes off: back to the made-up kind, which is never a phone.
  for (let t = 3050; t < 6000; t += 50) p.step(t, false);
  expect(p.hands.what).toBe(doing('mina')); others.clear();
  for (let i = 0; i < 300; i++) expect(doing(`u${i}`, i * 97_000)).not.toBe('phone');
  const mine = puppet('me', true); mine.be('me', 'me'); me.seen = { ...REST }; me.doing = 'read'; mine.step(1000, false); expect(mine.hands.what).toBe('read');
  me.seen = me.doing = null;
});

// ── The page ──────────────────────────────────────────────────────────────────
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: { full_name: 'Jordan Kim' } };
const room = { id: 'r1', name: 'CS 61A midterm', school: 'berkeley.edu', open: true, people: [], invited: [] };
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });
/** Chrome's made-up camera, a face reader that finds nobody, and an object finder that sees a phone for its first looks. */
async function setup(page: Page) {
  const finders: string[] = []; page.on('worker', w => finders.push(w.url()));
  await page.addInitScript(user => localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user })), account);
  await page.route('https://soma-regression.supabase.co/**', r => {
    const q = r.request(), fn = new URL(q.url()).pathname.split('/').pop()!, json = (x: unknown) => r.fulfill({ json: x });
    if (q.url().includes('/auth/v1/')) return json(account);
    if (fn === 'settings') return json({ data: { onboardingCompleted: true, walkthroughCompleted: true, roomExplained: true } });
    if (fn === 'rooms_home') return json({ school: 'berkeley.edu', named: true, room, invites: [], rooms: [] });
    if (fn === 'room_beat') return json({ result: 'done', room, voice: false });
    return json(q.headers().accept?.includes('vnd.pgrst.object') ? null : []);
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  await page.route('**/Character/three/view.ts*', r => r.fulfill({ contentType: 'text/javascript', body: 'export const able = () => true, live = () => () => {}, photo = async () => null, wall = () => {}, room = (c, label) => { label([1, 2, 3, 4, 5, 6].map(n => ({ x: n / 7, y: .5 }))); return { sit() {}, at() {}, stop() {} }; };' }));
  await page.route('**/@mediapipe_tasks-vision.js*', r => r.fulfill({ contentType: 'text/javascript', body: `
    const none = { detectForVideo: () => ({ facialTransformationMatrixes: [], faceBlendshapes: [], faceLandmarks: [], landmarks: [] }) };
    export const FaceLandmarker = { createFromOptions: async () => none }, PoseLandmarker = { createFromOptions: async () => none };` }));
  await page.route('**/things.worker.ts*', r => r.fulfill({ contentType: 'text/javascript', body: `
    let n = 0; postMessage('ready');
    onmessage = ({ data }) => { data.close(); n++; postMessage(n < 6 ? [{ is: 'phone', sure: .9, x: .5 + n % 2 * .05, y: .6, size: .05 }] : []); };` }));
  return finders;
}

test('in a room, the camera panel says up front that a phone shows, and what the room sees now', async ({ page }) => {
  await setup(page);
  await page.goto('/rooms');
  await page.getByRole('button', { name: 'You', exact: true }).click();
  await expect(page.getByText('The room sees when you’re on your phone. The picture never leaves this device.')).toBeVisible();
  await page.getByRole('button', { name: 'Turn camera on' }).click();
  const now = page.getByRole('status').filter({ hasText: 'The room sees you' });
  await expect(now).toHaveText('The room sees you on your phone.', { timeout: 10_000 });
  await expect(page.locator('[data-me] small'), 'the same under your name, where the others read it').toHaveText('On your phone');
  await expect(now, 'put away').toHaveCount(0, { timeout: 12_000 });
  await expect(page.locator('[data-me] small')).toHaveText('Timer off');
  await page.getByRole('button', { name: 'What others see' }).click();
  await expect(page.getByText('your character does what you do: your face, and whether you’re on your laptop, a book or your phone. A red exclamation mark shows over your head when you’re on your phone.')).toBeVisible();
});

test('turning the camera off stops the finder, and Your character never starts it', async ({ page }) => {
  const finders = await setup(page);
  await page.goto('/rooms');
  await page.getByRole('button', { name: 'You', exact: true }).click();
  await page.getByRole('button', { name: 'Turn camera on' }).click();
  await expect(page.getByText('The room sees you on your phone.')).toBeVisible({ timeout: 10_000 });
  expect([finders.length, page.workers().length]).toEqual([1, 1]);
  await page.getByRole('button', { name: 'Turn camera off' }).click();
  await expect(page.getByText('The room sees you on your phone.')).toHaveCount(0);
  await expect.poll(() => page.workers().length).toBe(0);
  await page.goto('/character');
  await page.getByRole('button', { name: 'Try it with your camera' }).click();
  await expect(page.getByRole('button', { name: 'Turn camera off' })).toBeVisible();
  await page.waitForTimeout(500);
  expect(finders.length).toBe(1);
});
