import { access } from './entitlements';
import { subscriptionStatusNow } from './subscription';
import type { EstimateOptions } from './estimator';

/**
 * Which Pro estimate steps the app's estimates get, decided by the shared
 * entitlement table, never inside the estimator: Stage 4A content-aware
 * (`contentEstimates`) and Stage 4B adaptive correction (`adaptiveEstimates`).
 * Two flags so each stage can be reasoned about (and changed) on its own;
 * both are Pro today. Unknown plan ('loading', 'unavailable') is Free.
 */
export function estimateModeNow(): Pick<EstimateOptions, 'contentAware' | 'adaptive'> {
  const who = { signedIn: true, status: subscriptionStatusNow() };
  return { contentAware: access('contentEstimates', who) === 'ok', adaptive: access('adaptiveEstimates', who) === 'ok' };
}

/**
 * Continuous replanning (Stage 4C): whether a Focus session ending plans
 * again right away. Pro; Free keeps every scheduler run it had. Correct
 * remaining effort, the "how much is left" question and completion are for
 * everyone. Unknown plan is Free.
 */
export function replanningNow(): boolean {
  return access('continuousReplanning', { signedIn: true, status: subscriptionStatusNow() }) === 'ok';
}
