// Who may use what (2026-12-05): one table for the app and the extension, so
// no screen or estimator checks a subscription by itself. Ask
// `decide(feature, { signedIn, status })` and act on the answer:
//   'ok'      use it
//   'signin'  signed out: offer Connect / sign in, show nothing personal
//   'pro'     signed in on the free plan: offer Pro
//
// Signed in and free is never treated as signed out. `status` is the app's
// SubscriptionStatus (src/lib/subscription.ts); Pro means the same as for AI
// (trialing, trial_extended, active). Prices, billing and existing
// entitlements live elsewhere and aren't changed here.
//
// Plain JavaScript, no dependencies: loaded by the extension and imported by
// the app (src/lib/entitlements.ts).

(() => {
  const g = typeof self !== 'undefined' ? self : globalThis;
  if (g.somaEntitlements) return;

  const PRO_STATUSES = ['trialing', 'trial_extended', 'active'];

  /**
   * Each feature's tier. 'account': any signed-in student. 'pro': Pro.
   * Which advanced features are Pro is decided per feature as they're built;
   * add them here, never as a check in a component.
   */
  const FEATURES = {
    estimates: 'account',           // estimate ranges on the card and across Canvas
    workloadForecast: 'account',    // basic weekly forecast
    adaptiveEstimates: 'pro',       // personal pace, content-aware and adaptive estimation
    continuousReplanning: 'pro',    // replanning when work runs longer than predicted
  };

  function decide(feature, { signedIn, status } = {}) {
    const tier = FEATURES[feature];
    if (!tier) throw new Error(`Unknown feature: ${feature}`);
    if (!signedIn) return 'signin';
    if (tier === 'account') return 'ok';
    return PRO_STATUSES.includes(status) ? 'ok' : 'pro';
  }

  g.somaEntitlements = { decide, FEATURES, PRO_STATUSES };
})();
