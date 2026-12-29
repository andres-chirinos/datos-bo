import {
  describeAccessTierEs,
  describeEntityTypeEs,
  describeTrustTierEs,
  type HumanBadge,
} from "./humanLabels";

export type { HumanBadge };
export { describeEntityTypeEs };

export function describeAccessTier(
  tier: string | null | undefined,
  rights: string
): HumanBadge {
  return describeAccessTierEs(tier, rights);
}

export function describeTrustTier(
  trustTier: string,
  cryptoVerified: boolean
): HumanBadge {
  return describeTrustTierEs(trustTier, cryptoVerified);
}
