import { supabase } from './supabase';
import { storage } from './storage';
import { availabilityFrom, sameAvailability, type Availability } from './taskScheduler';

/**
 * Study availability (study hours, sitting lengths, breaks, daily limit, the
 * Scheduling choices): one source for every planner (Stage 3.1, 2026-12-06).
 *
 * The contract
 * - For a signed-in student the synced settings row (`settings.data`) is the
 *   source: `studyWindow`, `chunks`, `schedule`, `invadePersonalTime`, and
 *   `availabilityUpdatedAt` (when they last changed, set by whoever saves).
 *   The extension reads only that row.
 * - This browser's copy (`soma_settings`) is a cache: what the app's
 *   scheduler, Insights and Settings read between syncs. `soma_availability_meta`
 *   says whose copy it is, which synced version it matches (`stamp`), and
 *   whether a change made here hasn't reached the account yet (`pending`,
 *   with the version it was made on, `base`).
 * - A change in Settings is written here and sent to the account at once
 *   (`saveAvailability`). Offline or failed: kept here as pending, used on
 *   this device, and sent on the next sync.
 * - Sync (`syncAvailability`, before every scheduler run, before a forecast,
 *   on sign-in): the account's version wins unless this device holds a
 *   pending change made on that same version, which is then sent. A pending
 *   change made on an older version (the hours changed on another device
 *   meanwhile) is not sent and not thrown away: it's kept as `conflict` and
 *   Settings asks which to keep.
 * - Another account's copy is never used (claimLocalCache clears it on a
 *   switch; the meta's `userId` is checked too). Can't read the account:
 *   this device's copy if it's this account's, else Soma's defaults.
 * - A device from before 3.1 (no meta): the account's hours win if it has
 *   any; if this copy differs, it's kept as `conflict` for the student to
 *   choose. An account with none yet gets this device's (migration), on a
 *   run that may write (never from a forecast). An account with no hours
 *   never resets this account's copy here to Soma's defaults.
 */

const META_KEY = 'soma_availability_meta';
export const AVAILABILITY_CHANGED = 'soma_availability_changed';
const FIELDS = ['studyWindow', 'chunks', 'schedule', 'invadePersonalTime'] as const;

export type AvailabilityMeta = {
  userId: string;
  /** The account's `availabilityUpdatedAt` this copy matches (null: never stamped). */
  stamp: string | null;
  /** A change made here that the account doesn't have yet. */
  pending?: boolean;
  /** The account's version that change was made on. */
  base?: string | null;
  /** Hours changed here and elsewhere: this device's version, kept for the student to choose. */
  conflict?: Availability;
};
export type AvailabilityState = {
  availability: Availability | null;
  /** synced: the account's; device: this browser's (pending, offline, or not yet in the account); default: none set anywhere readable. */
  source: 'synced' | 'device' | 'default';
  pending: boolean;
  offline: boolean;
  conflict: boolean;
};

export function readMeta(): AvailabilityMeta | null {
  try { const m = JSON.parse(localStorage.getItem(META_KEY) ?? 'null'); return m && typeof m.userId === 'string' ? m : null; } catch { return null; }
}
function writeMeta(m: AvailabilityMeta | null) {
  if (m) localStorage.setItem(META_KEY, JSON.stringify(m)); else localStorage.removeItem(META_KEY);
}
/** This device's copy, if study hours were ever set in it. */
export function deviceAvailability(): Availability | null {
  try { return availabilityFrom(JSON.parse(localStorage.getItem('soma_settings') ?? 'null')); } catch { return null; }
}
/** Put availability into this device's copy (the rest of its settings stay). Says whether anything changed. */
function applyLocal(a: Availability | null): boolean {
  if (sameAvailability(a, deviceAvailability())) return false;
  const s = { ...storage.getSomaSettings() } as Record<string, unknown>;
  for (const k of FIELDS) delete s[k];
  if (a) Object.assign(s, a);
  else s.studyWindow = { start: '08:00', end: '23:00' };
  storage.setSomaSettings(s as never);
  return true;
}
const changed = () => { try { window.dispatchEvent(new Event(AVAILABILITY_CHANGED)); } catch { /* not in a browser */ } };

async function readRemote(userId: string): Promise<{ availability: Availability | null; stamp: string | null }> {
  const { data, error } = await supabase.from('settings').select('data').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  const d = (data?.data ?? null) as Record<string, unknown> | null;
  return { availability: availabilityFrom(d), stamp: typeof d?.availabilityUpdatedAt === 'string' ? d.availabilityUpdatedAt : null };
}
async function push(a: Availability): Promise<string> {
  const stamp = new Date().toISOString();
  await storage.saveSettings({ ...a, availabilityUpdatedAt: stamp } as never);
  return stamp;
}

let inFlight: { userId: string; write: boolean; promise: Promise<AvailabilityState> } | null = null;

/**
 * Bring this device's copy in step with the account, and say what planners
 * should use. `write: false` (forecasts): nothing is sent to the account,
 * even a pending change or a migration; this device's version is used and
 * said to be this device's.
 */
export function syncAvailability(userId: string, { write = true } = {}): Promise<AvailabilityState> {
  if (inFlight && inFlight.userId === userId && (inFlight.write || !write)) return inFlight.promise;
  const promise = run(userId, write).finally(() => { if (inFlight?.promise === promise) inFlight = null; });
  inFlight = { userId, write, promise };
  return promise;
}

