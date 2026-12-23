import type { SubscriptionPlan } from './subscription-state';
import { tierOfLookupKey, type SubscriptionTier } from './tiers';

/**
 * What WorldHair sells in Stripe, and how its prices are worked out. Made by
 * stripe-catalog-sync.ts — from scripts/stripe-setup.ts, or from the admin's
 * « Gestion des abonnements » (SubscriptionCatalogService) — and found by the
 * server through lookup keys and metadata, so switching Stripe accounts
 * (test → live) needs no id in the env. Plain constants and functions: the
 * setup script imports them without loading Nest.
 *
 * A product per tier (« WorldHair Solo », « WorldHair Équipe »), each with a
 * price per billing period: 1, 3, 6 or 12 months, prepaid. The admin sets a
 * monthly price per tier and one discount grid for both (client request
 * 2026-12-23): N months cost the monthly price × N, less the grid's percent.
 */

/** In the order the website offers them. */
export const SUBSCRIPTION_PLANS: readonly SubscriptionPlan[] = ['monthly', 'quarterly', 'semiannual', 'yearly'];

/** The periods the grid discounts; a month is always the full price. */
export type DiscountedPlan = Exclude<SubscriptionPlan, 'monthly'>;
export const DISCOUNTED_PLANS: readonly DiscountedPlan[] = ['quarterly', 'semiannual', 'yearly'];

export const PLAN_MONTHS: Record<SubscriptionPlan, number> = { monthly: 1, quarterly: 3, semiannual: 6, yearly: 12 };

/** Stripe's billing period for each: a year stays a year, so invoices and the portal say « par an ». */
export const PLAN_INTERVALS: Record<SubscriptionPlan, { interval: 'month' | 'year'; interval_count: number }> = {
  monthly: { interval: 'month', interval_count: 1 },
  quarterly: { interval: 'month', interval_count: 3 },
  semiannual: { interval: 'month', interval_count: 6 },
  yearly: { interval: 'year', interval_count: 1 },
};

export const PLAN_LOOKUP_KEYS: Record<SubscriptionTier, Record<SubscriptionPlan, string>> = {
  solo: {
    monthly: 'worldhair_solo_monthly',
    quarterly: 'worldhair_solo_quarterly',
    semiannual: 'worldhair_solo_semiannual',
    yearly: 'worldhair_solo_yearly',
  },
  team: {
    monthly: 'worldhair_team_monthly',
    quarterly: 'worldhair_team_quarterly',
    semiannual: 'worldhair_team_semiannual',
    yearly: 'worldhair_team_yearly',
  },
};

/** `metadata.app` on the products, prices and Customer Portal settings WorldHair makes. */
export const PORTAL_CONFIGURATION_APP = 'worldhair';

/** What the admin sets: a monthly price per tier, in euros TTC, and the discount grid, in percent. */
export interface SubscriptionPricing {
  monthly: Record<SubscriptionTier, number>;
  discounts: Record<DiscountedPlan, number>;
}

/**
 * Before the admin sets anything: the client's monthly prices (TODO.md
 * Phase 3) and his grid (-10 % for 3 months, -20 % for 6, -30 % for 12).
 */
export const DEFAULT_PRICING: SubscriptionPricing = {
  monthly: { solo: 29.99, team: 49.99 },
  discounts: { quarterly: 10, semiannual: 20, yearly: 30 },
};

/** The discount of a period, in percent; 0 for a month. */
export function discountOf(pricing: SubscriptionPricing, plan: SubscriptionPlan): number {
  return plan === 'monthly' ? 0 : pricing.discounts[plan];
}

/** What a whole period costs, in cents: 29,99 € × 3 less 10 % = 80,97 €. Integer maths, so no float drift. */
export function planAmountCents(pricing: SubscriptionPricing, tier: SubscriptionTier, plan: SubscriptionPlan): number {
  const monthlyCents = Math.round(pricing.monthly[tier] * 100);
  const discountBasisPoints = Math.round(discountOf(pricing, plan) * 100);
  return Math.round((monthlyCents * PLAN_MONTHS[plan] * (10_000 - discountBasisPoints)) / 10_000);
}

/** The bits of a Stripe price these helpers read. */
export interface PriceLike {
  lookup_key?: string | null;
  metadata?: Record<string, string> | null;
  recurring?: { interval?: string; interval_count?: number } | null;
}

function isPlan(value: string | undefined): value is SubscriptionPlan {
  return SUBSCRIPTION_PLANS.includes(value as SubscriptionPlan);
}

/**
 * The period a price bills. Its metadata first: a price replaced by a new
 * amount hands its lookup key over, and the salons still on it must keep
 * reading right. Then the key, then Stripe's own interval.
 */
export function planOfPrice(price: PriceLike | undefined): SubscriptionPlan {
  const fromMetadata = price?.metadata?.plan;
  if (isPlan(fromMetadata)) return fromMetadata;
  const fromKey = SUBSCRIPTION_PLANS.find((plan) => price?.lookup_key?.endsWith(`_${plan}`));
  if (fromKey) return fromKey;
  if (price?.recurring?.interval === 'year') return 'yearly';
  const months = price?.recurring?.interval_count ?? 1;
  return months >= 6 ? 'semiannual' : months >= 3 ? 'quarterly' : 'monthly';
}

/** The tier a price belongs to: its metadata first (same reason as planOfPrice), then its lookup key. */
export function tierOfPrice(price: PriceLike | undefined): SubscriptionTier {
  const fromMetadata = price?.metadata?.tier;
  if (fromMetadata === 'solo' || fromMetadata === 'team') return fromMetadata;
  return tierOfLookupKey(price?.lookup_key);
}
