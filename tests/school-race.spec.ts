import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { schoolRaceEnabled } from '../config/schoolRace';
import { gapLine, raceNow, score, timeLabel, waitingLines, type Race } from '../src/lib/schoolRace';

/**
 * The school race (2026-12-29): the leaderboard and the Rivalry week widget.
 * The totals themselves are worked out in the database; its rules were run
 * against a throwaway Postgres (see docs/CHANGES.md).
 */
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const B = 'berkeley.edu', S = 'stanford.edu';
const race = (over: Partial<Race> = {}): Race => ({
  today: '2027-02-05', season: 'Spring 2027', starts: '2027-01-19', ends: '2027-05-14', next_day: '2027-02-05', my_school: B,
  schools: [
    { school: B, need: 0, hours: 3920, terms: [{ name: 'Spring semester', starts: '2027-01-19', ends: '2027-05-14' }] },
    { school: S, need: 0, hours: 3917, terms: [{ name: 'Winter quarter', starts: '2027-01-04', ends: '2027-03-19' }, { name: 'Spring quarter', starts: '2027-03-29', ends: '2027-06-09' }] },
  ],
  weeks: [
    { week: '2027-01-18', ends: '2027-01-24', hours: { [B]: 1212, [S]: 1140 } },
    { week: '2027-01-25', ends: '2027-01-31', hours: { [B]: 1320, [S]: 1356 } },
    { week: '2027-02-01', ends: '2027-02-07', hours: { [B]: 1388, [S]: 1421 } },
  ],
  mine: { '2027-01-25': 36_000, '2027-02-01': 54_420 }, ...over,
});
const before = (over: Partial<Race> = {}) => race({ today: '2026-12-29', next_day: '2027-01-19', weeks: [], mine: {}, schools: race().schools.map(s => ({ ...s, hours: 0 })), ...over });

async function setup(page: Page, answer: () => { status?: number; json: unknown }, layout?: unknown) {
  const asked: string[] = [];
  await page.addInitScript(user => localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user })), account);
  await page.route('https://soma-regression.supabase.co/**', route => {
    const url = new URL(route.request().url()), name = url.pathname.split('/').pop()!;
    asked.push(name);
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (name === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light', ...(layout ? { dashboardLayout: layout, dashboardBrief: true } : {}) } } });
    if (name === 'school_race') return route.fulfill(answer());
    if (name === 'school_waitlist') return route.fulfill({ json: [{ school: B, email: 'oski@berkeley.edu' }] });
    return route.fulfill({ json: route.request().headers().accept?.includes('vnd.pgrst.object') ? null : [] });
  });
  await page.route('**/api/stripe', route => route.fulfill({ json: { status: 'active', schools: [{ school: 'ucla.edu', people: 64 }, { school: B, people: 90 }] } }));
  await page.route('**/api/google-calendar-events', route => route.fulfill({ json: { events: [], incomplete: false } }));
  return asked;
}

test('off on the live site until it is switched on, on everywhere else', () => {
  expect(schoolRaceEnabled({ VERCEL_ENV: 'production' })).toBe(false);
  expect(schoolRaceEnabled({ VERCEL_ENV: 'production', SCHOOL_RACE: 'yes' })).toBe(false);
  expect(schoolRaceEnabled({ VERCEL_ENV: 'production', SCHOOL_RACE: 'on' })).toBe(true);
  expect(schoolRaceEnabled({ VERCEL_ENV: 'preview' })).toBe(true);
  expect(schoolRaceEnabled({})).toBe(true);
  expect(schoolRaceEnabled({ SCHOOL_RACE: 'off' })).toBe(false);
});

