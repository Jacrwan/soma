import type { MoveEntry } from './moveLog';

/**
 * How often missed work was put back (2026-12-03): after three days it was
 * moved and not done, Soma stops and asks whether to keep it. "Keep it"
 * starts the count over, on this device.
 */
export const MAX_SKIPS = 3;
const MISSED = /^You hadn[’']t started it/;
export function skipsOf(moves: MoveEntry[], todoId: string, since = ''): number {
  const days = moves.filter(e => e.status === 'moved' && e.todoId === todoId && e.from && MISSED.test(e.reason) && e.at > since)
    .map(e => new Date(e.from!.start).toDateString());
  return new Set(days).size;
}
const key = (userId: string) => `soma_kept_work:${userId}`;
const read = (userId: string): Record<string, string> => { try { return JSON.parse(localStorage.getItem(key(userId)) ?? '{}') as Record<string, string>; } catch { return {}; } };
export const keptSince = (userId: string, todoId: string): string => read(userId)[todoId] ?? '';
export function keepWork(userId: string, todoId: string, at = new Date()) {
  try { localStorage.setItem(key(userId), JSON.stringify({ ...read(userId), [todoId]: at.toISOString() })); } catch { /* asked again */ }
}
