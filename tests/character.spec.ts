import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { roomsEnabled } from '../config/rooms';
import { FIRST, KINDS, readSelf, shuffle, topColor, write } from '../src/lib/character';
import { REST, read } from '../src/components/Character/pose';

/**
 * Your character (2026-12-29): made for study rooms, saved on the account.
 * The test browser has no graphics chip, so it shows the letter that stands in
 * for 3D; its camera is Chrome's made-up one, which has no face in it.
 */
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const headers = (JSON.parse(readFileSync('vercel.json', 'utf8')) as { headers: { headers: { key: string; value: string }[] }[] }).headers[0].headers;
const header = (name: string) => headers.find(h => h.key === name)!.value;
const CAT = 'cat.ink.amber.wizard.none.stripes.violet.night';

async function setup(page: Page, told: Record<string, unknown> = {}, local?: Record<string, unknown>) {
  const state = { data: { onboardingCompleted: true, walkthroughCompleted: true, ...told } as Record<string, unknown>, write: 200, saves: 0 };
  await page.addInitScript(([user, mine]) => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user }));
    if (mine && !sessionStorage.getItem('seeded')) localStorage.setItem('soma_settings', JSON.stringify(mine));
    sessionStorage.setItem('seeded', '1');
  }, [account, local] as const);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (url.pathname.endsWith('/settings')) {
      if (req.method() === 'GET') return route.fulfill({ json: { data: state.data } });
      if (state.write !== 200) return route.fulfill({ status: state.write, json: { message: 'down' } });
      state.data = req.postDataJSON().data; state.saves++;
      return route.fulfill({ json: [] });
    }
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? null : [] });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  return state;
}
/** The camera is only offered where characters can be drawn. This stands in for the drawing. */
const canDraw = (page: Page) => page.route('**/Character/three/view.ts*', r => r.fulfill({ contentType: 'text/javascript', body: 'export const able = () => true, live = () => () => {}, photo = async () => null, wall = () => {};' }));
const pick = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const camera = (page: Page) => page.getByLabel('Your camera, seen only by you');
const cameraOn = (page: Page) => camera(page).evaluate((v: HTMLVideoElement) => (v.srcObject as MediaStream | null)?.getTracks().filter(t => t.readyState === 'live').length ?? 0);

test('off on the live site until it is switched on, on everywhere else', () => {
  expect(roomsEnabled({ VERCEL_ENV: 'production' })).toBe(false);
  expect(roomsEnabled({ VERCEL_ENV: 'production', ROOMS: 'yes' })).toBe(false);
  expect(roomsEnabled({ VERCEL_ENV: 'production', ROOMS: 'on' })).toBe(true);
  expect(roomsEnabled({ VERCEL_ENV: 'preview' })).toBe(true);
  expect(roomsEnabled({ ROOMS: 'off' })).toBe(false);
});

test('a saved character reads back the same, and anything else is refused', () => {
  for (let i = 0; i < 50; i++) { const c = shuffle(); expect(readSelf(write(c))).toEqual(c); }
  for (const bad of [undefined, null, 7, {}, '', 'frog', `${CAT}.more`, CAT.replace('cat', 'bear'), CAT.replace('ink', 'constructor'), CAT.replace('wizard', 'toString'), CAT.replace('night', '<img src=x>')]) expect(readSelf(bad)).toBeNull();
});

test('a top in the school color follows the university, then the colors they picked', () => {
  const cal = { name: 'University of California, Berkeley' };
  expect(topColor({}).name).toBe('Soma blue');
  expect(topColor({ university: cal }).name).toBe('Berkeley color');
  expect(topColor({ university: cal, colors: 'soma' }).name).toBe('Berkeley color');
  expect(topColor({ university: { name: 'UCLA' }, colors: 'stanford.edu' }).name).toBe('Stanford color');
});

test('what a camera reading becomes: a smile, a blink, and nothing out of range', () => {
  const straight = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], level = { nod: 0, turn: 0 };
  const plain = read({}, straight, level), smile = read({ mouthSmileLeft: .9, mouthSmileRight: .9 }, straight, level), blink = read({ eyeBlinkLeft: .9, eyeBlinkRight: .9 }, straight, level);
  expect(plain).toMatchObject({ left: 1, right: 1, sad: 0, mad: 0, wow: 0 });
  expect(smile.smile).toBeGreaterThan(plain.smile + .5);
  expect(blink.left).toBeLessThan(.1);
  // A reading gone wrong still leaves a face that can be drawn.
  const wild = read(Object.fromEntries(['jawOpen', 'browInnerUp', 'browDownLeft', 'mouthFrownLeft', 'eyeLookDownLeft', 'mouthPucker'].map(k => [k, 40])), [0, 9, 0, 0, 0, 0, 0, 0, 50, -50, 0, 0, 0, 0, 0, 0], level);
  for (const k of Object.keys(REST) as (keyof typeof REST)[]) { expect(Number.isFinite(wild[k]), k).toBe(true); expect(Math.abs(wild[k]), k).toBeLessThan(1.5); }
});

