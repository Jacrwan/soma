import { access } from './entitlements';
import { subscriptionStatusNow } from './subscription';

/**
 * Whether the app's estimates get Stage 4A's content-aware adjustment: Pro
 * only, decided by the shared entitlement table, never inside the estimator.
 * Unknown plan ('loading', 'unavailable') is the free estimate.
 */
export const contentAwareNow = (): boolean =>
  access('adaptiveEstimates', { signedIn: true, status: subscriptionStatusNow() }) === 'ok';
