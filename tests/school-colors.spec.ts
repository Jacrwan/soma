import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { COLOR_SCHOOLS, SCHOOL_COLORS, colorsFor } from '../src/lib/schoolColors';

/** School colors across the app (2026-12-29): the student's own by default, changeable in Settings → Appearance. */
const B = 'berkeley.edu', S = 'stanford.edu';
const cal = { name: 'University of California, Berkeley', country: 'US' }, stanford = { name: 'Stanford University', country: 'US' };
const person = (id: string) => ({ id, email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} });
const account = person('11111111-1111-4111-8111-111111111111');

type Data = Record<string, unknown>;
/** `local` is what this browser already held; `account` is the row in the database. */
async function setup(page: Page, told: Data, opts: { local?: Data; owner?: string } = {}) {
  const state = { data: { onboardingCompleted: true, walkthroughCompleted: true, educationLevel: 'college', ...told } as Data, read: 200, write: 200 };
  await page.addInitScript(([user, local, owner]) => {
    localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user }));
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    if (local) localStorage.setItem('soma_settings', JSON.stringify(local));
    if (owner) localStorage.setItem('soma_local_owner', owner as string);
  }, [account, opts.local, opts.owner] as const);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()!;
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (table === 'settings') {
      if (req.method() === 'GET') return state.read === 200 ? route.fulfill({ json: { data: state.data } }) : route.fulfill({ status: state.read, json: { message: 'down' } });
      if (state.write !== 200) return route.fulfill({ status: state.write, json: { message: 'down' } });
      state.data = req.postDataJSON().data;
      return route.fulfill({ json: [] });
    }
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? null : [] });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  return state;
}
const html = (page: Page) => page.locator('html');
const colors = (page: Page) => page.getByRole('group', { name: 'Colors' });
async function appearance(page: Page) {
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Appearance', exact: true }).click();
}

test('whose colors: the student’s own school, unless they picked', () => {
  expect(colorsFor({})).toBeNull();
  expect(colorsFor({ university: cal })).toBe(B);
  expect(colorsFor({ university: stanford, colors: 'school' })).toBe(S);
  expect(colorsFor({ university: cal, colors: 'soma' })).toBeNull();
  expect(colorsFor({ university: cal, colors: S })).toBe(S);
  expect(colorsFor({ university: { name: 'UCLA' }, colors: B })).toBe(B);
  // Other schools with a similar name, and a value that isn't one of ours.
  for (const name of ['Berkeley College', 'Berkeley City College']) expect(colorsFor({ university: { name } })).toBeNull();
  expect(colorsFor({ university: cal, colors: 'url(evil)' })).toBe(B);
});

test('the names match the list students pick their university from', () => {
  const list = readFileSync('src/data/universities.json', 'utf8');
  for (const s of COLOR_SCHOOLS) for (const name of SCHOOL_COLORS[s].universities) expect(list).toContain(`"${name}"`);
});

test('the account’s school colors arrive on a new device, and can be switched off and on', async ({ page }) => {
  const state = await setup(page, { university: cal, canvasFeed: { keep: 'me' } });
  await appearance(page);
  await expect(html(page)).toHaveAttribute('data-colors', B);
  const options = colors(page).getByRole('button');
  await expect(options).toHaveText(['Soma blue', 'Berkeley', 'Stanford']);
  await expect(colors(page).getByRole('button', { name: 'Berkeley' })).toHaveAttribute('aria-pressed', 'true');

  await colors(page).getByRole('button', { name: 'Soma blue' }).click();
  await expect(html(page)).not.toHaveAttribute('data-colors');
  await expect.poll(() => state.data.colors).toBe('soma');
  expect(state.data.canvasFeed).toEqual({ keep: 'me' });
  await page.reload();
  await page.getByRole('button', { name: 'Appearance', exact: true }).click();
  await expect(colors(page).getByRole('button', { name: 'Soma blue' })).toHaveAttribute('aria-pressed', 'true');
  await expect(html(page)).not.toHaveAttribute('data-colors');

  // Their own school again means "follow my school".
  await colors(page).getByRole('button', { name: 'Berkeley' }).click();
  await expect(html(page)).toHaveAttribute('data-colors', B);
  await expect.poll(() => state.data.colors).toBe('school');
  // Changing light or dark afterwards leaves the colors alone.
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(html(page)).toHaveAttribute('data-colors', B);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('soma_settings')!).colors)).toBe('school');
});

