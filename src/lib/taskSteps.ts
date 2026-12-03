import type { TaskStep } from './taskDetails';

/**
 * A task's steps as Soma asked for them in chat (2026-12-03): the whole list
 * as it should be, in order. A step keeps its identity (and so its sitting and
 * its check) by its name, or by `was` when it's renamed. Kept free of runtime
 * imports so tests load it on its own.
 */
export const MAX_STEPS = 12;
const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

export function readSteps(raw: unknown, current: TaskStep[], newId: () => string): { steps: TaskStep[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: 'the steps weren’t a list' };
  if (raw.length > MAX_STEPS) return { error: `a task can have up to ${MAX_STEPS} steps` };
  const left = [...current], out: TaskStep[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    const title = typeof r?.title === 'string' ? r.title.trim().slice(0, 100) : '';
    if (!title) return { error: 'a step had no name' };
    if (out.some(s => key(s.title) === key(title))) return { error: `two steps are named “${title}”` };
    const at = (name: string) => left.findIndex(s => key(s.title) === key(name));
    const i = typeof r.was === 'string' && at(r.was) >= 0 ? at(r.was) : at(title);
    const was = i >= 0 ? left.splice(i, 1)[0] : undefined;
    const n = Number(r.minutes), minutes = Number.isFinite(n) && n > 0 ? Math.min(480, Math.max(5, Math.round(n))) : was?.minutes ?? 30;
    const done = typeof r.done === 'boolean' ? r.done : !!was?.done;
    out.push({ id: was?.id ?? newId(), title, minutes, ...(done ? { done: true } : {}) });
  }
  return { steps: out };
}

const names = (list: string[]) => list.length <= 2 ? list.join(' and ') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
/** What changes, in words, or '' when nothing does. */
export function stepsNote(from: TaskStep[], to: TaskStep[]): string {
  if (!to.length) return from.length ? `Clears its ${from.length} ${from.length === 1 ? 'step' : 'steps'}. The task stays.` : '';
  if (!from.length) return `${to.length} ${to.length === 1 ? 'step' : 'steps'}: ${to.map(s => `${s.title} (${s.minutes} min)`).join(', ')}`;
  const was = new Map(from.map(s => [s.id, s])), still = new Set(to.map(s => s.id));
  const kept = to.filter(s => was.has(s.id)), added = to.filter(s => !was.has(s.id)), gone = from.filter(s => !still.has(s.id));
  const parts = [
    added.length && `Adds ${names(added.map(s => `${s.title} (${s.minutes} min)`))}`,
    gone.length && `Removes ${names(gone.map(s => s.title))}`,
    ...kept.filter(s => was.get(s.id)!.title !== s.title).map(s => `Renames ${was.get(s.id)!.title} to ${s.title}`),
    ...kept.filter(s => was.get(s.id)!.minutes !== s.minutes).map(s => `${s.title}: ${was.get(s.id)!.minutes} to ${s.minutes} min`),
    kept.some(s => s.done && !was.get(s.id)!.done) && `Checks off ${names(kept.filter(s => s.done && !was.get(s.id)!.done).map(s => s.title))}`,
    kept.some(s => !s.done && was.get(s.id)!.done) && `Unchecks ${names(kept.filter(s => !s.done && was.get(s.id)!.done).map(s => s.title))}`,
    kept.map(s => s.id).join() !== from.filter(s => still.has(s.id)).map(s => s.id).join() && `New order: ${to.map(s => s.title).join(', ')}`,
  ].filter((x): x is string => !!x);
  return parts.join(' · ');
}

/** "1 Outline 60m done; 2 Draft 60m" */
export const stepsLine = (steps: TaskStep[]) => steps.map((s, i) => `${i + 1} ${s.title} ${s.minutes}m${s.done ? ' done' : ''}`).join('; ');
/** The same list, to tell whether it changed since a card was made. */
export const stepsSig = (steps: TaskStep[]) => JSON.stringify(steps.map(s => [s.id, s.title, s.minutes, !!s.done]));
