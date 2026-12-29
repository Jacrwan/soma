/// <reference types="node" />
import Stripe from 'stripe';
import { isConnectedAppToken } from './_delegated';
import { createClient } from '@supabase/supabase-js';
import { isRateLimited } from './_rateLimit';
import { TRIAL_DAYS, EXTENSION_MS, trialLengthMs, computeStatus } from './_trial';
import { budgetStatus, TOPUP_PRICE_CENTS, TOPUP_ADDS_USD } from './_budget';
import { claimReferral, referralStatus, FREE_WEEK_DAYS } from './_referrals';
import { sendReport, sendSupportMessage } from './_support';
import { joinTeam, sendTeamCode, teamCounts } from './_schoolTeam';

const ALLOWED_ORIGINS = [
  'https://somastudy.app',
  ...(process.env.NODE_ENV !== 'production' ? ['http://localhost:5173'] : []),
];

function applyCors(req: any, res: any): boolean {
  const origin = req.headers['origin'] as string | undefined;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') { res.status(204).end(); return true; }
  return false;
}

function origin(req: any): string {
  const raw = req.headers['origin'] as string | undefined;
  return raw && ALLOWED_ORIGINS.includes(raw) ? raw : 'https://somastudy.app';
}

// ── Action handlers ───────────────────────────────────────────────────────────

export async function getSubscription(user: any, admin: any, res: any) {
  const { data: sub, error } = await admin
    .from('subscriptions')
    // '*' so free_week_until is read once referrals_support_migration.sql has
    // run, and nothing breaks before it has.
    .select('*')
    .eq('user_id', user.id)
    .maybeSingle();

  if (error) return res.status(503).json({ error: 'Could not verify subscription. Please try again.' });
  if (!sub) return res.json({ status: 'free' });

  const status = computeStatus(sub);

  const trialEndsAt = sub.stripe_subscription_id
    ? (sub.current_period_end ?? null)
    : (sub.trial_start
        ? new Date(new Date(sub.trial_start).getTime() + trialLengthMs(sub.trial_start)).toISOString()
        : null);

  const extensionEndsAt = sub.extension_start
    ? new Date(new Date(sub.extension_start).getTime() + EXTENSION_MS).toISOString()
    : null;

  return res.json({
    status,
    plan: sub.plan ?? 'monthly',
    trialStart: sub.trial_start,
    trialEndsAt,
    extensionStart: sub.extension_start,
    extensionEndsAt,
    currentPeriodEnd: sub.current_period_end,
    cancelAtPeriodEnd: sub.cancel_at_period_end,
  });
}

async function createSetupIntent(user: any, admin: any, stripe: Stripe, res: any) {
  const { data: existing } = await admin
    .from('subscriptions')
    .select('status, stripe_customer_id, stripe_subscription_id')
    .eq('user_id', user.id)
    .single();

  if (existing?.stripe_subscription_id) {
    return res.status(409).json({ error: 'Subscription already exists' });
  }

  let customerId = existing?.stripe_customer_id as string | undefined;
  if (!customerId) {
    const customer = await stripe.customers.create({
      email: user.email,
      metadata: { supabase_user_id: user.id },
    });
    customerId = customer.id;
  }

  const now = new Date().toISOString();
  await admin.from('subscriptions').upsert(
    { user_id: user.id, stripe_customer_id: customerId, status: existing?.status ?? 'free', updated_at: now },
    { onConflict: 'user_id' },
  );

  const setupIntent = await stripe.setupIntents.create({
    customer: customerId,
    usage: 'off_session',
    payment_method_types: ['card'],
    metadata: { supabase_user_id: user.id },
  });

  return res.json({
    clientSecret: setupIntent.client_secret,
    customerId,
    trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 86_400_000).toISOString(),
  });
}

