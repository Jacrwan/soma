import { test, expect } from '@playwright/test';
import { REVIEWS } from '../src/components/Landing/reviews';
import { STEPS } from '../src/components/Landing/stage/steps';
import { between, current, place } from '../src/components/Landing/stage/timeline';
import { readFileSync } from 'node:fs';

/** The landing page (2026-12-04): Soma's own screens, played by scrolling. */
const at = (page: import('@playwright/test').Page, step: number, t: number) => page.evaluate(([s, t, n]) => {
  const st = document.querySelector<HTMLElement>('.ln-story')!;
  window.scrollTo(0, st.getBoundingClientRect().top + scrollY + (st.offsetHeight - innerHeight) * ((s + t) / n));
}, [step, t, STEPS.length]);

test('scrolling plays Soma: the screens change, the cursor moves and types, and scrolling back undoes it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.locator('.ln-story')).toBeAttached();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await at(page, 0, 0.3);
  const cursor = page.locator('.ln-story .ln-cursor');
  await expect(cursor).toBeAttached();
  const where = () => cursor.evaluate(e => (e as HTMLElement).style.transform);
  const first = await where();
  await at(page, 3, 0.45);
  await expect(page.locator('.ln-say[data-on] h2')).toHaveText(STEPS[3].title);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.ln-story .ln-layer > div')].map(h => h.shadowRoot?.querySelector('textarea')?.value).find(Boolean))).toBe(STEPS[3].type!.text);
  expect(await where()).not.toBe(first);
  await at(page, 1, 0.3);
  await expect(page.locator('.ln-say[data-on] h2')).toHaveText(STEPS[1].title);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.ln-story .ln-layer > div')].some(h => !!h.shadowRoot?.querySelector('article.is-hover')))).toBe(true);
});

test('every place the cursor goes is on its screen', () => {
  const marks = (s: string) => [...s.matchAll(/\[(aria-label|class|data-widget)([*^]?)="([^"]+)"\]/g)];
  for (const kind of ['desktop', 'mobile'] as const) {
    const snaps = JSON.parse(readFileSync(`public/landing/${kind}.json`, 'utf8')) as { scenes: Record<string, string> };
    for (const s0 of STEPS) {
      const s = kind === 'mobile' && s0.phone ? { ...s0, ...s0.phone } : s0;
      for (const [t, target] of [...s.cursor, ...(s.scroll ?? [])]) {
        if (typeof target !== 'string') continue;
        const html = snaps.scenes[current(s.scenes, t)] ?? '';
        for (const [, attr, op, value] of marks(target)) {
          const found = attr === 'class' ? html.includes(value) : html.includes(`${attr}="${value}${op ? '' : '"'}`);
          expect(found, `${kind} ${s.id} ${t}: ${target}`).toBe(true);
        }
      }
    }
    expect(/class="[^"]*launcher|\shref="/.test(Object.values(snaps.scenes).join("")), kind).toBe(false);
  }
});

test('the timeline: which step, between which moments', () => {
  expect(place(0, 6)).toEqual({ step: 0, t: 0 });
  expect(place(1, 6)).toEqual({ step: 5, t: 1 });
  expect(place(0.5, 6).step).toBe(3);
  expect(between([[0, 'a'], [0.5, 'b']], 0.25)).toEqual({ a: 'a', b: 'b', k: 0.5 });
  expect(between([[0, 'a'], [0.5, 'b']], 0.9)).toEqual({ a: 'b', b: 'b', k: 0 });
});

test('reviews are quoted with where they came from, without anyone’s name; schools and price are there', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.ln-story')).toBeAttached();
  for (const r of REVIEWS) {
    const item = page.locator('.ln-reviews > li').filter({ hasText: r.quote });
    await expect(item.getByRole('link')).toHaveAttribute('href', /^https:\/\/apps\.apple\.com\/us\/app\/id\d+/);
    await expect(item).toContainText(r.date);
  }
  await expect(page.getByText('in open beta')).toBeVisible();
  expect(await page.locator('.ln-wall img[alt$="logo"]').count()).toBeGreaterThan(5);
  expect(await page.getByRole('main').innerText()).not.toContain('—');
});

test('a button leans toward the cursor and comes back; not with reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.locator('.ln-story')).toBeAttached();
  const b = page.getByRole('link', { name: 'Get started for free' }).first(), r = (await b.boundingBox())!;
  const dx = () => b.evaluate(e => parseFloat((e as HTMLElement).style.getPropertyValue('--dx') || '0'));
  await page.mouse.move(r.x + r.width - 12, r.y + r.height / 2);
  expect(await dx()).toBeGreaterThan(6);
  await page.mouse.move(r.x - 120, r.y - 120);
  expect(await dx()).toBe(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.mouse.move(r.x + r.width - 12, r.y + r.height / 2);
  expect(await dx()).toBe(0);
});

test('a phone gets the phone’s screens and no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('/');
  await expect(page.locator('.ln-story')).toBeAttached();
  await at(page, 1, 0.3);
  await expect(page.locator('.ln-story .ln-touch')).toBeAttached();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('every review’s picture is in its screen', () => {
  const snaps = JSON.parse(readFileSync('public/landing/desktop.json', 'utf8')) as { scenes: Record<string, string> };
  for (const r of REVIEWS) for (const [, attr, value] of r.on.matchAll(/\[([\w-]+)[*^]?="([^"]+)"/g)) expect(snaps.scenes[r.scene], r.title).toContain(attr === 'class' ? value : `${attr}="${value}`);
});
