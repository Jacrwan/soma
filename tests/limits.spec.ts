import { test, expect } from '@playwright/test';
import { htmlToText } from '../api/_html';
import { metaRefreshTarget } from '../api/import-schedule';
import { budgetStatus } from '../api/_budget';
import { startReply, endReply } from '../api/chat';
import { mayUseUrlSession } from '../src/lib/urlSession';

test('a large broken page reads as fast as a good one', () => {
  for (const piece of ['<', '<meta ', '<script', '<style>', '<!--', '<a<']) {
    const page = piece.repeat(Math.ceil(1_000_000 / piece.length));
    const t = Date.now();
    htmlToText(page); metaRefreshTarget(page, 'https://x.edu/');
    expect(Date.now() - t, piece).toBeLessThan(1500);
  }
  expect(htmlToText('<style>a{}</style><p>One &amp; two</p><!-- no --><table><tr><td>A</td><td>B</td></tr></table><script>x</script>5 < 6').replace(/\s+/g, ' ')).toBe('One & two | A | B 5 < 6');
});

test('every row of a busy month is counted', async () => {
  const rows = Array.from({ length: 2500 }, () => ({ cost_usd: 0.001 }));
  const usage = () => Object.assign(Promise.resolve({ data: rows.slice(0, 1000), error: null, count: rows.length }), { order: () => ({ order: () => ({ range: async (a: number, b: number) => ({ data: rows.slice(a, b + 1), error: null }) }) }) });
  const admin = { from: (t: string) => ({ select: () => ({ eq: () => ({ gte: () => t === 'ai_usage' ? usage() : Promise.resolve({ data: [], error: null }), maybeSingle: async () => ({ data: null, error: null }) }) }) }) };
  expect((await budgetStatus(admin as never, 'u'))?.used).toBe(2.5);
});

test('only so many replies at once', () => {
  expect([1, 2, 3, 4, 5].map(() => startReply('a'))).toEqual([true, true, true, true, false]);
  expect(startReply('b')).toBe(true);
  endReply('a');
  expect(startReply('a')).toBe(true);
});

test('a sign-in link never swaps the account this browser is in', () => {
  const token = (sub: string) => `x.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.y`;
  const here = JSON.stringify({ user: { id: 'me' } });
  expect(mayUseUrlSession({ access_token: token('me') }, here)).toBe(true);
  expect(mayUseUrlSession({ access_token: token('me') }, null)).toBe(true);
  expect(mayUseUrlSession({ access_token: token('other') }, here)).toBe(false);
  expect(mayUseUrlSession({ access_token: 'junk' }, here)).toBe(false);
  expect(mayUseUrlSession({ access_token: token('me') }, 'not json')).toBe(true);
  expect(mayUseUrlSession({ error_description: 'x' }, here)).toBe(true);
  expect(mayUseUrlSession({}, here)).toBe(false);
});
