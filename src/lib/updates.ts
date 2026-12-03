/**
 * The update card (shared/UpdateCard.tsx): what changed in Soma, shown once
 * per account the first time it's opened after an update. For the next one,
 * change `id`, `since` and `items` (a new kind of slide needs a scene in
 * shared/UpdateScenes.tsx).
 */
export const UPDATE = {
  id: '2026-12-04',
  /** Accounts made after this never saw the old version; the tour covers them. */
  since: '2026-12-03T00:00:00Z',
  title: 'What’s new in Soma',
  items: [
    { scene: 'rows', name: 'A calmer Soma', body: 'Your day is a plain list, and every page now looks and works the same. Point at a block to start it or check it off.' },
    { scene: 'plan', name: 'A plan that explains itself', body: 'When Soma moves something, the plan says where it was and why. Open the block to put it back.' },
    { scene: 'loose', name: 'Loose ends, one at a time', body: 'Work you didn’t finish gets its own line, most important first. Answer it or leave it, and Soma plans the rest.' },
    { scene: 'together', name: 'Overlaps and pins', body: 'Things at the same time sit side by side. Pin a block, and Soma’s chat won’t move it unless you ask.' },
    { scene: 'brief', name: 'Daily brief', body: 'What you missed and what’s due, with announcements and grades from your classes.' },
    { scene: 'chat', name: 'A more natural Soma', body: 'Soma talks like a person, plans homework in your class’s order, and can change a task’s steps for you.' },
  ],
} as const;

const key = (userId: string) => `soma_update_seen:${userId}`;
export function seenHere(userId: string): boolean {
  try { return localStorage.getItem(key(userId)) === UPDATE.id; } catch { return false; }
}
export function markSeenHere(userId: string) {
  try { localStorage.setItem(key(userId), UPDATE.id); } catch { /* the account remembers it */ }
}
/** Whether this account gets the card: it was here before the update and hasn't seen it, here or elsewhere. */
export const shouldShow = (user: { id: string; created_at?: string }, accountSeen: unknown): boolean =>
  !(Date.parse(user.created_at ?? '') >= Date.parse(UPDATE.since)) && accountSeen !== UPDATE.id && !seenHere(user.id);
/** The regression tests turn the card off in every browser they open (playwright.config.ts), except its own. */
export const updatesOff = () => { try { return localStorage.getItem('soma_updates_off') === '1'; } catch { return false; } };
