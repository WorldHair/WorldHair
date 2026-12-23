import Stripe from "stripe";
import { subscriptionPageUrl } from "../src/common/utils/web-links";
import {
  DEFAULT_PRICING,
  type DiscountedPlan,
  type SubscriptionPricing,
} from "../src/subscriptions/stripe-catalog";
import { syncStripeCatalog } from "../src/subscriptions/stripe-catalog-sync";
import type { SubscriptionTier } from "../src/subscriptions/tiers";

/**
 * Prepares the Stripe account the server's STRIPE_SECRET_KEY points at
 * (TODO.md Phase 4). Safe to run again: it finds what it made before.
 *
 *   bun run stripe:setup
 *   bun run stripe:setup -- --solo 29.99 --team 49.99 --quarterly 10 --semiannual 20 --yearly 30
 *   bun run stripe:setup -- --webhook-url https://worldhair-server.onrender.com/webhooks/stripe
 *
 * Creates (src/subscriptions/stripe-catalog-sync.ts): the "WorldHair Solo"
 * and "WorldHair Équipe" products (TODO.md Phase 3: one person, or up to
 * five), each with a price for 1, 3, 6 and 12 months: the monthly price
 * (--solo, --team, in euros) times the months, less the grid's percent
 * (--quarterly, --semiannual, --yearly). Running it again with other
 * values replaces the prices, like the admin's « Gestion des abonnements »
 * does — which is where the client changes them from then on. Also the
 * Customer Portal settings (tier or period switch, card, invoices,
 * cancellation at period end); with --webhook-url, the two webhook
 * endpoints — WorldHair's own account, and the salons' connected accounts
 * at <url>/connect — whose signing secrets it prints once, for
 * STRIPE_WEBHOOK_SECRET and STRIPE_CONNECT_WEBHOOK_SECRET.
 */

/** WorldHair's own account: coiffeur subscriptions (Phase 4), client payments and refunds (Phase 5). */
const WEBHOOK_EVENTS: Stripe.WebhookEndpointCreateParams.EnabledEvent[] = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "customer.subscription.trial_will_end",
  "invoice.paid",
  "invoice.payment_failed",
  "payment_intent.succeeded",
  "charge.refunded",
];

/** The salons' connected accounts (Phase 5): whether their payouts are set up. */
const CONNECT_EVENTS: Stripe.WebhookEndpointCreateParams.EnabledEvent[] = ["account.updated"];

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

/** A number from the command line, or the default; `check` says whether it makes sense. */
function numberArgument(name: string, fallback: number, check: (value: number) => boolean, example: string): number {
  const raw = argument(name);
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isFinite(value) || !check(value)) {
    throw new Error(`--${name} must be ${example}, e.g. --${name} ${fallback}`);
  }
  return value;
}

/** The admin's « Gestion des abonnements » sets the same values later; these only seed a new account. */
function pricingFromArguments(): SubscriptionPricing {
  const price = (tier: SubscriptionTier) =>
    numberArgument(tier, DEFAULT_PRICING.monthly[tier], (value) => value > 0, "a monthly price in euros");
  const discount = (plan: DiscountedPlan) =>
    numberArgument(plan, DEFAULT_PRICING.discounts[plan], (value) => value >= 0 && value < 100, "a discount in percent");
  return {
    monthly: { solo: price("solo"), team: price("team") },
    discounts: { quarterly: discount("quarterly"), semiannual: discount("semiannual"), yearly: discount("yearly") },
  };
}

async function ensureWebhook(
  stripe: Stripe,
  url: string,
  events: Stripe.WebhookEndpointCreateParams.EnabledEvent[],
  connect: boolean,
): Promise<void> {
  const variable = connect ? "STRIPE_CONNECT_WEBHOOK_SECRET" : "STRIPE_WEBHOOK_SECRET";
  const { data } = await stripe.webhookEndpoints.list({ limit: 100 });
  const existing = data.find((endpoint) => endpoint.url === url);
  if (existing) {
    await stripe.webhookEndpoints.update(existing.id, { enabled_events: events, disabled: false });
    console.log(`Webhook      ${existing.id} (already there, events updated)`);
    console.log("             Its signing secret is on that endpoint's page in Stripe's dashboard.");
    if (existing.api_version !== Stripe.API_VERSION) {
      // An endpoint's API version is fixed at creation; the server reads events in this one.
      console.log(`             Its API version is ${existing.api_version ?? "the account's default"}, not ${Stripe.API_VERSION}:`);
      console.log("             delete it in the dashboard and run this again to recreate it.");
    }
    return;
  }
  const endpoint = await stripe.webhookEndpoints.create({
    url,
    enabled_events: events,
    connect,
    description: connect ? "WorldHair server — salons' payouts" : "WorldHair server — subscriptions and payments",
    // Events shaped like the SDK the server reads them with, whatever the account's default.
    api_version: Stripe.API_VERSION,
  });
  console.log(`Webhook      ${endpoint.id} (created${connect ? ", Connect" : ""})`);
  console.log(`\n${variable}=${endpoint.secret}`);
  console.log("Put it in the server's .env (and on Render). Stripe shows it only once here.\n");
}

async function main(): Promise<void> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new Error("STRIPE_SECRET_KEY is empty in .env — see .env.example.");
  }
  const stripe = new Stripe(key);
  console.log(`Stripe account in ${key.startsWith("sk_live_") ? "LIVE" : "test"} mode\n`);

  await syncStripeCatalog(stripe, pricingFromArguments(), {
    returnUrl: subscriptionPageUrl(process.env.WEB_APP_URL),
    log: (line) => console.log(line),
  });

  const webhookUrl = argument("webhook-url");
  if (webhookUrl) {
    await ensureWebhook(stripe, webhookUrl, WEBHOOK_EVENTS, false);
    // Connect must be switched on in the dashboard first (Connect → Get started).
    await ensureWebhook(stripe, `${webhookUrl.replace(/\/+$/, "")}/connect`, CONNECT_EVENTS, true);
  } else {
    console.log("\nNo --webhook-url: add the endpoints yourself, or run again with it.");
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
