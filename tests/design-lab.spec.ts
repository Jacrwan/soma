import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { ALL } from '../src/components/DesignLab/options';
import { SEASON } from '../src/components/DesignLab/fixtures';
import { SCHOOLS } from '../src/components/DesignLab/schools';
import { REST, me, puppet, read } from '../src/components/DesignLab/pose';
import { land, ownersAt, simulate, tileOf } from '../src/components/DesignLab/map/engine';
import { GRID } from '../src/components/DesignLab/map/usTiles';

// A pretend camera, so no test ever needs a real one.
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

/** The mockups at /design-lab (2026-12-28): made-up data, no backend, both sizes. */
const files = (dir: string): string[] => readdirSync(dir).flatMap(n => { const p = `${dir}/${n}`; return statSync(p).isDirectory() ? files(p) : [p]; });

test('the lab imports nothing from the app, so it can never reach storage', () => {
  for (const f of files('src/components/DesignLab').filter(p => /\.tsx?$/.test(p)))
    for (const [, from] of readFileSync(f, 'utf8').matchAll(/from '(\.[^']+)'|import\('(\.[^']+)'\)/g))
      expect(from ?? '', f).not.toMatch(/\.\.\/(\.\.\/)?(lib|contexts|hooks|DashboardV2|shared|UI)\b/);
});

for (const width of [1440, 390]) {
  test(`every option opens at ${width} with no backend request, error or sideways scroll`, async ({ page }) => {
    test.setTimeout(60_000);
    const bad: string[] = [];
    page.on('request', r => { if (/supabase|\/api\//.test(r.url())) bad.push(r.url()); });
    page.on('pageerror', e => bad.push(e.message));
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto('/design-lab');
    for (const o of ALL) await expect(page.locator(`a[href^="/design-lab/${o.id}?"]`)).toBeVisible();
    for (const o of ALL) {
      await page.goto(`/design-lab/${o.id}`);
      await expect(page.getByRole('toolbar', { name: 'Design lab' })).toContainText(o.label);
      await expect(page.getByRole('heading').first()).toBeAttached();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), o.id).toBe(true);
    }
    expect(bad).toEqual([]);
  });
}

test('finishing a session adds its minutes to the school; the theme and school stay in the address', async ({ page }) => {
  await page.goto('/design-lab/dashboard-a?theme=b&school=stanford&mode=dark');
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('status')).toHaveText(/^4\d min added for Stanford$/);
  await expect(page).toHaveURL(/theme=b&mode=dark&school=stanford/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('your character: what you choose follows you into the rooms and the address', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/design-lab/character');
  const mine = page.getByRole('img', { name: /^Your character/ });
  await page.getByRole('button', { name: 'Axolotl' }).click();
  await page.getByRole('button', { name: 'Outfit', exact: true }).click();
  await page.getByRole('button', { name: 'Crown' }).click();
  await expect(mine).toHaveAttribute('data-kind', 'axolotl');
  await expect(page).toHaveURL(/me=axolotl\..*\.crown\./);
  await page.getByRole('link', { name: 'Use it in a room' }).click();
  await expect(page.locator('[data-plan="hall"]')).toHaveAttribute('data-kind', 'axolotl');
  await page.reload();
  await expect(page.locator('[data-plan="hall"]')).toHaveAttribute('data-kind', 'axolotl');
});

test('the 3D character is really drawn', async ({ page }) => {
  test.setTimeout(120_000);
  // This browser has no graphics chip. Let the 3D draw anyway, slowly, so the test sees it.
  await page.addInitScript(() => { const get = WebGL2RenderingContext.prototype.getExtension; WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) { return name === 'WEBGL_debug_renderer_info' ? null : get.call(this, name); } as typeof get; });
  await page.goto('/design-lab/character?me=axolotl.pink.brown.crown.none.puffer.violet.night');
  const mine = page.getByRole('img', { name: /^Your character/ });
  // Solid in the middle: not an empty box, and not the letter shown where 3D can't run.
  await expect.poll(() => mine.evaluate(e => { const c = e as HTMLCanvasElement; return c.width ? c.getContext('2d')!.getImageData(c.width / 2, c.height / 2, 1, 1).data[3] : 0; }), { timeout: 100_000 }).toBe(255);
  await expect(mine).not.toHaveAttribute('data-flat');
});

test('without a graphics chip the rooms still open, as names, and say why', async ({ page }) => {
  await page.goto('/design-lab/rooms-1');
  await expect(page.getByText('this browser can’t draw 3D')).toBeVisible();
  await expect(page.getByText('Mina')).toBeVisible();
  await page.getByRole('button', { name: 'Take seat 5' }).click();
  await expect(page.getByRole('button', { name: 'Take seat 3' })).toBeVisible();
});

test('the camera is off until you turn it on, reads on this device only, and stops when you say', async ({ page, context }) => {
  test.setTimeout(90_000);
  const out: string[] = [], origin = 'http://127.0.0.1';
  page.on('request', r => { if (/^(http|ws)/.test(r.url()) && !r.url().startsWith(origin) && !/fonts\.g/.test(r.url())) out.push(r.url()); if (r.method() !== 'GET') out.push(`${r.method()} ${r.url()}`); });
  await page.goto('/design-lab/rooms-2');
  const sent = page.locator('aside dd'), video = page.locator('aside video'), playing = () => video.evaluate(v => !!(v as HTMLVideoElement).srcObject);
  await expect(sent).toHaveText(['nothing', 'nothing', 'nothing', 'nothing', 'nothing', 'never']);
  expect(await playing()).toBe(false);
  // Said no: it says how to change that.
  await page.evaluate(() => { const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); let first = true; navigator.mediaDevices.getUserMedia = c => first ? (first = false, Promise.reject(new DOMException('', 'NotAllowedError'))) : ask(c); });
  await page.getByRole('button', { name: 'Turn camera on' }).click();
  await expect(page.locator('aside')).toContainText('The camera is blocked');
  // The browser's test camera is a moving pattern, so the tracker runs and rightly finds nobody.
  await context.grantPermissions(['camera']);
  await page.getByRole('button', { name: 'Turn camera on' }).click();
  await expect(page.locator('aside')).toContainText('Can’t see a face', { timeout: 60_000 });
  expect(await playing()).toBe(true);
  await page.getByRole('button', { name: 'Turn camera off' }).click();
  await expect(sent).toHaveText(['nothing', 'nothing', 'nothing', 'nothing', 'nothing', 'never']);
  expect(await playing()).toBe(false);
  expect(out).toEqual([]);
});