async function createSubscription(user: any, admin: any, stripe: Stripe, body: Record<string, unknown>, res: any) {
  const monthlyPriceId  = process.env.STRIPE_PRICE_ID_MONTHLY ?? '';
  const semesterPriceId = process.env.STRIPE_PRICE_ID_SEMESTER ?? '';
  if (!monthlyPriceId || !semesterPriceId) return res.status(500).json({ error: 'Price IDs not configured' });

  const paymentMethodId = typeof body.paymentMethodId === 'string' ? body.paymentMethodId : '';
  const plan = body.plan === 'semester' ? 'semester' : 'monthly';
  if (!paymentMethodId) return res.status(400).json({ error: 'paymentMethodId required' });

  const { data: sub } = await admin
    .from('subscriptions')
    .select('stripe_customer_id, stripe_subscription_id, trial_start')
    .eq('user_id', user.id)
    .single();

  if (!sub?.stripe_customer_id) {
    return res.status(409).json({ error: 'No Stripe customer found — call create-setup-intent first' });
  }
  if (sub.stripe_subscription_id) {
    return res.status(409).json({ error: 'Subscription already exists' });
  }

  const customerId = sub.stripe_customer_id as string;
  await stripe.paymentMethods.attach(paymentMethodId, { customer: customerId });
  await stripe.customers.update(customerId, {
    invoice_settings: { default_payment_method: paymentMethodId },
  });

  // One free trial per account, as at checkout: someone who had one pays from day one.
  const trialEnd = sub.trial_start ? null : Math.floor(Date.now() / 1000) + TRIAL_DAYS * 86_400;
  const subscription = await stripe.subscriptions.create({
    customer: customerId,
    items: [{ price: plan === 'semester' ? semesterPriceId : monthlyPriceId }],
    ...(trialEnd ? { trial_end: trialEnd } : {}),
    default_payment_method: paymentMethodId,
    metadata: { supabase_user_id: user.id, plan },
  });

  const now = new Date().toISOString();
  const trialEndsAt = trialEnd ? new Date(trialEnd * 1000).toISOString() : null;
  await admin.from('subscriptions').upsert(
    {
      user_id: user.id,
      stripe_customer_id: customerId,
      stripe_subscription_id: subscription.id,
      status: subscription.status,
      plan,
      ...(trialEnd ? { trial_start: now, current_period_end: trialEndsAt } : {}),
      cancel_at_period_end: false,
      updated_at: now,
    },
    { onConflict: 'user_id' },
  );

  return res.json({ success: true, subscriptionId: subscription.id, trialEndsAt });
}

/** Stripe statuses after which a subscription can't bill again. */
const ENDED_STATUSES = ['canceled', 'incomplete_expired'];

export async function createCheckoutSession(user: any, admin: any, stripe: Stripe, body: Record<string, unknown>, req: any, res: any) {
  const plan = body.plan === 'semester' ? 'semester' : 'monthly';
  const priceId = plan === 'semester'
    ? process.env.STRIPE_PRICE_ID_SEMESTER ?? ''
    : process.env.STRIPE_PRICE_ID_MONTHLY ?? '';
  if (!priceId) return res.status(500).json({ error: 'Price ID not configured' });

  const { data: sub, error: lookupError } = await admin
    .from('subscriptions')
    .select('status, trial_start, extension_start, stripe_customer_id, stripe_subscription_id')
    .eq('user_id', user.id)
    .maybeSingle();

  // A failed read must not look like a new student: that would hand a payer
  // a second subscription and a second trial.
  if (lookupError) return res.status(503).json({ error: 'Could not verify subscription. Please try again.' });
  if (sub?.status === 'active') return res.status(409).json({ error: 'Already subscribed' });

  // A canceled subscription can be replaced; one that can still bill can't.
  // Stripe decides which, not the stored status. Before 2026-10-21 any stored
  // subscription id was refused, so a canceled student could never come back.
  if (sub?.stripe_subscription_id) {
    let previous: Stripe.Subscription | null = null;
    try {
      previous = await stripe.subscriptions.retrieve(sub.stripe_subscription_id);
    } catch (err: any) {
      if (err?.code !== 'resource_missing') return res.status(503).json({ error: 'Could not verify subscription. Please try again.' });
    }
    if (previous && !ENDED_STATUSES.includes(previous.status)) return res.status(409).json({ error: 'Already subscribed' });
  }

  // One free trial per account: a trial without a card (trial_start), or any
  // Stripe subscription before this one. Someone who had one pays from day one.
  const hasFreeTrial  = !!sub?.trial_start || !!sub?.stripe_subscription_id;
  const trialRunning  = !!sub?.trial_start && !sub.stripe_subscription_id
    && Date.now() <= new Date(sub.trial_start).getTime() + trialLengthMs(sub.trial_start);
  if (trialRunning) return res.status(409).json({ error: 'Free trial has not ended yet' });
  // Free weeks from inviting friends that had nowhere to go yet (_referrals.ts)
  // become trial days; the webhook marks them given when checkout completes.
  const { data: banked } = await admin.from('referral_rewards').select('id').eq('user_id', user.id).eq('status', 'pending');
  const bankedIds: string[] = Array.isArray(banked) ? banked.map((r: { id: string }) => r.id).slice(0, 10) : [];
  const trialDays = (hasFreeTrial ? 0 : TRIAL_DAYS) + bankedIds.length * FREE_WEEK_DAYS;

  let customerId = sub?.stripe_customer_id as string | undefined;
  if (!customerId) {
    const customer = await stripe.customers.create({
      email: user.email,
      metadata: { supabase_user_id: user.id },
    });
    customerId = customer.id;
    const now = new Date().toISOString();
    await admin.from('subscriptions').upsert(
      { user_id: user.id, stripe_customer_id: customerId, status: sub?.status ?? 'free', updated_at: now },
      { onConflict: 'user_id' },
    );
  }

  const org = origin(req);
  const session = await stripe.checkout.sessions.create({
    customer: customerId,
    mode: 'subscription',
    payment_method_collection: 'always',
    line_items: [{ price: priceId, quantity: 1 }],
    subscription_data: {
      ...(trialDays > 0 ? { trial_period_days: trialDays } : {}),
      metadata: { supabase_user_id: user.id, plan },
    },
    ...(bankedIds.length ? { metadata: { supabase_user_id: user.id, referral_rewards: bankedIds.join(',') } } : {}),
    // From sign-up, back to the dashboard tour whether or not they started it.
    success_url: body.from === 'onboarding' ? `${org}/dashboard?walkthrough&subscription=started` : `${org}/day-view?subscription=started`,
    cancel_url: body.from === 'onboarding' ? `${org}/dashboard?walkthrough` : `${org}/pricing`,
  });

  return res.json({ url: session.url });
}

