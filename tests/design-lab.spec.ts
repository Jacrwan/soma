import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { ALL } from '../src/components/DesignLab/options';
import { SEASON } from '../src/components/DesignLab/fixtures';
import { SCHOOLS } from '../src/components/DesignLab/schools';
import { land, ownersAt, simulate, tileOf } from '../src/components/DesignLab/map/engine';
import { GRID } from '../src/components/DesignLab/map/usTiles';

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

test('your character: what you choose follows you into the rooms and the address, and it moves with you', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/design-lab/character');
  const mine = page.getByRole('img', { name: /^Your character/ });
  await page.getByRole('button', { name: 'Ghost' }).click();
  await page.getByRole('button', { name: 'Outfit', exact: true }).click();
  await page.getByRole('button', { name: 'Crown' }).click();
  await expect(mine).toHaveAttribute('data-kind', 'ghost');
  await expect(page).toHaveURL(/me=ghost\..*\.crown\./);
  // The pointer stands in for a head: left, then right.
  const turn = () => mine.evaluate(e => Number((e as unknown as SVGElement).style.getPropertyValue('--t')));
  const box = (await mine.boundingBox())!;
  await page.mouse.move(box.x + 5, box.y + 100); await expect.poll(turn).toBeLessThan(-.4);
  await page.mouse.move(box.x + box.width - 5, box.y + 100); await expect.poll(turn).toBeGreaterThan(.4);
  await page.getByRole('link', { name: 'Use it in a room' }).click();
  await expect(page.locator('figure[data-me] svg')).toHaveAttribute('data-kind', 'ghost');
  // Camera off: nothing is read, and nothing is sent.
  await page.getByRole('button', { name: 'Turn camera off' }).click();
  await expect(page.locator('aside dd')).toHaveText(['nothing', 'nothing', 'nothing', 'nothing', 'never']);
  await page.reload();
  await expect(page.locator('figure[data-me] svg')).toHaveAttribute('data-kind', 'ghost');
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
