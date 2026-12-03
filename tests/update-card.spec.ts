import { test, expect, type Page } from '@playwright/test';
import { UPDATE } from '../src/lib/updates';

/**
 * The update card (2026-12-03): what changed, once per account, the first time
 * Soma is opened after an update. And the Open beta tag beside the logo.
 */

test.use({ storageState: { cookies: [], origins: [] } });
const person = (created: string) => ({ id: '77777777-7777-4777-8777-777777777777', email: 's@example.com', aud: 'authenticated', role: 'authenticated', created_at: created, app_metadata: {}, user_metadata: {} });

async function setup(page: Page, o: { created?: string; settings?: Record<string, unknown>; status?: string; failRead?: boolean } = {}) {
  const account = person(o.created ?? '2026-01-01T00:00:00Z');
  const state = { settings: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light', ...o.settings } as Record<string, unknown> };
  await page.addInitScript(a => localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: a })), account);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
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

test('it shows once: not after a reload, and not on another device', async ({ page, browser }) => {
  const state = await setup(page);
  await page.goto('/dashboard');
  await expect(card(page).getByRole('listitem')).toHaveCount(UPDATE.items.length);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}update.png` });
  await expect.poll(() => state.settings.updateSeen).toBe(UPDATE.id);
  expect(state.settings.onboardingCompleted).toBe(true);
  await card(page).getByRole('button', { name: 'Got it' }).click();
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
  await expect(card(page).getByRole('button', { name: 'Got it' })).toBeFocused();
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
  await card(page).getByRole('button', { name: 'Got it' }).click();
  await expect(invite).toBeVisible();
});

test('Open beta sits beside the logo, and goes with it when the sidebar is collapsed', async ({ page }) => {
  await setup(page, { settings: { updateSeen: UPDATE.id } });
  await page.goto('/dashboard');
  const tag = page.getByText('Open beta', { exact: true });
  await expect(tag).toBeVisible();
  const a = (await tag.boundingBox())!, toggle = (await page.getByRole('button', { name: 'Collapse sidebar' }).boundingBox())!;
  expect(a.x + a.width).toBeLessThan(toggle.x);
  // On the wordmark's line, above the tagline.
  const tagline = (await page.getByText('study with intention').boundingBox())!;
  expect(a.y + a.height).toBeLessThan(tagline.y);
  expect(tagline.y - (a.y + a.height)).toBeLessThan(30);
  expect(a.x).toBeGreaterThan(90);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}beta.png`, clip: { x: 0, y: 0, width: 260, height: 160 } });
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(tag).not.toBeVisible();
});
