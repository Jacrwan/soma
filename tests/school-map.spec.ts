import { test, expect, type Page } from '@playwright/test';
import { CAMPUSES, HOME, land, mapSeason, movesAt, ownersAt, simulate, tileOf, type Season } from '../src/lib/schoolMap';
import { GRID, STATES } from '../src/data/usTiles';
import type { Race } from '../src/lib/schoolRace';

/**
 * The school map (2026-12-29). The five rules the owner approved, checked on
 * the map itself, then the page.
 */
const B = 'berkeley.edu', S = 'stanford.edu';
const campuses: [number, number][] = [CAMPUSES[B], CAMPUSES[S]];
const run = (berkeley: number[], stanford: number[], live = false) => simulate([berkeley, stanford], campuses, live);
const size = (sim: Season, week: number) => { const n = [0, 0]; for (const o of ownersAt(sim, week)) if (o) n[o - 1]++; return n; };
const distance = (i: number, c: [number, number]) => { const [x, y] = tileOf(...c); return Math.hypot(i % GRID.width + .5 - x, Math.floor(i / GRID.width) + .5 - y); };
/** The tiles around each campus: whose they are at the start. */
const around = () => [...ownersAt(run([], []), 0)].flatMap((o, i) => o ? [[i, o]] : []);

test('the map is the lower 48 states, and both campuses are on land in California', () => {
  const map = land();
  expect(map.filter(Boolean).length).toBe(GRID.land);
  expect(new Set(map.filter(Boolean)).size).toBe(STATES.length);
  // The same start for both, though one of them is on the water.
  expect(size(run([], []), 0)).toEqual([HOME, HOME]);
  for (const [i] of around()) expect(STATES[map[i] - 1]).toBe('California');
});

test('rule 1: an hour is a tile, nearest to campus first', () => {
  const sim = run([500], [200], true);
  expect(size(sim, 1)).toEqual([HOME + 500, HOME + 200]);
  // Still around home: 700 tiles can't be spread over the state.
  ownersAt(sim, 1).forEach((o, i) => { if (o) expect(distance(i, campuses[o - 1])).toBeLessThan(45); });
});

test('rule 2: a school next to a far bigger one still gets all its land, by going around', () => {
  const sim = run([6000], [600], true);
  expect(size(sim, 1)).toEqual([HOME + 6000, HOME + 600]);
});

test('rule 3: the week’s winner takes border tiles, more for a bigger win; a tie or an unfinished week moves nothing', () => {
  const taken = (b: number, s: number, live = false) => { const sim = run([1000, b], [1000, s], live); return [sim.winner[1], sim.taken[1]]; };
  const [close, big] = [taken(1000, 980), taken(1000, 800)];
  expect(close[0]).toBe(0); expect(big[0]).toBe(0);
  expect(close[1]).toBeGreaterThan(0);
  expect(big[1]).toBeGreaterThan(close[1] * 2);
  expect(taken(800, 1000)[0]).toBe(1);
  expect(taken(1000, 1000)).toEqual([-1, 0]);
  expect(taken(1000, 800, true)).toEqual([-1, 0]);
  // What one gains the other loses.
  const sim = run([1000, 1000], [1000, 800]), n = sim.taken[1], before = sim.counts[1];
  const grown = [0, 0]; const own = new Uint8Array(ownersAt(sim, 1)); for (let i = sim.fought[0]; i < sim.grown[1]; i++) own[sim.cell[i]] = sim.owner[i];
  for (const o of own) if (o) grown[o - 1]++;
  expect(before).toEqual([grown[0] + n, grown[1] - n]);
});

