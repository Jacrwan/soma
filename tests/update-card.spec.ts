import { test, expect, type Page } from '@playwright/test';
import { UPDATE } from '../src/lib/updates';

/**
 * The update card (2026-12-03): what changed, once per account, the first time
 * Soma is opened after an update. And the Beta tag beside the logo.
 */

test.use({ storageState: { cookies: [], origins: [] } });
const person = (created: string) => ({ id: '77777777-7777-4777-8777-777777777777', email: 's@example.com', aud: 'authenticated', role: 'authenticated', created_at: created, app_metadata: {}, user_metadata: {} });

async function setup(page: Page, o: { created?: string; settings?: Record<string, unknown>; status?: string; failRead?: boolean; owner?: boolean } = {}) {
  const account = person(o.created ?? '2026-01-01T00:00:00Z');
  const state = { settings: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light', ...o.settings } as Record<string, unknown> };
  await page.addInitScript(a => localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a })), account);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'is_soma_owner') return route.fulfill({ json: o.owner === true });
    if (table === 'settings') {
      if (req.method() !== 'GET') { state.settings = (req.postDataJSON() as { data: Record<string, unknown> }).data; return route.fulfill({ json: null }); }
      return o.failRead ? route.fulfill({ status: 500, json: { message: 'down' } }) : route.fulfill({ json: { data: state.settings } });
    }
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? null : [] });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: o.status ?? 'active' } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  return state;
}
const card = (page: Page) => page.getByRole('dialog', { name: UPDATE.title });

const slide = (page: Page, n: number) => card(page).getByRole('group', { name: `${n} of ${UPDATE.items.length}` });
const dot = (page: Page, n: number) => card(page).getByRole('button', { name: `Go to ${UPDATE.items[n - 1].name}` });

