/**
 * The update card (shared/UpdateCard.tsx): what changed in Soma, shown once
 * per account the first time it's opened after an update. For the next one,
 * change `id`, `since` and `items` (a new kind of slide needs a scene in
 * shared/UpdateScenes.tsx).
 */
export const UPDATE = {
  id: '2026-12-03',
  /** Accounts made after this never saw the old version; the tour covers them. */
  since: '2026-12-03T00:00:00Z',
  title: 'What’s new in Soma',
  items: [
    { scene: 'plan', name: 'A plan that explains itself', body: 'When Soma moves something, the plan says where it was and why. Open the block to put it back.' },
    { scene: 'due', name: 'Deadlines on your blocks', body: 'Each block shows when its work is due. Open one to finish the whole assignment.' },
    { scene: 'brief', name: 'Daily brief', body: 'What you missed, what’s due and what’s coming, with announcements and grades from your classes.' },
    { scene: 'less', name: 'Less to click through', body: 'The plan is a plain list now. Small decisions wait behind one line, and you can leave any of them.' },
    { scene: 'chat', name: 'A more natural Soma', body: 'Soma talks like a person, and plans homework in your class’s order. Something off? Tell us in the chat bubble.' },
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