test('rule 4: with no open land left, land goes back to the school whose hours earned it, week by week', () => {
  // Berkeley fills the country, then both study the same: no week has a winner, but Stanford has earned more than it holds.
  const even = Array(8).fill(30_000), sim = run([130_000, ...even], [1000, ...even]);
  const held = sim.counts.map(c => c[1]), last = held.length - 1;
  expect(sim.winner.slice(1).every(w => w === -1)).toBe(true);
  for (let w = 2; w <= last; w++) expect(held[w]).toBeGreaterThan(held[w - 1]);
  expect(held[last]).toBeGreaterThan(held[0] * 15);
  // Never past what it earned.
  expect(held[last]).toBeLessThanOrEqual(Math.ceil(GRID.land * (241_000 + HOME) / (611_000 + 2 * HOME)));
  expect(sim.counts[last][0] + held[last]).toBe(GRID.land);
});

test('rule 5: the tiles around a campus are never taken, however lopsided it gets', () => {
  for (const [b, s] of [[[4000, 9000, 9000], [3, 0, 1]], [[0, 2, 0], [5000, 8000, 9000]], [[90_000, 90_000], [10, 10]]]) {
    const own = ownersAt(run(b, s), b.length);
    for (const [i, o] of around()) expect(own[i]).toBe(o);
  }
});

test('later weeks never change what earlier ones looked like', () => {
  const b = [1212, 1320, 1388, 900], s = [1140, 1356, 1421, 1700], three = run(b.slice(0, 3), s.slice(0, 3)), four = run(b, s);
  for (const w of [0, 1, 1.4, 2, 2.9, 3]) expect(movesAt(four, w)).toBe(movesAt(three, w));
  expect(ownersAt(four, 3)).toEqual(ownersAt(three, 3));
});

const race = (over: Partial<Race> = {}): Race => ({
  today: '2027-02-05', season: 'Spring 2027', starts: '2027-01-19', ends: '2027-05-14', next_day: '2027-02-05', my_school: B,
  schools: [{ school: B, need: 0, hours: 3920, terms: [] }, { school: S, need: 0, hours: 3917, terms: [] }],
  weeks: [
    { week: '2027-01-18', ends: '2027-01-24', hours: { [B]: 1212, [S]: 1140 } },
    { week: '2027-01-25', ends: '2027-01-31', hours: { [B]: 1320, [S]: 1356 } },
    { week: '2027-02-01', ends: '2027-02-07', hours: { [B]: 1388, [S]: 1421 } },
  ],
  mine: { '2027-01-25': 36_000, '2027-02-01': 54_420 }, ...over,
});
const hidden = (r: Race): Race => ({ ...r, schools: [r.schools[0], { ...r.schools[1], need: 2, hours: null }], weeks: r.weeks.map(w => ({ ...w, hours: { ...w.hours, [S]: null } })) });

test('both schools’ students see the same map, and hidden hours show for neither', () => {
  const mine = race(), theirs = race({ my_school: S, schools: [...race().schools].reverse() });
  expect(mapSeason(theirs)).toEqual(mapSeason(mine));
  expect(mapSeason(mine)).toMatchObject({ schools: [B, S], hours: [[1212, 1320, 1388], [1140, 1356, 1421]], live: true });
  expect(mapSeason(hidden(mine))).toMatchObject({ hours: [[], []], live: false });
  // The last week counts as finished once its last day has passed, breaks included.
  expect(mapSeason(race({ today: '2027-02-08', next_day: '2027-02-15' }))!.live).toBe(false);
  expect(mapSeason(race({ schools: [{ school: 'ucla.edu', need: 0, hours: 1, terms: [] }, race().schools[1]] }))).toBeNull();
});

const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
async function setup(page: Page, answer: () => { status?: number; json: unknown }) {
  const asked: string[] = [];
  await page.addInitScript(user => localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user })), account);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const url = new URL(route.request().url()), name = url.pathname.split('/').pop()!;
    asked.push(name);
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (name === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light' } } });
    if (name === 'school_race') return route.fulfill(answer());
    return route.fulfill({ json: route.request().headers().accept?.includes('vnd.pgrst.object') ? null : [] });
  });
  await page.route('**/api/stripe', route => route.fulfill({ json: { status: 'active', schools: [] } }));
  await page.route('**/api/google-calendar-events', route => route.fulfill({ json: { events: [], incomplete: false } }));
  return asked;
}
const score = (page: Page) => page.getByRole('region', { name: 'Score' });
const map = (page: Page) => page.getByRole('application', { name: /^Map of the United States/ });
/** The map as it looks now, as a string to compare. */
const picture = (page: Page) => map(page).evaluate((c: HTMLCanvasElement) => c.toDataURL());