test('making one: every choice is saved to the account and is there on the next visit', async ({ page }) => {
  const state = await setup(page, { canvasFeed: { keep: 'me' }, university: { name: 'Stanford University', country: 'US' } });
  await page.goto('/dashboard');
  await page.getByRole('group', { name: 'Together' }).getByRole('button', { name: 'Your character' }).click();
  await expect(page).toHaveTitle('Your character | Soma');
  await expect(page.getByRole('img', { name: 'Your character: Frog' })).toBeVisible();
  // The colors a creature comes with, until they're changed.
  await pick(page, 'Cat').click();
  await expect(page.getByRole('img', { name: 'Your character: Cat' })).toBeVisible();
  await expect(pick(page, 'Gray')).toHaveAttribute('aria-pressed', 'true');
  await pick(page, 'Ink').click();
  await pick(page, 'Face').click();
  await page.getByRole('group', { name: 'Eyes' }).getByRole('button', { name: 'Amber' }).click();
  await pick(page, 'Outfit').click();
  await expect(pick(page, 'Stanford color')).toHaveAttribute('aria-pressed', 'true');
  await pick(page, 'Wizard hat').click();
  await pick(page, 'Striped tee').click();
  await page.getByRole('group', { name: 'Top color' }).getByRole('button', { name: 'Violet' }).click();
  await pick(page, 'Scene').click();
  await pick(page, 'Night window').click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  expect(state.data).toMatchObject({ character: CAT, canvasFeed: { keep: 'me' } });

  await page.reload();
  await expect(page.getByRole('img', { name: 'Your character: Cat' })).toBeVisible();
  await expect(pick(page, 'Ink')).toHaveAttribute('aria-pressed', 'true');
});

test('it follows the account to a new device, and junk in the account shows the first one', async ({ page }) => {
  const state = await setup(page, { character: CAT });
  await page.goto('/character');
  await expect(page.getByRole('img', { name: 'Your character: Cat' })).toBeVisible();
  state.data.character = 'bear.<script>';
  await page.reload();
  await expect(page.getByRole('img', { name: `Your character: ${KINDS[FIRST.kind]}` })).toBeVisible();
});

test('a save that fails says so, and trying again saves what is on the page', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/character');
  state.write = 500;
  await pick(page, 'Duck').click();
  await expect(page.getByRole('alert')).toContainText('Couldn’t save your character.');
  state.write = 200;
  await pick(page, 'Try again').click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(state.data.character).toMatch(/^duck\.yellow\./);
});

test('trying on many at once saves the last one, not each', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/character');
  await expect(pick(page, 'Duck')).toBeVisible();
  const before = state.saves;
  await page.evaluate(() => { for (const name of ['Cat', 'Duck', 'Robot', 'Axolotl', 'Cat', 'Duck', 'Bunny']) [...document.querySelectorAll('main button')].find(b => b.textContent === name)!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  expect(state.data.character).toMatch(/^bunny\./);
  expect(state.saves - before).toBeLessThanOrEqual(2);
});

test('the site’s own security rules let the camera and the face model run, and nothing else new', () => {
  expect(header('Permissions-Policy')).toBe('camera=(self), microphone=(self), geolocation=()');
  const scripts = header('Content-Security-Policy').split(';').find(d => d.trim().startsWith('script-src'))!;
  expect(scripts).toContain("'wasm-unsafe-eval'");
  expect(scripts).not.toContain("'unsafe-eval'");
});

test('the camera: on only when asked, read here, nothing sent, and off again on leaving', async ({ page }) => {
  test.setTimeout(60_000);
  await setup(page);
  await canDraw(page);
  // Under the live site's own rules, so a rule that blocks the camera fails here and not on somastudy.app.
  await page.route(u => u.pathname === '/character', async route => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': header('Content-Security-Policy'), 'permissions-policy': header('Permissions-Policy') } });
  });
  // The analytics script is a different one, from another address, in development only.
  const sent: string[] = [], refused: string[] = [];
  page.on('console', m => { if (/Content Security Policy|Permissions policy/i.test(m.text()) && !/websocket|ws:|va\.vercel-scripts/i.test(m.text())) refused.push(m.text()); });
  // The page's own plan check, as on every page. Done before we start watching what is sent.
  const plan = page.waitForResponse('**/api/stripe');
  await page.goto('/character');
  await plan;
  await expect(pick(page, 'Try it with your camera')).toBeVisible();
  expect(await cameraOn(page)).toBe(0);

  page.on('request', r => { if (r.method() !== 'GET' || !r.url().startsWith('http://127.0.0.1:5179/')) sent.push(`${r.method()} ${r.url()}`); });
  await pick(page, 'Try it with your camera').click();
  // The made-up camera shows no face: getting this far means the model loaded and looked.
  await expect(page.getByText('Can’t see a face. Move into the light, or closer.')).toBeVisible({ timeout: 35_000 });
  expect(await cameraOn(page)).toBe(1);
  await page.waitForTimeout(1000);
  expect(sent.filter(s => !s.includes('soma-regression.supabase.co'))).toEqual([]);
  expect(refused).toEqual([]);

  await pick(page, 'Turn camera off').click();
  await expect(camera(page)).toBeHidden();
  expect(await cameraOn(page)).toBe(0);

  await pick(page, 'Try it with your camera').click();
  await expect.poll(() => cameraOn(page)).toBe(1);
  const track = await camera(page).evaluateHandle((v: HTMLVideoElement) => (v.srcObject as MediaStream).getTracks()[0]);
  await page.getByRole('button', { name: 'Tasks', exact: true }).click();
  await expect(page).toHaveURL(/\/tasks$/);
  // The address changes a moment before the page does.
  await expect.poll(() => track.evaluate(t => t.readyState), { timeout: 2000 }).toBe('ended');
});