/** How much of this month's Soma is used, for the meter. */
async function getAiBudget(user: any, admin: any, res: any) {
  const dev = process.env.DEVELOPER_EMAIL?.trim().toLowerCase();
  if (dev && user.email?.toLowerCase() === dev) return res.json({ unlimited: true });
  const status = await budgetStatus(admin, user.id);
  return res.json(status ?? { unknown: true });
}

/**
 * A one-time top-up: more Soma until the next reset. Subscribers only; a
 * trial can't buy one. The price is inline, so no Stripe product to set up;
 * the webhook records it when the payment completes.
 */
async function createTopupSession(user: any, admin: any, stripe: Stripe, body: Record<string, unknown>, req: any, res: any) {
  const { data: sub } = await admin.from('subscriptions').select('*').eq('user_id', user.id).maybeSingle();
  if (!sub || computeStatus(sub) !== 'active') return res.status(403).json({ error: 'Top-ups are for subscribers. Your trial includes its own Soma budget.' });
  if (!sub.stripe_customer_id) return res.status(409).json({ error: 'No billing account found. Open Settings → Subscription.' });
  const back = ['/dashboard', '/ai', '/settings'].includes(String(body.returnPath)) ? String(body.returnPath) : '/dashboard';
  const org = origin(req);
  const metadata = { supabase_user_id: user.id, kind: 'ai_topup', adds_usd: String(TOPUP_ADDS_USD) };
  const session = await stripe.checkout.sessions.create({
    customer: sub.stripe_customer_id,
    mode: 'payment',
    line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: TOPUP_PRICE_CENTS, product_data: { name: 'More Soma', description: 'Extra AI use until your next monthly reset' } } }],
    metadata,
    payment_intent_data: { metadata },
    success_url: `${org}${back}?topup=done`,
    cancel_url: `${org}${back}`,
  });
  return res.json({ url: session.url });
}

async function createBillingPortal(user: any, admin: any, stripe: Stripe, req: any, res: any) {
  const { data: sub } = await admin
    .from('subscriptions')
    .select('stripe_customer_id')
    .eq('user_id', user.id)
    .single();

  if (!sub?.stripe_customer_id) return res.status(404).json({ error: 'No subscription found' });

  try {
    const portalSession = await stripe.billingPortal.sessions.create({
      customer: sub.stripe_customer_id,
      return_url: `${origin(req)}/settings`,
    });
    return res.json({ url: portalSession.url });
  } catch (err: any) {
    console.error('[stripe] billing portal error:', err?.message);
    return res.status(500).json({ error: err?.message ?? 'Failed to open billing portal' });
  }
}

async function schoolTeam(action: string, body: Record<string, unknown>, authHeader: string | undefined, res: any) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL ?? '';
  const serviceKey  = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!supabaseUrl || !serviceKey) return res.status(500).json({ error: 'Server not configured' });
  const admin = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  if (action === 'team-counts') {
    const out = await teamCounts(admin);
    return res.status(out.status).json(out.body);
  }
  if (action === 'team-code') {
    const out = await sendTeamCode(admin, body, serviceKey);
    return res.status(out.status).json(out.body);
  }
  // Signed in is a bonus, not a condition: a stale token joins as a guest.
  let userId: string | null = null;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7);
    const { data } = await admin.auth.getUser(token);
    if (data.user && isConnectedAppToken(token)) return res.status(403).json({ error: 'not_for_connected_apps' });
    userId = data.user?.id ?? null;
  }
  const out = await joinTeam(admin, userId, body, serviceKey);
  return res.status(out.status).json(out.body);
}