test('the season so far, week by week, and the student’s own tiles', async ({ page }) => {
  await setup(page, () => ({ json: race() }));
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page).toHaveTitle('School map | Soma');
  await expect(page.getByRole('heading', { name: 'Week 3, so far' })).toBeVisible();
  await expect(score(page)).toContainText('Berkeley3,920h');
  await expect(score(page)).toContainText('Stanford3,917h');
  await expect(score(page)).toContainText('When the week ends, the school with more hours in it takes border tiles.');
  await expect(page.getByText('25 tiles for Berkeley, from 25 hours of yours.')).toBeVisible();
  // One week back at a time on the slider, down to the start.
  const slider = page.getByRole('slider', { name: 'Week' }), now = await picture(page);
  await slider.press('ArrowLeft');
  await expect(page.getByRole('heading', { name: 'End of week 2' })).toBeVisible();
  await expect(score(page)).toContainText(/Stanford won week 2 and took \d+ border tiles\./);
  expect(await picture(page)).not.toBe(now);
  // Partway through a week the tiles keep up with the hours.
  await slider.fill('0.7');
  const tiles = Number((await score(page).getByText(/tiles/).first().innerText()).replace(/,/g, '').match(/\d+/)![0]);
  expect(tiles).toBeGreaterThan(1000); expect(tiles).toBeLessThan(1300);
  await slider.press('Home');
  await expect(page.getByRole('heading', { name: 'The start' })).toBeVisible();
  await expect(score(page)).toContainText('Both schools start on campus.');
  await expect(score(page)).toContainText('Berkeley0h21 tiles');
  await expect(score(page)).toContainText('Stanford0h21 tiles');
});

