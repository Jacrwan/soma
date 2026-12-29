import { test, expect } from '@playwright/test';
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { ALL } from '../src/components/DesignLab/options';
import { SEASON } from '../src/components/DesignLab/fixtures';
import { SCHOOLS } from '../src/components/DesignLab/schools';
import { REST, me, puppet, read, settle, type Level } from '../src/components/DesignLab/pose';
import { cage, head as skinOf } from '../src/components/DesignLab/three/cage';
import { head, tone } from '../src/components/DesignLab/three/heads';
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

test('real desks: the camera is off until asked, and without a graphics chip the page says so', async ({ page }) => {
  await page.goto('/design-lab/rooms-5');
  await expect(page.getByText('this browser can’t draw 3D')).toBeVisible();
  expect(await page.locator('aside video').evaluate(v => (v as HTMLVideoElement).srcObject)).toBeNull();
  await expect(page.locator('[data-found]')).toHaveCount(0);
});

test('real desks: a frame is used only with the head hidden; no head means a pause, then a blur', async ({ page }) => {
  await page.goto('/design-lab');
  const got = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p), { sitter } = await load('/src/components/DesignLab/three/desk.ts'), { shown } = await load('/src/components/DesignLab/three/seats.ts');
    // A "camera" of fine black and white checks: any part left alone keeps its hard edges.
    const cam = Object.assign(document.createElement('canvas'), { width: 640, height: 360 }), c = cam.getContext('2d')!; Object.assign(cam, { videoWidth: 640, videoHeight: 360 });
    for (let y = 0; y < 360; y += 4) for (let x = 0; x < 640; x += 4) { c.fillStyle = (x + y) / 4 % 2 ? '#fff' : '#000'; c.fillRect(x, y, 4, 4); }
    const person = (nose: number, ears: number, shoulders: number) => { const l = Array.from({ length: 33 }, () => ({ x: .5, y: .5, z: 0, visibility: 1 })); l[0].y = nose; l[7] = { ...l[7], x: .54, y: ears }; l[8] = { ...l[8], x: .46, y: ears }; l[11] = { ...l[11], x: .62, y: shoulders }; l[12] = { ...l[12], x: .38, y: shoulders }; return l; };
    let body: unknown[] = []; const see = { face: { detectForVideo: () => ({ faceLandmarks: [] }) }, body: { detectForVideo: () => ({ landmarks: body }) }, cut: { segmentForVideo: (_: unknown, __: number, done: (r: unknown) => void) => done({ confidenceMasks: [{ width: 256, height: 144, getAsFloat32Array: () => new Float32Array(256 * 144).fill(1) }] }) } };
    const you = sitter(see), edges = (x: number, y: number) => { const d = you.shot.pic.getContext('2d')!.getImageData(x, y, 24, 24).data; let lo = 255, hi = 0; for (let i = 0; i < d.length; i += 4) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); } return hi - lo; };
    const now = () => ({ face: edges(308, 90), desk: edges(308, 310) }), out: Record<string, unknown> = {};
    out.nobody = [you.take(cam, 0, false), now()];
    body = [person(.3, .25, .45)]; out.upright = [you.take(cam, 2000, false), now()];
    out.waits = [shown({ shot: () => you.shot, wears: { ready: false } }) === null, shown({ shot: () => you.shot, wears: { ready: true } }) === you.shot];
    body = []; out.lost = you.take(cam, 2500, false); out.gone = [you.take(cam, 3100, false), now()];
    body = [person(.5, .4, .4)]; out.bent = you.take(cam, 4000, false);
    body = [person(.7, .8, .4)]; out.nonsense = you.take(cam, 9000, false);
    out.deskOnly = you.take(cam, 9100, true); return out;
  }) as Record<string, [string, { face: number; desk: number }]>;
  expect(got.nobody[0]).toBe('hidden'); expect(got.nobody[1].face).toBeLessThan(60); expect(got.nobody[1].desk).toBeLessThan(60);
  // Head smudged, desk untouched.
  expect(got.upright[0]).toBe('body'); expect(got.upright[1].face).toBeLessThan(60); expect(got.upright[1].desk).toBe(255);
  // And nobody is drawn before the character's head is there to wear.
  expect(got.waits).toEqual([true, true]);
  expect(got.lost).toBe('held'); expect(got.gone[0]).toBe('hidden'); expect(got.gone[1].desk).toBeLessThan(60);
  // Nose below the shoulders is how people read. Ears far below them is not a person at a desk.
  expect(got.bent).toBe('body'); expect(got.nonsense).toBe('hidden'); expect(got.deskOnly).toBe('desk');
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
  // Quiet talking barely drops the jaw, and still has to show. So do lips that part with the teeth together, and "oh".
  expect(read({ jawOpen: .12 }, at(0), level).mouth).toBeGreaterThan(.3); expect(read({}, at(0), level).mouth).toBe(0);
  expect(read({ mouthLowerDownLeft: .6, mouthLowerDownRight: .6, mouthUpperUpLeft: .4, mouthUpperUpRight: .4 }, at(0), level).mouth).toBeGreaterThan(.2);
  expect(read({ mouthFunnel: .8 }, at(0), level).oh).toBe(1);
  // Bent over a book one eye is half hidden. That isn't a wink.
  const bent = read({ eyeBlinkLeft: .8, eyeBlinkRight: .3 }, at(0, .4), { nod: 0, turn: 0 }); expect(bent.left).toBeCloseTo(bent.right);
  // And the character follows it.
  me.seen = { ...REST, turn: -.8, mouth: 1 }; const p = puppet('me'); for (let t = 16; t < 800; t += 16) p.step(t, false); me.seen = null;
  expect(p.now.turn).toBeLessThan(-.7); expect(p.now.mouth).toBeGreaterThan(.95);
});