test('a pick that can’t be saved goes back, and says so', async ({ page }) => {
  const state = await setup(page, { university: cal });
  await appearance(page);
  await expect(html(page)).toHaveAttribute('data-colors', B);
  state.write = 500;
  await colors(page).getByRole('button', { name: 'Stanford' }).click();
  await expect(page.getByRole('alert')).toHaveText('Couldn’t save that. Please try again.');
  await expect(html(page)).toHaveAttribute('data-colors', B);
});

test('settings that can’t be read leave the colors as they were', async ({ page }) => {
  const state = await setup(page, {}, { local: { theme: 'light', university: stanford }, owner: account.id });
  state.read = 500;
  const read = page.waitForResponse(r => r.url().includes('/settings') && r.status() === 500);
  await page.goto('/settings'); await read;
  await page.waitForTimeout(300);
  await expect(html(page)).toHaveAttribute('data-colors', S);
});

test('another account on this browser doesn’t get the last one’s colors', async ({ page }) => {
  await setup(page, {}, { local: { theme: 'dark', university: stanford, colors: 'berkeley.edu' }, owner: 'someone-else' });
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(html(page)).not.toHaveAttribute('data-colors');
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
});

test('pages outside the app keep Soma’s colors', async ({ page }) => {
  await setup(page, { university: cal }, { local: { theme: 'light', university: cal }, owner: account.id });
  await page.goto('/settings');
  // The app itself, not the shapes shown while it loads.
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(html(page)).toHaveAttribute('data-colors', B);
  // Without reloading, as a link in the app does it.
  await page.evaluate(() => { history.pushState({}, '', '/pricing'); dispatchEvent(new PopStateEvent('popstate')); });
  await expect(html(page)).not.toHaveAttribute('data-colors');
  expect(await html(page).getAttribute('style') ?? '').not.toContain('--school');
  for (const path of ['/', '/team', '/privacy']) {
    await page.goto(path);
    await page.waitForTimeout(150);
    await expect(html(page)).not.toHaveAttribute('data-colors');
  }
});

test('text stays readable in every school’s colors, light and dark', async ({ page }) => {
  await setup(page, { university: cal });
  await page.goto('/settings');
  await expect(html(page)).toHaveAttribute('data-colors', B);
  for (const school of COLOR_SCHOOLS) for (const theme of ['light', 'dark']) {
    await page.evaluate(([colors, t]) => {
      document.documentElement.dataset.theme = t;
      localStorage.setItem('soma_settings', JSON.stringify({ theme: t, colors }));
      window.dispatchEvent(new Event('soma_settings_changed'));
    }, [school, theme]);
    await expect(html(page)).toHaveAttribute('data-colors', school);
    const low = await page.evaluate(() => {
      const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;
      const lum = (rgb: number[]) => { const [r, g, b] = rgb.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
      const inkOn = (host: Element, layers: string[]) => {
        const probe = host.appendChild(document.createElement('i'));
        ctx.clearRect(0, 0, 1, 1);
        for (const l of layers) { probe.style.color = l; ctx.fillStyle = getComputedStyle(probe).color; ctx.fillRect(0, 0, 1, 1); }
        probe.remove();
        return lum([...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3));
      };
      const out: string[] = [];
      const check = (host: Element, text: string, under: string[], least = 4.5) => {
        const a = inkOn(host, under), b = inkOn(host, [...under, text]);
        const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
        if (ratio < least) out.push(`${text} on ${under.join(' + ')}: ${ratio.toFixed(2)}`);
      };
      const v = (n: string) => `var(--${n})`, page = document.body, bar = document.querySelector('nav')!;
      for (const bg of ['bg', 'bg-secondary', 'bg-tertiary', 'now']) for (const text of ['text-primary', 'text-secondary', 'text-muted', 'accent']) check(page, v(text), [v(bg)]);
      check(page, v('on-accent'), [v('accent-fill')]);
      for (const text of ['text-primary', 'text-secondary', 'text-muted', 'accent']) check(bar, v(text), [v('nav-bg')]);
      check(bar, v('text-primary'), [v('nav-bg'), v('bg-tertiary')]);
      // The focus ring, which isn't text.
      check(page, v('accent'), [v('bg-secondary')], 3);
      return out;
    });
    expect(low, `${school} ${theme}`).toEqual([]);
  }
});

test('nothing runs off a phone’s screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, { university: stanford });
  await appearance(page);
  await expect(colors(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (const b of await colors(page).getByRole('button').all()) { const box = (await b.boundingBox())!; expect(box.x + box.width).toBeLessThanOrEqual(390); }
});
