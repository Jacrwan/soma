import '../../extension/entitlements.js';
import type { SubscriptionStatus } from './subscription';

/**
 * Who may use what: the shared table in extension/entitlements.js, so the app
 * and the extension decide the same way. Components and estimators ask here;
 * none checks a subscription status itself.
 */
export type Feature = 'estimates' | 'workloadForecast' | 'contentEstimates' | 'adaptiveEstimates' | 'continuousReplanning';
export type Access = 'ok' | 'signin' | 'pro';

type Shared = {
  decide: (feature: Feature, who: { signedIn: boolean; status?: SubscriptionStatus }) => Access;
  FEATURES: Record<Feature, 'account' | 'pro'>;
};
const shared = (globalThis as unknown as { somaEntitlements: Shared }).somaEntitlements;

export const access = (feature: Feature, who: { signedIn: boolean; status?: SubscriptionStatus }): Access => shared.decide(feature, who);
export const featureTier = (feature: Feature) => shared.FEATURES[feature];
