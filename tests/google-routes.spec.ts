import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import googleModule from '../api/google';

const google = ((googleModule as any).default ?? googleModule) as (req: any, res: any) => Promise<void> | void;

/** The Google routes share one server function (the Vercel plan allows 12), and keep their old addresses. */
test('the old Google addresses are rewritten to the one function, ahead of the catch-all', () => {
  const rewrites = (JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string; destination: string }[] }).rewrites;
  const at = (source: string) => rewrites.findIndex(r => r.source === source);
  const routes: Record<string, string> = {
    '/api/google-calendar-connections': '/api/google?route=connections',
    '/api/google-calendar-events': '/api/google?route=events',
    '/api/google-calendar-oauth-callback': '/api/google?route=callback',
  };
  for (const [source, destination] of Object.entries(routes)) {
    expect(at(source)).toBeGreaterThanOrEqual(0);
    expect(rewrites[at(source)].destination).toBe(destination);
    expect(at(source)).toBeLessThan(at('/api/(.*)'));
  }
});

test('the function sends each route to its handler', async () => {
  let to = '';
  await google({ method: 'GET', headers: {}, query: { route: 'callback', code: 'c', state: 's' } }, { setHeader() {}, redirect: (u: string) => { to = u; }, status: () => ({ json() {} }) });
  expect(to).toBe('/settings#gcal_code=c&gcal_state=s');
  // Begun in the iPhone app: the code goes back to the app, and so does Google's no.
  const app = (query: Record<string, string>) => google({ method: 'GET', headers: {}, query: { route: 'callback', ...query } }, { setHeader() {}, redirect: (u: string) => { to = u; }, status: () => ({ json() {} }) });
  await app({ code: 'c/1', state: 'app.s' });
  expect(to).toBe('somastudy://calendar?code=c%2F1&state=app.s');
  await app({ error: 'access_denied', state: 'app.s' });
  expect(to).toBe('somastudy://calendar?error=access_denied');
  const statuses: number[] = [];
  const res = { setHeader() {}, status: (n: number) => { statuses.push(n); return { json() {}, end() {} }; } };
  await google({ method: 'GET', headers: {}, query: { route: 'events' } }, res);
  await google({ method: 'GET', headers: {}, query: { route: 'connections' } }, res);
  await google({ method: 'GET', headers: {}, query: {} }, res);
  expect(statuses).toEqual([405, 405, 405]);
});

test('api/ stays within the 12-function limit', () => {
  const functions = readdirSync('api').filter(f => /\.(ts|js)$/.test(f) && !f.startsWith('_'));
  expect(functions.length).toBeLessThanOrEqual(12);
});
