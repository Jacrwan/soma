import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { Mate, Room } from '../src/lib/rooms';

/**
 * The room's leader (2026-12-29): one background for everyone, picked by the
 * leader, who can hand the lead over. Who leads is decided in the database;
 * those rules were run against a throwaway Postgres (see docs/CHANGES.md).
 */
const account = { id: '11111111-1111-4111-8111-111111111111', email: 'student@example.com', aud: 'authenticated', role: 'authenticated', created_at: '2025-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} };
const mate = (username: string, name: string, more: Partial<Mate> = {}): Mate => ({ username, name, school: 'berkeley.edu', character: 'cat.ink.amber.wizard.none.stripes.violet.night', away: false, studying: null, ...more });
const mina = mate('mina', 'Mina', { studying: { subject: 'CS 61A', seconds: 1700 } }), theo = mate('theo', 'Theo', { away: true });

async function enter(page: Page, more: Partial<Room>, answer: (act: { p_action: string; p_who: string }, room: Room) => string | void = () => {}) {
  const state = { room: { id: 'r1', name: 'CS 61A midterm', school: 'berkeley.edu', open: true, people: [mina, theo], invited: [], ...more } as Room, acts: [] as unknown[], wait: null as Promise<void> | null };
  await page.addInitScript(user => localStorage.setItem('sb-soma-regression-auth-token', JSON.stringify({ access_token: 't', refresh_token: 'r', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user })), account);
  await page.route('https://soma-regression.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), fn = url.pathname.split('/').pop()!, home = () => ({ school: 'berkeley.edu', named: true, room: state.room, invites: [], rooms: [] });
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: account });
    if (fn === 'settings') return route.fulfill({ json: { data: { onboardingCompleted: true, walkthroughCompleted: true, theme: 'light', roomExplained: true } } });
    if (fn === 'rooms_home') return route.fulfill({ json: home() });
    if (fn === 'room_beat') return route.fulfill({ json: { result: 'done', room: state.room, voice: false } });
    if (fn === 'room_chat') return route.fulfill({ json: { result: 'done', mark: 'm', messages: [] } });
    if (fn === 'room_act') { const act = req.postDataJSON(); state.acts.push(act); if (state.wait) await state.wait; const result = answer(act, state.room) ?? 'done'; return route.fulfill({ json: { result, home: home() } }); }
    if (fn === 'friends_home') return route.fulfill({ json: { me: { username: 'jordan.k', name: 'Jordan', sharing: true }, invited: [], friends: [], asks: [], sent: [], unnamed: 0, blocked: [] } });
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? null : [] });
  });
  await page.route('**/api/stripe', r => r.fulfill({ json: { status: 'active' } }));
  await page.route('**/api/google-calendar-events', r => r.fulfill({ json: { events: [], incomplete: false } }));
  await page.goto('/rooms');
  await expect(page.getByRole('heading', { name: 'CS 61A midterm' })).toBeVisible();
  return state;
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const picture = (page: Page) => page.locator('canvas[role="img"]');
/** Coming back to the tab checks in at once. */
const again = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

test('the migration keeps its functions shut, and gives the four it replaces back as they were', () => {
  const sql = readFileSync('room_leader_migration.sql', 'utf8');
  const made = [...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(m => m[1]).sort();
  const shut = [...sql.matchAll(/REVOKE ALL ON FUNCTION public\.(\w+)\([^)]*\) FROM PUBLIC, anon, authenticated;/g)].map(m => m[1]).sort();
  expect(made).toEqual(['room_act', 'room_beat', 'room_here', 'room_leader', 'room_make']);
  expect(shut).toEqual(made);
  expect([...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)/g)].map(m => m[1]).sort()).toEqual(['room_act', 'room_beat', 'room_make']);
  expect(sql).not.toMatch(/GRANT [^;]*anon|DROP /);
});

test('everyone sees the room’s background, and only the leader can pick it', async ({ page }) => {
  const state = await enter(page, { mine: false, leader: 'mina', scene: 'cafe' });
  await expect(picture(page)).toHaveAttribute('data-of', 'cafe');
  await expect(button(page, 'Background')).toHaveCount(0);
  await expect(page.locator('p').filter({ hasText: 'Mina' }).getByLabel('Leads the room')).toBeVisible();
  await button(page, 'People').click();
  await expect(page.getByText('Leader · CS 61A, 28m')).toBeVisible();
  await expect(button(page, 'More for Mina')).toBeVisible();
  // Mina picks another one.
  state.room = { ...state.room, scene: 'night' };
  await again(page);
  await expect(picture(page)).toHaveAttribute('data-of', 'night');
});