test('where 3D can’t run, a letter stands in, the choices still work and no camera is offered', async ({ page }) => {
  await setup(page);
  await page.goto('/character');
  await expect(page.getByText('This browser can’t show characters in 3D')).toBeVisible();
  await expect(pick(page, 'Try it with your camera')).toHaveCount(0);
  const drawn = () => page.getByRole('img', { name: /Your character/ }).evaluate((c: HTMLCanvasElement) => [...c.getContext('2d')!.getImageData(100, 20, 1, 1).data]);
  const green = await drawn();
  expect(green[3]).toBe(255);
  await pick(page, 'Coral').click();
  await expect.poll(drawn).not.toEqual(green);
});

test('every creature is really drawn, by a slow stand-in for a graphics chip', async ({ page }) => {
  test.setTimeout(60_000);
  await setup(page);
  // view.ts asks for a real graphics chip; let it have the software one here.
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: Record<string, unknown>) {
      const c = get.call(this, kind as '2d', kind === 'webgl2' ? { ...options, failIfMajorPerformanceCaveat: false } : options) as unknown as WebGL2RenderingContext | null;
      if (c && kind === 'webgl2') { const ask = c.getExtension.bind(c); c.getExtension = ((n: string) => n === 'WEBGL_debug_renderer_info' ? null : ask(n)) as typeof c.getExtension; }
      return c;
    } as typeof get;
  });
  const wrong: string[] = [];
  page.on('console', m => { if (m.type() === 'error' && /THREE|shader|character/i.test(m.text())) wrong.push(m.text()); });
  await page.goto('/character');
  // Each picture has a creature in it: many colors, on a clear background.
  await expect.poll(() => page.locator('main li canvas').evaluateAll(list => (list as HTMLCanvasElement[]).map(c => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, seen = new Set<number>();
    for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 250) seen.add((d[i] >> 4 << 8) | (d[i + 1] >> 4 << 4) | d[i + 2] >> 4);
    return seen.size > 30 && d[3] === 0;
  })), { timeout: 50_000 }).toEqual([true, true, true, true, true, true]);
  expect(wrong).toEqual([]);
});

test('on a slow computer the page still answers while the camera is read', async ({ page }) => {
  test.setTimeout(45_000);
  await setup(page);
  await canDraw(page);
  // A face model that takes a third of a second to look at each picture.
  await page.route('**/@mediapipe_tasks-vision.js*', r => r.fulfill({ contentType: 'text/javascript', body: `
    const slow = { detectForVideo() { const t = performance.now(); while (performance.now() - t < 300); window.looks = (window.looks ?? 0) + 1; return { facialTransformationMatrixes: [], faceBlendshapes: [], faceLandmarks: [], landmarks: [] }; } };
    export const FaceLandmarker = { createFromOptions: async () => slow }, PoseLandmarker = { createFromOptions: async () => slow };` }));
  await page.goto('/character');
  await pick(page, 'Try it with your camera').click();
  await page.waitForFunction(() => ((window as unknown as { looks?: number }).looks ?? 0) > 1);
  // How much of the time the page is free to do anything else.
  const free = await page.evaluate(() => new Promise<number>(done => {
    const w = window as unknown as { looks: number }, from = performance.now(), had = w.looks;
    setTimeout(() => done(1 - (w.looks - had) * 300 / (performance.now() - from)), 3000);
  }));
  expect(free).toBeGreaterThan(.4);
});

test('a camera that is blocked says how to allow it', async ({ page }) => {
  await setup(page);
  await canDraw(page);
  await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError')); });
  await page.goto('/character');
  await pick(page, 'Try it with your camera').click();
  await expect(page.getByText('The camera is blocked.')).toBeVisible();
  await expect(pick(page, 'Try it with your camera')).toBeVisible();
});

test('fits a phone, light and dark', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, {}, { theme: 'dark' });
  await page.goto('/character');
  for (const tab of ['Character', 'Face', 'Outfit', 'Scene']) {
    await pick(page, tab).click();
    expect(await page.getByRole('main').evaluate(m => m.scrollWidth - m.clientWidth), tab).toBeLessThanOrEqual(0);
  }
  await expect(pick(page, 'Surprise me')).toBeVisible();
});
