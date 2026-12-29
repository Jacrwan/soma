/// <reference types="node" />
import Stripe from 'stripe';
import { isConnectedAppToken } from './_delegated';
import { createClient } from '@supabase/supabase-js';
import { isRateLimited } from './_rateLimit';
import { deleteUserData } from './_deleteUserData';

const ALLOWED_ORIGINS = [
  'https://somastudy.app',
  ...(process.env.NODE_ENV !== 'production' ? ['http://localhost:5173'] : []),
];

function applyCors(req: any, res: any): boolean {
  const origin = req.headers['origin'] as string | undefined;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') { res.status(204).end(); return true; }
  return false;
}

/**
 * Cancels the subscription on file, if one can still bill. False when it
 * could not be canceled: the account is then left alone. Until 2026-11-15 a
 * failed cancel was ignored and the account deleted anyway, which removed
 * the only record of a subscription that went on charging. A subscription
 * Stripe no longer has is already gone, and counts as stopped.
 */
export async function stopBilling(
  sub: { stripe_subscription_id?: string | null; status?: string | null } | null,
  cancel: ((subscriptionId: string) => Promise<unknown>) | null,
): Promise<boolean> {
  if (!sub?.stripe_subscription_id || sub.status === 'canceled' || sub.status === 'incomplete_expired') return true;
  if (!cancel) return false;
  try { await cancel(sub.stripe_subscription_id); return true; }
  catch (e) { return (e as { code?: string } | null)?.code === 'resource_missing'; }
}

export default async function handler(req: any, res: any) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (isRateLimited(req, 'delete-account', { max: 3, windowMs: 60_000 })) {
    return res.status(429).json({ error: 'Too many requests' });
  }

  const authHeader = req.headers['authorization'] as string | undefined;
  if (!authHeader?.startsWith('Bearer ')) return res.status(401).json({ error: 'No token' });
  const token = authHeader.slice(7);

  const supabaseUrl = process.env.VITE_SUPABASE_URL ?? '';
  const serviceKey  = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  const stripeKey   = process.env.STRIPE_SECRET_KEY ?? '';
  if (!supabaseUrl || !serviceKey) {
    return res.status(500).json({ error: 'Server not configured' });
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: { user }, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !user) return res.status(401).json({ error: 'Invalid token' });

  if (isConnectedAppToken(token)) return res.status(403).json({ error: 'not_for_connected_apps' });
  const uid = user.id;

  // Cancel the Stripe subscription before deleting (prevent ghost billing).
  // Anything not yet canceled — trialing, active, past due, unpaid — would
  // keep charging the card of an account that no longer exists. Until
  // 2026-10-21 only trialing and active ones were canceled.
  const { data: sub, error: lookupError } = await admin
    .from('subscriptions')
    .select('stripe_subscription_id, status')
    .eq('user_id', uid)
    .maybeSingle();
  // Without knowing, deleting could leave a subscription billing nobody.
  if (lookupError) return res.status(503).json({ error: 'Could not reach billing. Nothing was deleted; please try again.' });
  const stopped = await stopBilling(sub, stripeKey ? id => new Stripe(stripeKey).subscriptions.cancel(id) : null);
  if (!stopped) return res.status(503).json({ error: 'Could not cancel your subscription. Nothing was deleted; please try again, or cancel it in Settings first.' });

  // Delete the user's files and rows. Failures are logged by name only (no
  // user data) and don't block deleting the account itself.
  const failed = await deleteUserData(admin, uid, user.email);
  if (failed.length) console.error('[delete-account] cleanup steps failed:', failed.join(', '));

  const { error: delErr } = await admin.auth.admin.deleteUser(uid);
  if (delErr) {
    console.error('[delete-account] deleteUser failed:', delErr.message);
    return res.status(500).json({ error: 'Request failed' });
  }

  return res.status(200).json({ success: true });
}