test('expressions: surprised, sad and angry read as themselves, and tears come only after a sad moment', () => {
  const on = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], down = [1, 0, 0, 0, 0, 1, 0, 0, 0, -Math.sin(.6), Math.cos(.6), 0, 0, 0, 0, 1], both = (n: string, v: number) => ({ [`${n}Left`]: v, [`${n}Right`]: v });
  const is = (s: Record<string, number>, level: Level = { nod: 0, turn: 0 }, m = on) => { const f = read(s, m, level); return (['sad', 'wow', 'mad'] as const).filter(k => f[k] > .5).join() || (f.smile > .5 ? 'smile' : 'resting'); };
  // Numbers like the ones real faces gave the model.
  const wow = { browInnerUp: .67, ...both('browOuterUp', .59), ...both('eyeWide', .12), jawOpen: .42 }, sad = { browInnerUp: .4, ...both('browOuterUp', .2), corners: -.1 }, mad = { ...both('browDown', .69), ...both('eyeSquint', .8) };
  expect(is({})).toBe('resting'); expect(is(wow)).toBe('wow'); expect(is(sad)).toBe('sad'); expect(is(mad)).toBe('mad'); expect(is({ ...both('mouthSmile', .8), jawOpen: .5 })).toBe('smile');
  // Talking, or raising your brows with your mouth shut, is neither.
  expect(is({ jawOpen: .4 })).toBe('resting'); expect(is({ browInnerUp: .5, ...both('browOuterUp', .5) })).toBe('resting');
  // Bent over a book, low brows are only the angle.
  expect(is(mad, { nod: 0, turn: 0 }, down)).toBe('resting'); expect(is(sad, { nod: 0, turn: 0 }, down)).toBe('resting');
  // Somebody whose face rests low isn't sad or angry all day, and can still be both.
  const low: Level = { nod: 0, turn: 0 }, usual = { ...both('browDown', .28), corners: -.06 }; for (let n = 1; n <= 24; n++) settle(low, usual, n);
  expect(is(usual, low)).toBe('resting'); expect(is({ ...usual, ...both('browDown', .9) }, low)).toBe('mad'); expect(is({ ...usual, corners: -.13 }, low)).toBe('sad');
  // A frown for the first second doesn't make frowning normal.
  const began: Level = { nod: 0, turn: 0 }; for (let n = 1; n <= 24; n++) settle(began, { ...both('browDown', .9), corners: -.2 }, n); expect(is({ ...both('browDown', .9) }, began)).toBe('mad'); expect(is({ corners: -.13 }, began)).toBe('sad');
  const p = puppet('me'); me.seen = { ...REST, sad: 1 }; let t = 16; const run = (ms: number) => { for (const end = t + ms; t < end; t += 16) p.step(t, false); };
  run(800); expect(p.now.sad).toBeGreaterThan(.9); expect(p.now.cry).toBeLessThan(.05); run(3000); expect(p.now.cry).toBeGreaterThan(.8);
  me.seen = { ...REST }; run(3500); expect(p.now.cry).toBeLessThan(.1); me.seen = null;
});