test('where the season is, and who leads', () => {
  expect(raceNow(race())).toMatchObject({ phase: 'on', number: 3, daysLeft: 3 });
  expect(raceNow(race({ today: '2027-02-07', next_day: '2027-02-07' })).daysLeft).toBe(1);
  expect(raceNow(before())).toMatchObject({ phase: 'before', week: undefined });
  expect(raceNow(race({ today: '2027-03-22', next_day: '2027-03-29' })).phase).toBe('break');
  expect(raceNow(race({ today: '2027-05-15', next_day: null })).phase).toBe('over');
  expect(gapLine(race(), score(race(), race().weeks[2])!)).toBe('Stanford leads by 33 hours');
  expect(gapLine(race(), [2, 1])).toBe('Berkeley leads by 1 hour');
  expect(gapLine(race(), [7, 7])).toBe('Dead even');
  expect([59, 3600, 54_420].map(timeLabel)).toEqual(['0m', '1h', '15h 7m']);
});

test('a school with too few people has no number, and no score is made up for it', () => {
  const r = race({ schools: [{ ...race().schools[0], need: 1, hours: null }, race().schools[1]] });
  expect(score(r)).toBeNull();
  expect(waitingLines(r)).toEqual(['Berkeley’s hours show once 1 more person joins.']);
});