test('the leader picks: there at once for them, saved for everyone, and the last pick counts', async ({ page }) => {
  const state = await enter(page, { mine: true, leader: null, scene: 'library' }, (a, room) => { if (a.p_action === 'scene') state.room = { ...room, scene: a.p_who }; });
  await expect(page.locator('p').filter({ hasText: 'You' }).getByLabel('Leads the room')).toBeVisible();
  await button(page, 'Background').click();
  await expect(page.getByRole('heading', { name: 'Background for everyone' })).toBeVisible();
  let go = () => {}; state.wait = new Promise(r => { go = r; });
  await button(page, 'Cafe').click();
  await expect(picture(page)).toHaveAttribute('data-of', 'cafe');
  await button(page, 'Night window').click(); await button(page, 'Plain').click();
  await expect(picture(page)).toHaveAttribute('data-of', 'studio');
  go();
  await expect.poll(() => state.room.scene).toBe('studio');
  await again(page);
  await expect(picture(page)).toHaveAttribute('data-of', 'studio');
  await expect(button(page, 'Plain')).toHaveAttribute('aria-pressed', 'true');
  expect(state.acts).toEqual([{ p_action: 'scene', p_who: 'cafe' }, { p_action: 'scene', p_who: 'studio' }]);
});

test('a pick that isn’t saved goes back, and says why', async ({ page }) => {
  const state = await enter(page, { mine: true, leader: null, scene: 'library' }, () => { state.room = { ...state.room, mine: false, leader: 'mina' }; return 'not_yours'; });
  await button(page, 'Background').click();
  await button(page, 'Cafe').click();
  await expect(page.getByRole('alert')).toContainText('Someone else leads this room now');
  await expect(picture(page)).toHaveAttribute('data-of', 'library');
  await expect(page.getByRole('region', { name: 'Background' })).toHaveCount(0);
});

test('handing over the lead asks first, and isn’t offered for someone who is away', async ({ page }) => {
  const state = await enter(page, { mine: true, leader: null, scene: 'library' }, a => { if (a.p_action === 'lead') state.room = { ...state.room, mine: false, leader: a.p_who }; });
  await button(page, 'People').click();
  await expect(page.getByText('You lead it: you pick the background')).toBeVisible();
  await button(page, 'More for Theo').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Remove from room', 'Report', 'Block']);
  await button(page, 'More for Mina').click();
  await page.getByRole('menuitem', { name: 'Make leader' }).click();
  await expect(page.getByText('Only they can give it back.')).toBeVisible();
  expect(state.acts).toEqual([]);
  await button(page, 'Make leader').click();
  await expect(page.getByText('Leader · CS 61A, 28m')).toBeVisible();
  await expect(page.getByText('Only they can give it back.')).toHaveCount(0);
  await expect(page.getByText('You lead it')).toHaveCount(0);
  await expect(button(page, 'Background')).toHaveCount(0);
  expect(state.acts).toEqual([{ p_action: 'lead', p_who: 'mina' }]);
});

test('when the lead passes to you, you’re told, and the background is yours to pick', async ({ page }) => {
  const state = await enter(page, { mine: false, leader: 'mina', scene: 'cafe' });
  await expect(page.getByText('You lead this room now.')).toHaveCount(0);
  state.room = { ...state.room, people: [theo], mine: true, leader: null };
  await again(page);
  await expect(page.getByText('You lead this room now. You pick the background, and can remove people.')).toBeVisible();
  await expect(button(page, 'Background')).toBeVisible();
  await expect(picture(page)).toHaveAttribute('data-of', 'cafe');
});

test('someone you can’t see leads: no name, no way to pick', async ({ page }) => {
  await enter(page, { mine: false, leader: null, scene: 'a place that is not there' });
  await expect(picture(page)).toHaveAttribute('data-of', 'library');
  await expect(page.getByLabel('Leads the room')).toHaveCount(0);
  await expect(button(page, 'Background')).toHaveCount(0);
});