test('camera readings become your face the way a mirror shows it', () => {
  const at = (yaw: number, pitch = 0) => [Math.cos(yaw), 0, -Math.sin(yaw), 0, 0, 1, 0, 0, Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch), 0, 0, 0, 0, 1], level = { nod: 0, turn: 0 };
  // Turning to your own left is the picture's right, and a mirror's left.
  expect(read({}, at(.5), level).turn).toBeLessThan(-.5);
  expect(read({}, at(-.5), level).turn).toBeGreaterThan(.5);
  expect(read({}, at(0, .3), level).nod).toBeGreaterThan(.5);
  // A laptop below your face: how you sit counts as straight ahead.
  expect(read({}, at(0, .3), { nod: read({}, at(0, .3), level).raw.nod, turn: 0 }).nod).toBeCloseTo(0);
  const wink = read({ eyeBlinkLeft: .7, eyeBlinkRight: .25 }, at(0), level);
  expect(wink.left).toBe(0); expect(wink.right).toBe(1);
  const talk = read({ jawOpen: .5, mouthSmileLeft: .8, mouthSmileRight: .8 }, at(0), level);
  expect(talk.mouth).toBeGreaterThan(.7); expect(talk.smile).toBe(1);
  // And the character follows it.
  me.seen = { ...REST, turn: -.8, mouth: 1 }; const p = puppet('me'); for (let t = 16; t < 800; t += 16) p.step(t, false); me.seen = null;
  expect(p.now.turn).toBeLessThan(-.7); expect(p.now.mouth).toBeGreaterThan(.95);
});

test('only previews of the lab may use the camera; the real site still blocks it', () => {
  const { headers } = JSON.parse(readFileSync('vercel.json', 'utf8')) as { headers: { source: string; has?: { type: string; value: string }[]; headers: { key: string; value: string }[] }[] };
  const allow = headers.filter(h => h.headers.some(x => x.key === 'Permissions-Policy' && x.value.includes('camera=(self)')));
  expect(allow.map(h => [h.source, h.has])).toEqual([['/design-lab(.*)', [{ type: 'host', value: '.*\\.vercel\\.app' }]]]);
  const value = (h: typeof headers[0], key: string) => h.headers.find(x => x.key === key)!.value;
  expect(value(headers[0], 'Permissions-Policy')).toContain('camera=()');
  // The lab's page rules are the site's own, plus running the face tracker.
  expect(value(allow[0], 'Content-Security-Policy').replace(" 'wasm-unsafe-eval'", '')).toBe(value(headers[0], 'Content-Security-Policy'));
});

test('map: land follows the season total, campuses are never taken, and the same hours give the same map', () => {
  const teams = [SCHOOLS.berkeley, SCHOOLS.stanford], campuses = teams.map(t => t.campus);
  const even = simulate(teams.map(t => SEASON[t.id]), campuses), uneven = simulate([SEASON.berkeley, SEASON.stanford.map(h => h / 2)], campuses);
  expect([...simulate(teams.map(t => SEASON[t.id]), campuses).cell]).toEqual([...even.cell]);
  // Week 1 stays around the Bay; the last week fills the map.
  expect(even.counts[0][0] + even.counts[0][1]).toBeLessThan(200);
  expect(even.counts[15][0] + even.counts[15][1]).toBe(GRID.land);
  const [a, b] = uneven.counts[15];
  expect(a / b).toBeGreaterThan(1.7);
  for (const sim of [even, uneven]) for (let w = 1; w <= 16; w++) {
    const own = ownersAt(sim, w);
    campuses.forEach((c, i) => { const [x, y] = tileOf(...c); expect(own[Math.floor(y) * GRID.width + Math.floor(x)]).toBe(i + 1); });
  }
  const own = ownersAt(even, 16), map = land();
  expect(own.some((o, i) => o > 0 && map[i] === 0)).toBe(false);
});