test('the migration keeps every student’s own rows and the tables out of reach', () => {
  const sql = readFileSync('school_race_migration.sql', 'utf8');
  expect(sql).toMatch(/REVOKE ALL ON schools, school_terms, school_week_hours FROM anon, authenticated/);
  for (const fn of ['timer_session_saved_at()', 'school_race_days()', 'school_race_seconds(DATE, UUID)', 'school_race()']) expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated;`);
  // The only thing the app may call is the one that answers with totals.
  expect(sql.match(/GRANT EXECUTE ON FUNCTION .* TO authenticated/g)).toEqual(['GRANT EXECUTE ON FUNCTION public.school_race() TO authenticated']);
  expect(sql).not.toMatch(/GRANT [^;]*anon/);
});

test('this week and the season: hours, who leads, own share and every week', async ({ page }) => {
  await setup(page, () => ({ json: race() }));
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Leaderboard' }).click();
  await expect(page).toHaveTitle('Leaderboard | Soma');
  await expect(page.getByRole('heading', { name: 'Stanford leads by 33 hours. 3 days left in week 3.' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Berkeley 1,388 hours, Stanford 1,421 hours' })).toBeVisible();
  await expect(page.getByText('15h 7m this week')).toBeVisible();
  await expect(page.getByText('1.1% of Berkeley’s hours.')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Week 1' })).toContainText('Berkeley +72h');
  await expect(page.getByRole('listitem').filter({ hasText: 'Week 3' })).toContainText('Stanford +33h so far');
  await expect(page.getByRole('heading', { name: 'Week by week Berkeley 1, Stanford 1' })).toBeVisible();
  // Schools waiting to be added, without the two already in.
  await expect(page.getByText('64 waiting')).toBeVisible();
  await expect(page.getByText('90 waiting')).toHaveCount(0);
  await page.getByRole('button', { name: 'Season' }).click();
  await expect(page.getByRole('heading', { name: 'Berkeley leads by 3 hours this season.' })).toBeVisible();
  await expect(page.getByText('25h 7m this season')).toBeVisible();
});

test('before the start, on a break, over, and with too few people', async ({ page }) => {
  let now = before({ schools: before().schools.map((s, i) => ({ ...s, need: i ? 5 : 4, hours: null })) });
  await setup(page, () => ({ json: now }));
  await page.goto('/leaderboard');
  await expect(page.getByRole('heading', { name: 'Starts Tuesday, January 19' })).toBeVisible();
  await expect(page.getByText('You’re on the Berkeley team. Your timer counts from Jan 19.')).toBeVisible();
  await expect(page.getByText('Berkeley’s hours show once 4 more people join. Stanford’s hours show once 5 more people join.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'This week' })).toHaveCount(0);
  // The line for an even split touches neither color (it sat against Berkeley's side until 2026-12-30).
  const [gap, line] = await page.locator('[class*="pullBar"]').first().evaluate(el => { const [a, b] = [...el.children].map(c => c.getBoundingClientRect()), bar = el.getBoundingClientRect(), s = getComputedStyle(el, '::after'); return [[a.right - bar.left, b.left - bar.left], [parseFloat(s.left), parseFloat(s.left) + parseFloat(s.width)]]; });
  expect(line[0] - gap[0]).toBeGreaterThan(1); expect(Math.abs((line[0] - gap[0]) - (gap[1] - line[1]))).toBeLessThan(.6);
  const show = async (next: Race) => { now = next; await page.reload(); };
  await show(race({ today: '2027-03-22', next_day: '2027-03-29' }));
  await expect(page.getByRole('heading', { name: 'Berkeley leads by 3 hours this season. On break until Mar 29.' })).toBeVisible();
  await show(race({ today: '2027-05-20', next_day: null }));
  await expect(page.getByRole('heading', { name: 'Berkeley won by 3 hours. That was Spring 2027.' })).toBeVisible();
  await show(race({ schools: [race().schools[0], { ...race().schools[1], need: 2, hours: null }], weeks: race().weeks.map(w => ({ ...w, hours: { ...w.hours, [S]: null } })) }));
  await expect(page.getByRole('heading', { name: 'Week 3 is on' })).toBeVisible();
  await expect(page.getByText('Stanford’s hours show once 2 more people join.')).toBeVisible();
  await expect(page.getByText(/1,388|leads by/)).toHaveCount(0);
  await expect(page.getByText('15h 7m this week')).toBeVisible();
});

test('without a team it says how to join; from another school, that it isn’t in yet', async ({ page }) => {
  let now = race({ my_school: null, mine: null });
  await setup(page, () => ({ json: now }));
  await page.goto('/leaderboard');
  await expect(page.getByRole('main').getByRole('link', { name: 'Join your school’s team' })).toHaveAttribute('href', '/team');
  now = race({ my_school: 'ucla.edu', mine: null });
  await page.reload();
  await expect(page.getByText('ucla.edu isn’t in the race yet.')).toBeVisible();
});

test('not set up yet, and a failed read with a way to try again', async ({ page }) => {
  let answer: { status?: number; json: unknown } = { status: 404, json: { code: 'PGRST202', message: 'Could not find the function' } };
  await setup(page, () => answer);
  await page.goto('/leaderboard');
  await expect(page.getByText('The race isn’t open yet. Come back soon.')).toBeVisible();
  answer = { status: 500, json: { message: 'secret detail' } };
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Couldn’t load the leaderboard.');
  await expect(page.getByText('secret detail')).toHaveCount(0);
  answer = { json: race() };
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: /Stanford leads by 33/ })).toBeVisible();
});

test('Rivalry week is added from Customize, and follows a saved session', async ({ page }) => {
  let now = race();
  await setup(page, () => ({ json: now }), [{ id: 'focus', size: 'small', x: 0, y: 0 }]);
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: /Rivalry week/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Customize' }).click();
  await page.getByRole('button', { name: /Add Rivalry week/ }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  const widget = page.getByRole('region', { name: 'Rivalry week 3' });
  await expect(widget).toContainText('Stanford leads by 33 hours. 3 days left.');
  await expect(widget).toContainText('You added 15h 7m this week.');
  now = race({ mine: { '2027-02-01': 58_020 } });
  await page.evaluate(() => window.dispatchEvent(new Event('soma_insights_changed')));
  await expect(widget).toContainText('You added 16h 7m this week.');
  await widget.getByRole('link', { name: 'Leaderboard' }).click();
  await expect(page).toHaveURL(/\/leaderboard$/);
});

test('switched off: no page, no link, no widget, and nothing is asked', async ({ page }) => {
  // The dev server hands the build's flags to the page in this file.
  await page.route('**/vite/dist/client/env.mjs*', async route => {
    const r = await route.fetch(), text = await r.text(), off = text.replace(/("__SCHOOL_RACE_ENABLED__":\s*)true/, '$1false');
    expect(off).not.toBe(text);
    await route.fulfill({ response: r, body: off });
  });
  const asked = await setup(page, () => ({ json: race() }), [{ id: 'focus', size: 'small', x: 0, y: 0 }, { id: 'rivalry', size: 'small', x: 1, y: 0 }]);
  await page.goto('/leaderboard');
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole('button', { name: 'Customize' }).click();
  await expect(page.getByRole('heading', { name: 'Add widgets' })).toBeVisible();
  await expect(page.getByText(/Rivalry week/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Leaderboard' })).toHaveCount(0);
  expect(asked).not.toContain('school_race');
});

for (const width of [390, 1440]) test(`nothing runs off the page at ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await setup(page, () => ({ json: race() }));
  await page.goto('/leaderboard');
  await expect(page.getByRole('heading', { name: 'Week by week' })).toBeVisible();
  expect(await page.evaluate(() => { const m = document.querySelector('main')!; return Math.max(document.documentElement.scrollWidth - innerWidth, m.scrollWidth - m.clientWidth); })).toBeLessThanOrEqual(0);
});

