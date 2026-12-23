import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Stripe from 'stripe';
import { subscriptionPageUrl } from '../common/utils/web-links';
import { EnvironmentVariables } from '../config/env.validation';
import { StripeService } from '../stripe/stripe.service';
import {
  DEFAULT_PRICING,
  DISCOUNTED_PLANS,
  DiscountedPlan,
  PLAN_LOOKUP_KEYS,
  PLAN_MONTHS,
  SUBSCRIPTION_PLANS,
  SubscriptionPricing,
} from './stripe-catalog';
import { syncStripeCatalog } from './stripe-catalog-sync';
import type { SubscriptionPlan } from './subscription-state';
import { SUBSCRIPTION_TIERS, SubscriptionTier } from './tiers';

export interface PlanPrice {
  tier: SubscriptionTier;
  plan: SubscriptionPlan;
  /** Euros, TTC: what the whole period costs (3 months, a year…). */
  amount: number;
  currency: string;
}

/** The admin's « Gestion des abonnements »: what he set, and the prices Stripe sells now. */
export interface AdminPricingView extends SubscriptionPricing {
  prices: PlanPrice[];
}

interface PriceBook {
  fetchedAt: number;
  prices: PlanPrice[];
  ids: Record<SubscriptionTier, Partial<Record<SubscriptionPlan, string>>>;
  /** The grid as the admin typed it, from the Solo prices' metadata. */
  discounts: Partial<Record<DiscountedPlan, number>>;
}

const PRICE_CACHE_MS = 10 * 60_000;

/** Two decimals, as the admin types them. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * The prices coiffeurs subscribe at (stripe-catalog.ts), read from Stripe —
 * the one place they live — and changed by the main admin from
 * `/admin/parametres` without a deploy (client request 2026-12-23).
 */
@Injectable()
export class SubscriptionCatalogService {
  private readonly logger = new Logger(SubscriptionCatalogService.name);
  private cache: PriceBook | null = null;

  constructor(
    private readonly stripe: StripeService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  /** What the website shows. A period Stripe doesn't sell yet (setup run before it existed) is left out. */
  async listPrices(): Promise<PlanPrice[]> {
    const book = await this.book();
    // Without the monthly prices, nothing was ever set up.
    if (SUBSCRIPTION_TIERS.some((tier) => !book.ids[tier].monthly)) {
      throw new ServiceUnavailableException('Stripe prices are missing: run `bun run stripe:setup`');
    }
    return book.prices;
  }

  /** The Stripe price Checkout sells for this tier and period. */
  async priceId(tier: SubscriptionTier, plan: SubscriptionPlan): Promise<string> {
    const id = (await this.book()).ids[tier][plan];
    if (!id) {
      throw new ServiceUnavailableException('This billing period is not on sale yet: save the prices in the admin');
    }
    return id;
  }

  async getPricing(): Promise<AdminPricingView> {
    const book = await this.book();
    const amount = (tier: SubscriptionTier, plan: SubscriptionPlan) =>
      book.prices.find((price) => price.tier === tier && price.plan === plan)?.amount;

    const monthly = {} as SubscriptionPricing['monthly'];
    for (const tier of SUBSCRIPTION_TIERS) {
      monthly[tier] = amount(tier, 'monthly') ?? DEFAULT_PRICING.monthly[tier];
    }
    const discounts = {} as SubscriptionPricing['discounts'];
    for (const plan of DISCOUNTED_PLANS) {
      // A price made before the grid has no metadata: its discount is what its amount says.
      const solo = amount('solo', plan);
      const fromAmount = solo === undefined ? undefined : round2((1 - solo / (monthly.solo * PLAN_MONTHS[plan])) * 100);
      discounts[plan] = book.discounts[plan] ?? fromAmount ?? DEFAULT_PRICING.discounts[plan];
    }
    return { monthly, discounts, prices: book.prices };
  }

  /** New prices in Stripe for whatever changed; salons already subscribed keep theirs. */
  async updatePricing(pricing: SubscriptionPricing): Promise<AdminPricingView> {
    try {
      await syncStripeCatalog(this.stripe.client, pricing, {
        returnUrl: subscriptionPageUrl(this.config.get('WEB_APP_URL', { infer: true })),
        log: (line) => this.logger.log(line),
      });
    } catch (err) {
      if (err instanceof ServiceUnavailableException) throw err;
      this.logger.error('Stripe refused the new prices', err as Error);
      throw new ServiceUnavailableException(`Stripe refused the new prices: ${(err as Error).message}`);
    } finally {
      // Whatever went through is read again: a half-done update shows as it stands.
      this.cache = null;
    }
    return this.getPricing();
  }

  private async book(): Promise<PriceBook> {
    if (this.cache && Date.now() - this.cache.fetchedAt < PRICE_CACHE_MS) {
      return this.cache;
    }
    const { data } = await this.stripe.client.prices.list({
      lookup_keys: SUBSCRIPTION_TIERS.flatMap((tier) => Object.values(PLAN_LOOKUP_KEYS[tier])),
      active: true,
      limit: 100,
    });
    const book: PriceBook = { fetchedAt: Date.now(), prices: [], ids: { solo: {}, team: {} }, discounts: {} };
    for (const tier of SUBSCRIPTION_TIERS) {
      for (const plan of SUBSCRIPTION_PLANS) {
        const price: Stripe.Price | undefined = data.find((candidate) => candidate.lookup_key === PLAN_LOOKUP_KEYS[tier][plan]);
        if (!price) continue;
        book.prices.push({ tier, plan, amount: (price.unit_amount ?? 0) / 100, currency: price.currency });
        book.ids[tier][plan] = price.id;
        const discount = Number(price.metadata?.discount_percent);
        if (tier === 'solo' && plan !== 'monthly' && price.metadata?.discount_percent && Number.isFinite(discount)) {
          book.discounts[plan] = discount;
        }
      }
    }
    this.cache = book;
    return book;
  }
}
