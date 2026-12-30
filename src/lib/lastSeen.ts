/**
 * What a page showed last time, kept in this browser, so it opens whole and
 * brings itself up to date behind (2026-12-29). Only ever a first picture: the
 * real answer replaces it, and nothing is decided from it.
 *
 * It belongs to one account. Signing out, or another account signing in,
 * clears it (App.tsx, storage.claimLocalCache).
 */
const PREFIX = 'soma_last:', KEEP_MS = 14 * 86_400_000;

/** Whose browser this is now. Written by storage.claimLocalCache before anything shows. */
export function account(): string {
  try { return localStorage.getItem('soma_local_owner') ?? ''; } catch { return ''; }
}

export function lastSeen<T>(what: string): { value: T; at: number } | undefined {
  try {
    const kept = JSON.parse(localStorage.getItem(PREFIX + what) ?? 'null') as { who: string; at: number; value: T } | null;
    return kept && kept.who === account() && Date.now() - kept.at < KEEP_MS ? { value: kept.value, at: kept.at } : undefined;
  } catch { return undefined; }
}

/** `who` is the account the answer was asked for; someone else may have signed in since. Undefined forgets it. */
export function remember(who: string, what: string, value: unknown): void {
  try {
    if (!who || who !== account()) return;
    if (value === undefined) localStorage.removeItem(PREFIX + what);
    else localStorage.setItem(PREFIX + what, JSON.stringify({ who, at: Date.now(), value }));
  } catch { /* storage blocked or full: it loads as it did before */ }
}

export function forgetLastSeen(): void {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k); } catch { /* nothing kept */ }
}