/** What the rolling digits show, read from where each strip stands, beside the plain text underneath. */
const shown = (page: Page) => page.locator('[class*="pullTop"] b').evaluateAll(all => all.map(b => {
  const digits = [...b.querySelectorAll<HTMLElement>('[aria-hidden] > i')].map(i => i.dataset.is ?? String(Math.round(-new DOMMatrix(getComputedStyle(i, '::before').transform).f / i.getBoundingClientRect().height)));
  return [digits.join(''), b.textContent];
}));

test('the hours roll from what was there to the new total, never up from zero', async ({ page }) => {
  let now = race();
  await setup(page, () => ({ json: now }));
  await page.addInitScript(() => {
    // Every number the first strip stops on or passes, from its first frame.
    const w = window as unknown as { passed: number[] }; w.passed = [];
    const look = () => { const i = document.querySelector('[class*="pullTop"] b [data-digit]'); if (i) w.passed.push(-new DOMMatrix(getComputedStyle(i, '::before').transform).f / i.getBoundingClientRect().height); requestAnimationFrame(look); }; look();
  });
  await page.goto('/leaderboard');
  await expect.poll(() => shown(page)).toEqual([['1,388h', '1,388h'], ['1,421h', '1,421h']]);
  expect(await page.evaluate(() => new Set((window as unknown as { passed: number[] }).passed.map(n => n.toFixed(2))).size)).toBe(1);
  const bar = await page.locator('[class*="pullBar"]').boundingBox();
  now = race({ weeks: race().weeks.map((w, i) => i === 2 ? { ...w, hours: { [B]: 1402, [S]: 1421 } } : w) });
  await page.evaluate(() => window.dispatchEvent(new Event('soma_insights_changed')));
  await expect(page.getByRole('heading', { name: /Stanford leads by 19 hours/ })).toBeVisible();
  await expect.poll(() => shown(page)).toEqual([['1,402h', '1,402h'], ['1,421h', '1,421h']]);
  expect(await page.locator('[class*="pullBar"]').boundingBox()).toEqual(bar);   // Nothing around it moves.
  // The hours keep the page's own color, not their school's.
  expect(await page.locator('[class*="pullTop"] b [aria-hidden]').evaluateAll(all => all.map(d => getComputedStyle(d).color === getComputedStyle(document.querySelector('h1')!).color))).toEqual([true, true]);
});

test('with less motion the new hours are just there', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let now = race();
  await setup(page, () => ({ json: now }));
  await page.goto('/leaderboard');
  await expect(page.getByRole('heading', { name: /leads by 33/ })).toBeVisible();
  now = race({ weeks: race().weeks.map((w, i) => i === 2 ? { ...w, hours: { [B]: 1402, [S]: 1421 } } : w) });
  await page.evaluate(() => window.dispatchEvent(new Event('soma_insights_changed')));
  await expect(page.getByRole('heading', { name: /leads by 19/ })).toBeVisible();
  expect((await shown(page))[0]).toEqual(['1,402h', '1,402h']);
});