test('it shows once: not after a reload, and not on another device', async ({ page, browser }) => {
  const state = await setup(page);
  await page.goto('/dashboard');
  await expect(slide(page, 1)).toContainText(UPDATE.items[0].name);
  await expect(card(page).locator('[aria-roledescription=slide]')).toHaveCount(UPDATE.items.length);
  await expect.poll(() => state.settings.updateSeen).toBe(UPDATE.id);
  expect(state.settings.onboardingCompleted).toBe(true);
  await card(page).getByRole('button', { name: 'Skip' }).click();
  await expect(card(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(card(page)).toHaveCount(0);
  // Another device: the account remembers.
  const phone = await (await browser.newContext()).newPage();
  await setup(phone, { settings: state.settings });
  await phone.goto('http://127.0.0.1:5179/dashboard');
  await expect(phone.getByRole('heading', { level: 1 })).toBeVisible();
  await phone.waitForTimeout(800);
  await expect(card(phone)).toHaveCount(0);
});

test('a refresh while it is open does not bring it back; Escape closes it', async ({ page }) => {
  await setup(page);
  await page.goto('/tasks');
  await expect(card(page).getByRole('button', { name: 'Next' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await page.reload();
  await page.waitForTimeout(800);
  await expect(card(page)).toHaveCount(0);
});

test('an account made after the update gets the tour, not the card', async ({ page }) => {
  await setup(page, { created: '2026-12-05T00:00:00Z' });
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(card(page)).toHaveCount(0);
});

test('one popup at a time: the invite waits until the card is closed', async ({ page }) => {
  await setup(page, { status: 'free' });
  await page.goto('/dashboard');
  await expect(card(page)).toBeVisible();
  await page.waitForTimeout(2000);
  const invite = page.getByRole('dialog', { name: 'Get a free week of Soma' });
  await expect(invite).toHaveCount(0);
  await card(page).getByRole('button', { name: 'Skip' }).click();
  await expect(invite).toBeVisible();
});

test('Beta sits beside the logo, and goes with it when the sidebar is collapsed', async ({ page }) => {
  await setup(page, { settings: { updateSeen: UPDATE.id } });
  await page.goto('/dashboard');
  const tag = page.getByText('Beta', { exact: true });
  await expect(tag).toBeVisible();
  const a = (await tag.boundingBox())!, toggle = (await page.getByRole('button', { name: 'Collapse sidebar' }).boundingBox())!;
  expect(a.x + a.width).toBeLessThan(toggle.x);
  // On the wordmark's line, above the tagline.
  const tagline = (await page.getByText('study with intention').boundingBox())!;
  expect(a.y + a.height).toBeLessThan(tagline.y);
  expect(tagline.y - (a.y + a.height)).toBeLessThan(30);
  expect(a.x).toBeGreaterThan(90);
  // Low, beside the wordmark's last letter: its bottom is on the wordmark's baseline.
  const brand = (await page.locator('[class*=brandRow] [class*=brand]').first().boundingBox())!;
  expect(a.x - brand.x).toBeLessThan(112);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}beta.png`, clip: { x: 0, y: 0, width: 260, height: 160 } });
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(tag).not.toBeVisible();
});

test('slides: Next and the dots move through them, and the last one closes it', async ({ page }) => {
  await setup(page);
  await page.goto('/dashboard');
  await expect(dot(page, 1)).toHaveAttribute('aria-current', 'true');
  for (let n = 1; n <= UPDATE.items.length; n++) {
    await expect(dot(page, n)).toHaveAttribute('aria-current', 'true');
    await expect(slide(page, n)).toBeInViewport({ ratio: 0.95 });
    if (process.env.SHOT) { await page.waitForTimeout(4200); await card(page).screenshot({ path: `${process.env.SHOT}slide${n}.png` }); }
    if (n < UPDATE.items.length) await card(page).getByRole('button', { name: 'Next' }).click();
  }
  await dot(page, 2).click();
  await expect(slide(page, 2)).toBeInViewport({ ratio: 0.95 });
  await page.keyboard.press('ArrowRight');
  await expect(dot(page, 3)).toHaveAttribute('aria-current', 'true');
  await dot(page, UPDATE.items.length).click();
  await card(page).getByRole('button', { name: 'Got it' }).click();
  await expect(card(page)).toHaveCount(0);
});

test('swiping moves a slide at a time', async ({ page }) => {
  await setup(page);
  await page.goto('/dashboard');
  const track = card(page).getByRole('group', { name: 'Updates' });
  await track.hover();
  await page.mouse.wheel(300, 0);
  await expect(dot(page, 2)).toHaveAttribute('aria-current', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('it plays by itself until the student takes over; only the slide in view is animated', async ({ page }) => {
  await page.clock.install();
  await setup(page);
  await page.goto('/dashboard');
  await expect(dot(page, 1)).toHaveAttribute('aria-current', 'true');
  const playing = (n: number) => slide(page, n).locator('[data-scene]').evaluate(e => e.getAnimations({ subtree: true }).length);
  expect(await playing(1)).toBeGreaterThan(0);
  expect(await playing(2)).toBe(0);
  await page.clock.runFor(6500);
  await expect(dot(page, 2)).toHaveAttribute('aria-current', 'true');
  await dot(page, 1).click();
  await expect(dot(page, 1)).toHaveAttribute('aria-current', 'true');
  await page.clock.runFor(20_000);
  await expect(dot(page, 1)).toHaveAttribute('aria-current', 'true');
});

test('with reduced motion nothing plays or moves by itself, and each scene shows its last frame', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await setup(page);
  await page.goto('/dashboard');
  await expect(slide(page, 2)).toContainText('You hadn’t started it');
  expect(await slide(page, 1).locator('[data-scene]').evaluate(e => e.getAnimations({ subtree: true }).length)).toBe(0);
  await page.clock.runFor(20_000);
  await expect(dot(page, 1)).toHaveAttribute('aria-current', 'true');
});

test('it fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await setup(page);
  await page.goto('/dashboard');
  const box = (await card(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
  expect(box.y + box.height).toBeLessThanOrEqual(667);
  await expect(page.getByText('Beta', { exact: true })).not.toBeVisible();
  if (process.env.SHOT) { await page.waitForTimeout(4200); await page.screenshot({ path: `${process.env.SHOT}phone.png` }); }
});

test('the owner can open it again from Settings, as often as wanted', async ({ page }) => {
  const state = await setup(page, { owner: true, settings: { updateSeen: UPDATE.id } });
  for (let n = 0; n < 2; n++) {
    await page.goto('/settings');
  await page.getByRole('button', { name: 'Appearance', exact: true }).click();
    await page.getByRole('button', { name: 'Open update card' }).click();
    await expect(slide(page, 1)).toBeInViewport({ ratio: 0.95 });
    await card(page).getByRole('button', { name: 'Skip' }).click();
    await expect(card(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/dashboard$/);
  }
  expect(state.settings.updateSeen).toBe(UPDATE.id);
});

test('nobody else can: no button, and the link does nothing', async ({ page }) => {
  await setup(page, { settings: { updateSeen: UPDATE.id } });
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Appearance', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Replay tour' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open update card' })).toHaveCount(0);
  await page.goto('/dashboard?updates');
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(card(page)).toHaveCount(0);
});