async function run(userId: string, write: boolean): Promise<AvailabilityState> {
  const meta = readMeta();
  const mine = meta?.userId === userId ? meta : null;
  const device = mine || !meta ? deviceAvailability() : null;
  let remote: Awaited<ReturnType<typeof readRemote>>;
  try { remote = await readRemote(userId); }
  catch {
    // Offline: this account's copy here, never another account's.
    if (mine) return { availability: device, source: device ? 'device' : 'default', pending: !!mine.pending, offline: true, conflict: !!mine.conflict };
    if (!meta && device) return { availability: device, source: 'device', pending: false, offline: true, conflict: false };
    return { availability: null, source: 'default', pending: false, offline: true, conflict: false };
  }
  const take = (next: AvailabilityMeta): AvailabilityState => {
    writeMeta(next);
    if (applyLocal(remote.availability)) changed();
    return { availability: remote.availability, source: remote.availability ? 'synced' : 'default', pending: false, offline: false, conflict: !!next.conflict };
  };

  // This device's change, made on the account's current version: it goes up.
  if (mine?.pending && (mine.base ?? null) === remote.stamp && device) {
    if (!write) return { availability: device, source: 'device', pending: true, offline: false, conflict: !!mine.conflict };
    try {
      const stamp = await push(device);
      writeMeta({ userId, stamp, ...(mine.conflict ? { conflict: mine.conflict } : {}) });
      return { availability: device, source: 'synced', pending: false, offline: false, conflict: !!mine.conflict };
    } catch {
      return { availability: device, source: 'device', pending: true, offline: true, conflict: !!mine.conflict };
    }
  }
  // The account has no hours and this device has this account's: an account
  // without hours isn't a newer setting, so it never resets this copy. This
  // device's go up (a device from before this contract, or one whose first
  // save didn't arrive), once: sent before and still missing, it's left alone
  // unless it changed here since.
  if (!remote.availability && device && (mine || !meta)) {
    if (!write || (mine?.stamp && !mine.pending)) return { availability: device, source: mine?.stamp && !mine.pending ? 'synced' : 'device', pending: !!mine?.pending, offline: false, conflict: !!mine?.conflict };
    try {
      const stamp = await push(device);
      writeMeta({ userId, stamp, ...(mine?.conflict ? { conflict: mine.conflict } : {}) });
      return { availability: device, source: 'synced', pending: false, offline: false, conflict: !!mine?.conflict };
    } catch {
      return { availability: device, source: 'device', pending: !!mine?.pending, offline: true, conflict: !!mine?.conflict };
    }
  }
  // A change made here on an older version: the account's newer one wins; this one is kept to choose from.
  if (mine?.pending && device && !sameAvailability(device, remote.availability)) {
    return take({ userId, stamp: remote.stamp, conflict: device });
  }
  // A device from before this contract.
  if (!mine) {
    const differs = !!meta ? false : !!device && !!remote.availability && !sameAvailability(device, remote.availability);
    return take({ userId, stamp: remote.stamp, ...(differs && device ? { conflict: device } : {}) });
  }
  return take({ userId, stamp: remote.stamp, ...(mine.conflict ? { conflict: mine.conflict } : {}) });
}

/**
 * A change from Settings (or an applied recommendation): written here, then
 * sent to the account. Resolves with whether it reached the account; when it
 * didn't, it stays pending here and goes up on the next sync.
 */
export async function saveAvailability(userId: string, a: Availability): Promise<{ synced: boolean }> {
  const meta = readMeta();
  const mine = meta?.userId === userId ? meta : { userId, stamp: null };
  writeMeta({ ...mine, pending: true, base: mine.pending ? mine.base ?? null : mine.stamp });
  if (applyLocal(a)) changed();
  try {
    // Only if the account hasn't moved on since this device's version.
    const remote = await readRemote(userId);
    const base = readMeta()?.base ?? null;
    // (An account with no hours hasn't moved on: it has nothing newer.)
    if (remote.availability && remote.stamp !== base && !sameAvailability(remote.availability, a)) {
      writeMeta({ userId, stamp: remote.stamp, conflict: a });
      if (applyLocal(remote.availability)) changed();
      return { synced: false };
    }
    const stamp = await push(a);
    const now = readMeta();
    writeMeta({ userId, stamp, ...(now?.conflict ? { conflict: now.conflict } : {}) });
    return { synced: true };
  } catch {
    return { synced: false };
  }
}

/** The student chose in Settings: keep this device's hours (sent to the account) or the account's (this device's dropped). */
export async function resolveConflict(userId: string, keep: 'device' | 'account'): Promise<{ synced: boolean }> {
  const meta = readMeta();
  if (!meta || meta.userId !== userId || !meta.conflict) return { synced: true };
  const mine = meta.conflict;
  writeMeta({ userId, stamp: meta.stamp });
  if (keep === 'account') { changed(); return { synced: true }; }
  return saveAvailability(userId, mine);
}

/** For planners: sync, then this device's copy (now the account's, unless pending or offline). */
export async function availabilityFor(userId: string, opts: { write?: boolean } = {}): Promise<AvailabilityState> {
  return syncAvailability(userId, opts);
}