// ── Main handler ──────────────────────────────────────────────────────────────

const RATE_LIMITS: Record<string, { max: number; windowMs: number }> = {
  'get-subscription':         { max: 30, windowMs: 60_000 },
  'create-setup-intent':      { max: 10, windowMs: 60_000 },
  'create-subscription':      { max: 10, windowMs: 60_000 },
  'create-checkout-session':  { max: 5,  windowMs: 60_000 },
  'create-billing-portal':    { max: 5,  windowMs: 60_000 },
  'get-ai-budget':            { max: 60, windowMs: 60_000 },
  'create-topup-session':     { max: 5,  windowMs: 60_000 },
  'referral-status':          { max: 20, windowMs: 60_000 },
  'referral-claim':           { max: 5,  windowMs: 60_000 },
  'support-send':             { max: 8,  windowMs: 60_000 },
  // A whole dorm can share one address, so these are loose; the database counts per email.
  'team-code':                { max: 20, windowMs: 60_000 },
  'team-join':                { max: 40, windowMs: 60_000 },
  'team-counts':              { max: 60, windowMs: 60_000 },
};

export default async function handler(req: any, res: any) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  let body = req.body as Record<string, unknown> | string | undefined;
  if (typeof body === 'string') {
    try { body = JSON.parse(body) as Record<string, unknown>; } catch { body = {}; }
  }
  body = body ?? {};

  const action = typeof body.action === 'string' ? body.action : '';
  if (!action) return res.status(400).json({ error: 'action required' });

  const rateLimit = RATE_LIMITS[action];
  if (!rateLimit) return res.status(400).json({ error: `Unknown action: ${action}` });
  if (isRateLimited(req, `stripe:${action}`, rateLimit)) {
    return res.status(429).json({ error: 'Too many requests' });
  }

  const authHeader = req.headers['authorization'] as string | undefined;
  // The school-team waitlist is open to people without an account (_schoolTeam.ts).
  if (action.startsWith('team-')) return schoolTeam(action, body, authHeader, res);
  if (!authHeader?.startsWith('Bearer ')) return res.status(401).json({ error: 'No token' });
  const token = authHeader.slice(7);

  const supabaseUrl = process.env.VITE_SUPABASE_URL ?? '';
  const serviceKey  = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!supabaseUrl || !serviceKey) return res.status(500).json({ error: 'Server not configured' });

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: { user }, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !user) return res.status(401).json({ error: 'Invalid token' });

  if (isConnectedAppToken(token)) return res.status(403).json({ error: 'not_for_connected_apps' });
  if (action === 'get-subscription') return getSubscription(user, admin, res);
  if (action === 'get-ai-budget') return getAiBudget(user, admin, res);

  // Message the developer and Invite friends live here too: the project is at
  // Vercel's 12-function limit (_support.ts, _referrals.ts).
  if (action === 'support-send') {
    const out = body.report !== undefined ? await sendReport(admin, user, body.report) : await sendSupportMessage(admin, user, body);
    return res.status(out.status).json(out.body);
  }

  const stripeKey = process.env.STRIPE_SECRET_KEY ?? '';
  if (action === 'referral-status' || action === 'referral-claim') {
    const maybeStripe = stripeKey ? new Stripe(stripeKey) : null;
    const out = action === 'referral-status'
      ? await referralStatus(admin, maybeStripe, user.id)
      : await claimReferral(admin, maybeStripe, user, body.code);
    return res.status(out.status).json(out.body);
  }

  if (!stripeKey) return res.status(500).json({ error: 'Stripe not configured' });
  const stripe = new Stripe(stripeKey);

  if (action === 'create-setup-intent')     return createSetupIntent(user, admin, stripe, res);
  if (action === 'create-subscription')     return createSubscription(user, admin, stripe, body, res);
  if (action === 'create-checkout-session') return createCheckoutSession(user, admin, stripe, body, req, res);
  if (action === 'create-billing-portal')   return createBillingPortal(user, admin, stripe, req, res);
  if (action === 'create-topup-session')    return createTopupSession(user, admin, stripe, body, req, res);

  return res.status(400).json({ error: `Unknown action: ${action}` });
}
