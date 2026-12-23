import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Stripe from 'stripe';
import { EnvironmentVariables } from '../config/env.validation';
import { StripeService } from '../stripe/stripe.service';
import { FakeStripe } from '../../test/utils/fakes/fake-stripe';
import { DEFAULT_PRICING, planAmountCents, planOfPrice, SubscriptionPricing, tierOfPrice } from './stripe-catalog';
import { SubscriptionCatalogService } from './subscription-catalog.service';

function testConfig(): ConfigService<EnvironmentVariables, true> {
  const values: Record<string, string> = { WEB_APP_URL: 'https://worldhair.test' };
  return { get: (key: string) => values[key] } as unknown as ConfigService<EnvironmentVariables, true>;
}

const GRID: SubscriptionPricing = { monthly: { solo: 29.99, team: 49.99 }, discounts: { quarterly: 10, semiannual: 20, yearly: 30 } };

describe('stripe-catalog', () => {
  it('prices N months at the monthly price × N, less the grid, in whole cents', () => {
    expect(planAmountCents(GRID, 'solo', 'monthly')).toBe(2999);
    expect(planAmountCents(GRID, 'solo', 'quarterly')).toBe(8097); // 89,97 − 10 %
    expect(planAmountCents(GRID, 'solo', 'semiannual')).toBe(14395); // 179,94 − 20 %
    expect(planAmountCents(GRID, 'solo', 'yearly')).toBe(25192); // 359,88 − 30 %
    expect(planAmountCents(GRID, 'team', 'quarterly')).toBe(13497);
    // The yearly price agreed before the grid: 19,99 € a month.
    expect(planAmountCents({ ...GRID, discounts: { ...GRID.discounts, yearly: 33.35 } }, 'solo', 'yearly')).toBe(23986);
  });

  it("reads a price's period and tier from its metadata first, then its key, then Stripe's interval", () => {
    // A replaced price has lost its lookup key: the metadata still says what it is.
    expect(planOfPrice({ lookup_key: null, metadata: { plan: 'semiannual' } })).toBe('semiannual');
    expect(tierOfPrice({ lookup_key: null, metadata: { tier: 'team' } })).toBe('team');
    expect(planOfPrice({ lookup_key: 'worldhair_team_quarterly' })).toBe('quarterly');
    expect(planOfPrice({ lookup_key: 'worldhair_pro_yearly' })).toBe('yearly');
    expect(planOfPrice({ lookup_key: null, recurring: { interval: 'month', interval_count: 6 } })).toBe('semiannual');
    expect(planOfPrice({ lookup_key: null, recurring: { interval: 'year' } })).toBe('yearly');
    expect(planOfPrice(undefined)).toBe('monthly');
  });
});

describe('SubscriptionCatalogService', () => {
  let stripe: FakeStripe;
  let catalog: SubscriptionCatalogService;

  beforeEach(() => {
    stripe = new FakeStripe();
    const config = testConfig();
    catalog = new SubscriptionCatalogService(new StripeService(stripe as unknown as Stripe, config), config);
  });

  it("shows an account set up before the grid as it stands: the yearly discount from its amount, the new periods' defaults", async () => {
    await expect(catalog.getPricing()).resolves.toMatchObject({
      monthly: { solo: 29.99, team: 49.99 },
      // 239,88 € instead of 12 × 29,99 = 359,88 €.
      discounts: { quarterly: 10, semiannual: 20, yearly: 33.34 },
    });
  });

  it('sells the periods Stripe has, and refuses one it does not have yet', async () => {
    expect((await catalog.listPrices()).map((price) => `${price.tier}_${price.plan}`)).toEqual([
      'solo_monthly',
      'solo_yearly',
      'team_monthly',
      'team_yearly',
    ]);
    await expect(catalog.priceId('solo', 'yearly')).resolves.toBe('price_solo_yearly');
    await expect(catalog.priceId('solo', 'quarterly')).rejects.toThrow(ServiceUnavailableException);
  });

  it('makes new prices for what the admin changed, hands them the lookup keys and retires the old ones', async () => {
    const view = await catalog.updatePricing(GRID);

    expect(view).toMatchObject(GRID);
    expect(view.prices).toEqual(
      expect.arrayContaining([
        { tier: 'solo', plan: 'monthly', amount: 29.99, currency: 'eur' },
        { tier: 'solo', plan: 'quarterly', amount: 80.97, currency: 'eur' },
        { tier: 'solo', plan: 'semiannual', amount: 143.95, currency: 'eur' },
        { tier: 'solo', plan: 'yearly', amount: 251.92, currency: 'eur' },
        { tier: 'team', plan: 'quarterly', amount: 134.97, currency: 'eur' },
      ]),
    );
    expect(view.prices).toHaveLength(8);
    // Both products made, every price on its key, the 3-month one billed every 3 months.
    expect(stripe.products_.map((product) => product.metadata.tier)).toEqual(['solo', 'team']);
    const quarterly = stripe.prices_.find((price) => price.lookup_key === 'worldhair_solo_quarterly');
    expect(quarterly).toMatchObject({ recurring: { interval: 'month', interval_count: 3 }, metadata: { plan: 'quarterly', tier: 'solo' } });
    // The old yearly price: no key any more, and nobody can start on it.
    expect(stripe.prices_.find((price) => price.id === 'price_solo_yearly')).toMatchObject({ lookup_key: null, active: false });
    // The portal lets a salon switch between all four periods of both formulas.
    const products = stripe.portalConfigurationWrites.at(-1)?.features?.subscription_update?.products;
    expect(Array.isArray(products) ? products.map((product) => product.prices.length) : products).toEqual([4, 4]);
  });

  it('changes nothing in Stripe when saved again with the same values', async () => {
    await catalog.updatePricing(GRID);
    const count = stripe.prices_.length;

    await catalog.updatePricing(GRID);

    expect(stripe.prices_).toHaveLength(count);
  });

  it('only replaces the prices a change touches: a new Solo price leaves Équipe alone', async () => {
    await catalog.updatePricing(GRID);
    const teamIds = stripe.prices_.filter((price) => price.metadata?.tier === 'team' && price.active).map((price) => price.id);

    const view = await catalog.updatePricing({ ...GRID, monthly: { ...GRID.monthly, solo: 15 } });

    expect(view.monthly.solo).toBe(15);
    expect(view.prices.find((price) => price.tier === 'solo' && price.plan === 'quarterly')?.amount).toBe(40.5);
    expect(stripe.prices_.filter((price) => price.metadata?.tier === 'team' && price.active).map((price) => price.id)).toEqual(teamIds);
  });

  it('sets up an account where Stripe had nothing yet', async () => {
    stripe.prices_ = [];
    await expect(catalog.listPrices()).rejects.toThrow(ServiceUnavailableException);
    await expect(catalog.getPricing()).resolves.toMatchObject({ ...DEFAULT_PRICING, prices: [] });

    await catalog.updatePricing(DEFAULT_PRICING);

    await expect(catalog.listPrices()).resolves.toHaveLength(8);
  });
});
