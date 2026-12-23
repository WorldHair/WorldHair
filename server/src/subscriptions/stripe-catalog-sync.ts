import type Stripe from 'stripe';
import {
  discountOf,
  PLAN_INTERVALS,
  PLAN_LOOKUP_KEYS,
  planAmountCents,
  PORTAL_CONFIGURATION_APP,
  SUBSCRIPTION_PLANS,
  SubscriptionPricing,
} from './stripe-catalog';
import { SUBSCRIPTION_TIERS, SubscriptionTier } from './tiers';

/**
 * Puts the catalog of stripe-catalog.ts into a Stripe account: a product per
 * tier, a price per billing period at the amounts `pricing` gives, and the
 * Customer Portal settings. Safe to run again: what is already right is left
 * alone. A new amount makes a new price that takes the lookup key over;
 * Stripe prices can't change, so salons already subscribed keep theirs until
 * they change plan. Used by scripts/stripe-setup.ts and the admin's
 * « Gestion des abonnements » (SubscriptionCatalogService) — plain functions,
 * so the script runs them without Nest.
 */
export async function syncStripeCatalog(
  stripe: Stripe,
  pricing: SubscriptionPricing,
  options: { returnUrl?: string | null; log?: (line: string) => void } = {},
): Promise<void> {
  const log = options.log ?? (() => undefined);
  const catalog: { product: Stripe.Product; prices: Stripe.Price[] }[] = [];
  for (const tier of SUBSCRIPTION_TIERS) {
    const product = await ensureProduct(stripe, tier, log);
    const prices: Stripe.Price[] = [];
    for (const plan of SUBSCRIPTION_PLANS) {
      prices.push(
        await ensurePrice(stripe, product, {
          tier,
          plan,
          lookupKey: PLAN_LOOKUP_KEYS[tier][plan],
          unitAmount: planAmountCents(pricing, tier, plan),
          discount: discountOf(pricing, plan),
          log,
        }),
      );
    }
    catalog.push({ product, prices });
  }
  await ensurePortal(stripe, catalog, options.returnUrl ?? null, log);
}

const PRODUCTS: Record<SubscriptionTier, { name: string; description: string }> = {
  solo: {
    name: 'WorldHair Solo',
    description: "Référencement d'un salon tenu par une seule personne : fiche visible, réservations en ligne, agenda et statistiques.",
  },
  team: {
    name: 'WorldHair Équipe',
    description: "Référencement d'un salon jusqu'à cinq personnes : un agenda par coiffeur, fiche visible, réservations en ligne et statistiques.",
  },
};

async function ensureProduct(stripe: Stripe, tier: SubscriptionTier, log: (line: string) => void): Promise<Stripe.Product> {
  const products = await stripe.products.list({ active: true, limit: 100 });
  const existing = products.data.find(
    (product) => product.metadata.app === PORTAL_CONFIGURATION_APP && product.metadata.tier === tier,
  );
  if (existing) {
    log(`Product      ${existing.id} ${existing.name} (already there)`);
    return existing;
  }
  const product = await stripe.products.create({
    ...PRODUCTS[tier],
    metadata: { app: PORTAL_CONFIGURATION_APP, tier },
  });
  log(`Product      ${product.id} ${product.name} (created)`);
  return product;
}

async function ensurePrice(
  stripe: Stripe,
  product: Stripe.Product,
  wanted: {
    tier: SubscriptionTier;
    plan: (typeof SUBSCRIPTION_PLANS)[number];
    lookupKey: string;
    unitAmount: number;
    discount: number;
    log: (line: string) => void;
  },
): Promise<Stripe.Price> {
  const { interval, interval_count } = PLAN_INTERVALS[wanted.plan];
  const discount = String(wanted.discount);
  const label = `${(wanted.unitAmount / 100).toFixed(2)} € / ${interval_count} ${interval}`;
  const { data } = await stripe.prices.list({ lookup_keys: [wanted.lookupKey], active: true });
  const existing = data[0];
  if (
    existing &&
    existing.unit_amount === wanted.unitAmount &&
    existing.recurring?.interval === interval &&
    (existing.recurring?.interval_count ?? 1) === interval_count &&
    existing.metadata?.discount_percent === discount
  ) {
    wanted.log(`Price        ${existing.id} ${label} (already there)`);
    return existing;
  }
  const price = await stripe.prices.create({
    product: product.id,
    currency: 'eur',
    unit_amount: wanted.unitAmount,
    tax_behavior: 'inclusive',
    recurring: { interval, interval_count },
    lookup_key: wanted.lookupKey,
    // A new amount takes the key over from the old price.
    transfer_lookup_key: true,
    // Read back by the admin page (the grid as typed) and by planOfPrice/tierOfPrice once the key has moved on.
    metadata: { app: PORTAL_CONFIGURATION_APP, tier: wanted.tier, plan: wanted.plan, discount_percent: discount },
  });
  // Nobody can start on the old one any more: Checkout only uses the key's price.
  if (existing) {
    await stripe.prices.update(existing.id, { active: false });
  }
  wanted.log(`Price        ${price.id} ${label} (created${existing ? ', replaces ' + existing.id : ''})`);
  return price;
}

async function ensurePortal(
  stripe: Stripe,
  catalog: { product: Stripe.Product; prices: Stripe.Price[] }[],
  returnUrl: string | null,
  log: (line: string) => void,
): Promise<void> {
  const settings: Stripe.BillingPortal.ConfigurationUpdateParams & Stripe.BillingPortal.ConfigurationCreateParams = {
    business_profile: { headline: 'WorldHair — votre abonnement professionnel' },
    ...(returnUrl ? { default_return_url: returnUrl } : {}),
    features: {
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      customer_update: { enabled: true, allowed_updates: ['email', 'name', 'address', 'tax_id'] },
      subscription_cancel: {
        enabled: true,
        mode: 'at_period_end',
        cancellation_reason: { enabled: true, options: ['too_expensive', 'unused', 'switched_service', 'other'] },
      },
      subscription_update: {
        enabled: true,
        default_allowed_updates: ['price'],
        proration_behavior: 'create_prorations',
        products: catalog.map(({ product, prices }) => ({ product: product.id, prices: prices.map((price) => price.id) })),
      },
    },
  };

  const { data } = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  const existing = data.find((configuration) => configuration.metadata?.app === PORTAL_CONFIGURATION_APP);
  if (existing) {
    await stripe.billingPortal.configurations.update(existing.id, settings);
    log(`Portal       ${existing.id} (updated)`);
    return;
  }
  const configuration = await stripe.billingPortal.configurations.create({
    ...settings,
    metadata: { app: PORTAL_CONFIGURATION_APP },
  });
  log(`Portal       ${configuration.id} (created)`);
}