test('playing runs from the start to now, and stops there', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await setup(page, () => ({ json: race() }));
  await page.goto('/map');
  await page.getByRole('button', { name: 'Play the season' }).click();
  await expect(page.getByRole('heading', { name: 'End of week 1' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Week 3, so far' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play the season' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to the start' }).click();
  await expect(page.getByRole('heading', { name: 'The start' })).toBeVisible();
});

test('playing survives a first frame timed before the click, as browsers sometimes send', async ({ page }) => {
  await page.addInitScript(() => { const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = f => raf(t => f(t - 40)); });
  await setup(page, () => ({ json: race() }));
  await page.goto('/map');
  await page.getByRole('button', { name: 'Back to the start' }).click();
  await page.getByRole('button', { name: 'Play the season' }).click();
  await expect(page.getByRole('heading', { name: 'Week 2' })).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Play the season' })).toBeVisible();
});

test('zoom by button, key, scroll and drag; the page itself stays put', async ({ page }) => {
  await setup(page, () => ({ json: race() }));
  await page.goto('/map');
  const follow = page.getByRole('button', { name: 'Follow' }), first = await (await expect(follow).toHaveAttribute('aria-pressed', 'true'), picture(page));
  await page.getByRole('button', { name: 'California' }).click();
  const california = await picture(page);
  expect(california).not.toBe(first);
  await page.getByRole('button', { name: 'Zoom in' }).click();
  expect(await picture(page)).not.toBe(california);
  await expect(page.getByRole('button', { name: 'California' })).toHaveAttribute('aria-pressed', 'false');
  // Asking for the same place again goes back to it.
  await page.getByRole('button', { name: 'California' }).click();
  expect(await picture(page)).toBe(california);
  await map(page).press('ArrowRight');
  const right = await picture(page);
  expect(right).not.toBe(california);
  await map(page).hover({ position: { x: 700, y: 300 } });
  await page.mouse.wheel(0, -200);
  await expect.poll(() => picture(page)).not.toBe(right);
  const close = await picture(page);
  await page.mouse.wheel(0, 400);
  await expect.poll(() => picture(page)).not.toBe(close);
  expect(await page.getByRole('main').evaluate(m => m.scrollTop)).toBe(0);
  const out = await picture(page);
  await page.mouse.down(); await page.mouse.move(640, 260, { steps: 3 }); await page.mouse.up();
  expect(await picture(page)).not.toBe(out);
});

test('before the start, with too few people, and without a team', async ({ page }) => {
  let now = hidden(race({ today: '2026-12-29', next_day: '2027-01-19', weeks: [], mine: {} }));
  await setup(page, () => ({ json: now }));
  await page.goto('/map');
  await expect(page.getByRole('heading', { name: 'Starts Tuesday, January 19' })).toBeVisible();
  await expect(score(page)).toContainText('Stanford’s hours show once 2 more people join.');
  await expect(page.getByText('You’re on the Berkeley team. Your hours claim land from Jan 19.')).toBeVisible();
  await expect(page.getByRole('slider')).toHaveCount(0);
  now = { ...hidden(race()), my_school: null, mine: null };
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Week 3 is on' })).toBeVisible();
  // Not even the school that has enough people: alone, it would look like it was winning.
  await expect(score(page)).not.toContainText(/3,920|1,\d{3}/);
  await expect(page.getByRole('main').getByRole('link', { name: 'Join your school’s team' })).toHaveAttribute('href', '/team');
});

test('not set up yet, and a failed read with a way to try again', async ({ page }) => {
  let answer: { status?: number; json: unknown } = { status: 404, json: { code: 'PGRST202', message: 'Could not find the function' } };
  await setup(page, () => answer);
  await page.goto('/map');
  await expect(page.getByText('The race isn’t open yet. Come back soon.')).toBeVisible();
  answer = { status: 500, json: { message: 'secret detail' } };
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Couldn’t load the map.');
  await expect(page.getByText('secret detail')).toHaveCount(0);
  answer = { json: race() };
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Week 3, so far' })).toBeVisible();
});

test('switched off with the leaderboard: no page, no link, and nothing is asked', async ({ page }) => {
  // The dev server hands the build's flags to the page in this file.
  await page.route('**/vite/dist/client/env.mjs*', async route => {
    const r = await route.fetch(), text = await r.text(), off = text.replace(/("__SCHOOL_RACE_ENABLED__":\s*)true/, '$1false');
    expect(off).not.toBe(text);
    await route.fulfill({ response: r, body: off });
  });
  const asked = await setup(page, () => ({ json: race() }));
  await page.goto('/map');
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('button', { name: 'Customize' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Map', exact: true })).toHaveCount(0);
  expect(asked).not.toContain('school_race');
});

for (const width of [390, 1440]) test(`nothing runs off the page at ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await setup(page, () => ({ json: race() }));
  await page.goto('/map');
  await page.getByRole('button', { name: 'How land is won' }).click();
  await expect(page.getByRole('heading', { name: 'How land is won' })).toBeVisible();
  expect(await page.evaluate(() => { const m = document.querySelector('main')!; return Math.max(document.documentElement.scrollWidth - innerWidth, m.scrollWidth - m.clientWidth); })).toBeLessThanOrEqual(0);
});

test('the rules are out of the way until asked for, and Escape puts them back', async ({ page }) => {
  await setup(page, () => ({ json: race() }));
  await page.goto('/map');
  const ask = page.getByRole('button', { name: 'How land is won' }), rules = page.getByRole('region', { name: 'How land is won' });
  await expect(ask).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByText('Every hour a school studies claims one tile')).toHaveCount(0);
  await ask.click();
  await expect(rules).toContainText('Every hour a school studies claims one tile');
  await page.keyboard.press('Escape');
  await expect(rules).toHaveCount(0);
  await expect(ask).toBeFocused();
  // The map takes the whole page now.
  const box = (await map(page).boundingBox())!;
  expect(box.y).toBeLessThan(5); expect(box.height).toBeGreaterThan(500);
});