test('every soft head is one clean mesh whose lids cover the eye and whose mouth really opens', () => {
  for (const kind of ['frog', 'axolotl', 'cat', 'bunny', 'duck'] as const) {
    const plan = head(kind, tone(.7, .1, 140), .03).plan!, c = cage(plan), skin = skinOf(c, 2), { at: [ex, ey, ez], r, out } = plan.eye, names: string[] = skin.userData.names;
    // Four-sided faces all over, a light mesh, and the same left and right.
    expect(c.faces.filter(f => f.length !== 4).length, `${kind}: only the back of the mouth is not a square`).toBeLessThanOrEqual(1); expect(c.faces.length).toBeLessThan(2000);
    for (const p of c.pts) expect(Math.min(...c.pts.map(q => Math.hypot(p.at[0] + q.at[0], p.at[1] - q.at[1], p.at[2] - q.at[2]))), `${kind} mirrors`).toBeLessThan(.01);
    const rest = skin.getAttribute('position').array, posed = (pose: Record<string, number>) => { const at = Float32Array.from(rest); for (const [n, k] of Object.entries(pose)) { const m = skin.morphAttributes.position![names.indexOf(n)].array; for (let i = 0; i < at.length; i++) at[i] += m[i] * k; } return at; };
    const look = (pose: Record<string, number>) => { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(posed(pose), 3)); g.setIndex(skin.index); const m = new Mesh(g, new MeshBasicMaterial({ side: DoubleSide })); return (from: Vector3, way: Vector3) => new Raycaster(from, way).intersectObject(m)[0]?.distance ?? 99; };
    // How much of the eyeball can be seen, looking straight at it.
    const seen = (pose: Record<string, number>) => { const hit = look(pose), way = new Vector3(-Math.sin(out), 0, -Math.cos(out)), side = new Vector3(Math.cos(out), 0, -Math.sin(out)); let n = 0; for (let x = -.6; x <= .61; x += .15) for (let y = -.6; y <= .61; y += .15) { const from = new Vector3(ex, ey, ez).addScaledVector(side, x * r).addScaledVector(way, -2); from.y += y * r; if (hit(from, way) > 2 - r * Math.sqrt(1 - x * x - y * y)) n++; } return n / 81; };
    const open = seen({}), half = seen({ blinkR2: 1 }); expect(open, `${kind} open`).toBeGreaterThan(.9); expect(half, `${kind} halfway`).toBeLessThan(open); expect(half).toBeGreaterThan(.05); expect(seen({ blinkR3: 1 }), `${kind} closed`).toBe(0);
    // Down the middle of the lips: shut there is skin right away, open there is a mouth behind it.
    const { y, line } = plan.mouth, ahead = new Vector3(0, 0, -1), deep = (pose: Record<string, number>, down: number) => look(pose)(new Vector3(0, y + line(0) - down, 3), ahead);
    expect(deep({ jaw: 1 }, .1) - deep({}, .1), `${kind} mouth`).toBeGreaterThan(.15);
  }
});

test('only previews of the lab may use the camera; the real site still blocks it', () => {
  const { headers } = JSON.parse(readFileSync('vercel.json', 'utf8')) as { headers: { source: string; has?: { type: string; value: string }[]; headers: { key: string; value: string }[] }[] };
  const allow = headers.filter(h => h.headers.some(x => x.key === 'Permissions-Policy' && x.value.includes('camera=(self)')));
  expect(allow.map(h => [h.source, h.has])).toEqual([['/design-lab(.*)', [{ type: 'host', value: '.*\\.vercel\\.app' }]]]);
  const value = (h: typeof headers[0], key: string) => h.headers.find(x => x.key === key)!.value;
  expect(value(headers[0], 'Permissions-Policy')).toContain('camera=()');
  // The face tracker's library tries to send Google usage counts. No page may reach that address.
  for (const h of [headers[0], allow[0]]) expect(value(h, 'Content-Security-Policy').match(/connect-src ([^;]*)/)![1]).not.toMatch(/odml|\*\.googleapis|(^|\s)(\*|https:)(\s|$)/);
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
