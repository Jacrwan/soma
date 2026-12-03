import { test, expect } from '@playwright/test';
import { REVIEWS } from '../src/components/Landing/reviews';
import { CLIPS, STEPS } from '../src/components/Landing/stage/steps';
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
    for (const s0 of [...STEPS, ...CLIPS]) {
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
  const reviews = page.locator('.ln-rv');
  for (const r of REVIEWS) {
    await reviews.getByRole('button', { name: r.complaint }).click();
    await expect(reviews.locator('blockquote')).toHaveText(`“${r.quote}”`);
    await expect(reviews.getByRole('link')).toHaveAttribute('href', /^https:\/\/apps\.apple\.com\/us\/app\/id\d+/);
    await expect(reviews).toContainText(r.date);
    await expect(reviews).toContainText(r.title);
  }
  await expect(page.locator('.ln-plan')).toHaveCount(3);
  await expect(page.locator('.ln-price')).not.toContainText('All the details');
  expect(REVIEWS.map(r => r.app)).toEqual(['Notion', 'Todoist', 'Sunsama', 'Motion', 'Motion']);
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

test('each review has its own clip; they go on by themselves until one is picked, and can be paused', async ({ page }) => {
  test.setTimeout(60_000);
  expect(REVIEWS.map(r => r.clip)).toEqual(CLIPS.map(c => c.id));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const reviews = page.locator('.ln-rv');
  await reviews.scrollIntoViewIfNeeded();
  await expect(reviews.locator('.ln-cursor')).toBeAttached();
  await expect(reviews.getByRole('button', { name: REVIEWS[1].complaint })).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
  await reviews.getByRole('button', { name: REVIEWS[3].complaint }).click();
  await reviews.getByRole('button', { name: 'Pause the clips' }).click();
  const bar = () => reviews.locator('[aria-pressed=true] b').evaluate(e => e.style.transform);
  await page.waitForTimeout(150);
  const was = await bar(); await page.waitForTimeout(500);
  expect(await bar()).toBe(was);
});

test('the top bar changes colour at the field’s edge, going in and coming out', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const edge = (end: boolean) => page.evaluate(e => { const st = document.querySelector<HTMLElement>('.ln-story')!, top = st.getBoundingClientRect().top + scrollY; window.scrollTo(0, (e ? top + st.offsetHeight : top) - 30); }, end);
  const clip = (sel: string) => page.locator(sel).evaluate(e => (e as HTMLElement).style.clipPath);
  await expect(page.locator('.ln-story .ln-cursor')).toHaveCount(1, { timeout: 15_000 }).catch(() => {});
  await edge(false);
  await expect.poll(() => clip('.ln-nav-field')).toMatch(/^inset\((29|30)(\.\d+)?px 0(px)? 0px(?: 0(px)?)?\)$/);
  await expect.poll(() => clip('header.ln-nav')).toMatch(/inset\(0px 0px 3[5-7]/);
  await edge(true);
  await expect.poll(() => clip('header.ln-nav')).toMatch(/inset\((29|30)(\.\d+)?px 0px 0px/);
});

test('the whole window is on the screen during the story, on a short one too', async ({ page }) => {
  for (const size of [{ width: 1440, height: 900 }, { width: 1280, height: 640 }, { width: 390, height: 780 }]) {
    await page.setViewportSize(size);
    await page.goto('/');
    await expect(page.locator('.ln-story')).toBeAttached();
    await at(page, 1, 0.3);
    const w = page.locator('.ln-story .ln-window');
    await expect.poll(async () => { const b = (await w.boundingBox())!; return b.x >= 0 && b.y >= 60 && b.x + b.width <= size.width && b.y + b.height <= size.height; }, { message: JSON.stringify(size) }).toBe(true);
  }
});
