/**
 * Invite friends (api/_referrals.ts). A visit to somastudy.app/?ref=<code>
 * keeps the code on this browser; once a new account signs in here, the
 * server counts it for the friend who shared the link. Old accounts never
 * claim: only sign-ups count.
 */
import type { Session } from '@supabase/supabase-js';
import { account, lastSeen, remember } from './lastSeen';

const KEY = 'soma_ref';
const KEEP_MS = 30 * 86_400_000;
const NEW_ACCOUNT_MS = 7 * 86_400_000;

export type ReferralReward = { grantedAt: string; status: 'pending' | 'applied' | 'not_needed'; how: string | null; endsAt: string | null };
export type ReferralStatus = {
  code: string;
  counted: number;
  needed: number;
  waitUntil: string | null;
  windowDays: number;
  totalFriends: number;
  rewards: ReferralReward[];
};

export class ReferralsNotSetUpError extends Error {
  constructor() { super('Invites aren’t set up yet.'); }
}

/** Friends who must sign up within 2 months for a free week: api/_referrals.ts FRIENDS_NEEDED. */
export const FRIENDS_NEEDED = 5;

export const inviteLink = (code: string) => `https://somastudy.app/?ref=${code}`;

/** Keeps a ?ref= code from the address, for the sign-up that follows. Only a code Soma makes
 * (newCode, api/_referrals.ts): an old ?ref=reddit link must not replace a friend's. */
export function captureRef(search: string = window.location.search): void {
  const code = new URLSearchParams(search).get('ref')?.trim().toLowerCase();
  if (!code || !/^[a-hjkmnp-z2-9]{8}$/.test(code)) return;
  try { localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() })); } catch { /* private mode */ }
}

export function pendingCode(): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const { code, at } = JSON.parse(raw) as { code?: string; at?: number };
    if (!code || !at || Date.now() - at > KEEP_MS) { localStorage.removeItem(KEY); return null; }
    return code;
  } catch { return null; }
}

let claiming = false;
/**
 * Called on sign-in. Sends the kept code once, for a new account. Answers with
 * the code when it can't count as a sign-up, because this account was here
 * already: the friend who shared it can still be added (lib/friends.ts).
 */
export async function claimPendingRef(session: Session | null): Promise<string | null> {
  // The code kept on this browser, or the one saved on the account at sign-up
  // (a confirmation link opened on another device has no kept code).
  const meta = session?.user.user_metadata?.ref;
  const doneKey = `soma_ref_done_${session?.user.id}`;
  let fromAccount = false;
  let code = pendingCode();
  if (!code && typeof meta === 'string' && /^[a-z0-9]{6,16}$/.test(meta)) {
    try { if (localStorage.getItem(doneKey)) return null; } catch { /* private mode */ }
    code = meta;
    fromAccount = true;
  }
  if (!code || !session || claiming) return null;
  const created = Date.parse(session.user.created_at ?? '');
  if (!Number.isFinite(created) || Date.now() - created > NEW_ACCOUNT_MS) {
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
    return fromAccount ? null : code;
  }
  claiming = true;
  try {
    const res = await fetch('/api/stripe', {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'referral-claim', code }),
    });
    // Kept only when it might work later: an unconfirmed email, or a hiccup.
    const data = await res.json().catch(() => ({})) as { result?: string };
    if (!['unconfirmed', 'retry', 'not_set_up'].includes(data.result ?? 'retry')) {
      if (fromAccount) localStorage.setItem(doneKey, '1');
      else localStorage.removeItem(KEY);
    }
    if (!fromAccount && (data.result === 'already' || data.result === 'not_new')) return code;
  } catch { /* try again next sign-in */ } finally { claiming = false; }
  return null;
}

/** As it was last time, until loadReferralStatus answers. */
export const lastReferralStatus = () => lastSeen<ReferralStatus>('referrals')?.value ?? null;

export async function loadReferralStatus(): Promise<ReferralStatus> {
  const who = account();
  const { supabase } = await import('./supabase');
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Please sign in again.');
  const res = await fetch('/api/stripe', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'referral-status' }),
  });
  const body = await res.json().catch(() => ({})) as Partial<ReferralStatus> & { error?: string };
  if (body.error === 'not_set_up') throw new ReferralsNotSetUpError();
  if (!res.ok || !body.code) throw new Error(body.error ?? 'Couldn’t load your invite link. Please retry.');
  remember(who, 'referrals', body);
  return body as ReferralStatus;
}
