import type { MySubscription, PlanId, PlanPrice, SubscriptionTier } from "@/services/proApi";

export interface SubscriptionSummary {
  title: string;
  detail: string;
  tone: "ok" | "warning" | "danger";
}

function longDate(iso: string | null): string {
  return iso
    ? new Date(iso).toLocaleDateString("fr-FR", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Europe/Paris",
      })
    : "—";
}

/** The status block of the website's "Mon abonnement" page. */
export function describeMySubscription(subscription: MySubscription): SubscriptionSummary {
  const summary = summarize(subscription);
  const running = ["trialing", "active", "ending", "past_due"].includes(subscription.state);
  if (running && !subscription.listed && !subscription.offered) {
    summary.detail +=
      " Votre salon n'est pas encore visible : terminez sa fiche dans l'application (photo, horaires) pour apparaître dans la recherche.";
  }
  return summary;
}

function summarize(subscription: MySubscription): SubscriptionSummary {
  if (subscription.awaitingValidation && subscription.state === "none") {
    return {
      title: "Dossier en cours de validation",
      detail: "Vous pourrez choisir votre abonnement dès que l'équipe WorldHair aura validé votre dossier.",
      tone: "warning",
    };
  }
  switch (subscription.state) {
    case "none":
      return {
        title: "Votre salon n'est pas encore en ligne",
        detail: "Choisissez votre formule pour apparaître dans la recherche et recevoir des réservations.",
        tone: "warning",
      };
    case "trialing":
      return {
        title: "Essai gratuit en cours",
        detail: `Premier prélèvement le ${longDate(subscription.trialEndsAt)}.`,
        tone: "ok",
      };
    case "active":
      return subscription.offered
        ? {
            title: "Abonnement offert",
            detail: `Votre salon est en ligne jusqu'au ${longDate(subscription.endsAt)}. En vous abonnant dès maintenant, cette période offerte est conservée : le premier prélèvement n'aura lieu qu'à sa fin.`,
            tone: "ok",
          }
        : {
            title: "Abonnement actif",
            detail: `Renouvellement automatique le ${longDate(subscription.currentPeriodEnd)}.`,
            tone: "ok",
          };
    case "ending":
      return {
        title: "Abonnement résilié",
        detail: `Il prend fin le ${longDate(subscription.endsAt)}. Vous pouvez encore changer d'avis.`,
        tone: "warning",
      };
    case "past_due":
      return {
        title: "Paiement refusé",
        detail: "Le dernier prélèvement a échoué et sera retenté. Mettez à jour votre carte pour garder votre salon en ligne.",
        tone: "danger",
      };
    case "incomplete":
      return {
        title: "Paiement en attente",
        detail: "Votre premier paiement n'a pas été confirmé. Relancez l'abonnement pour réessayer.",
        tone: "warning",
      };
    case "expired":
      return {
        title: "Abonnement terminé",
        detail: "Votre salon n'est plus visible par les clients. Réabonnez-vous pour le remettre en ligne.",
        tone: "danger",
      };
  }
}

/** The two formulas, as the website names them. */
export const TIER_INFO: Record<SubscriptionTier, { name: string; tagline: string }> = {
  solo: { name: "Solo", tagline: "Vous seul·e dans votre salon" },
  team: { name: "Équipe", tagline: "Jusqu'à 5 personnes, vous compris : un agenda par coiffeur" },
};

/** The order the formulas are offered in. */
export const TIERS: readonly SubscriptionTier[] = ["solo", "team"];

/** The billing periods, prepaid, in the order they are offered (server/src/subscriptions/stripe-catalog.ts). */
export const PLAN_IDS: readonly PlanId[] = ["monthly", "quarterly", "semiannual", "yearly"];

export const PLAN_MONTHS: Record<PlanId, number> = { monthly: 1, quarterly: 3, semiannual: 6, yearly: 12 };

/** The period toggle. */
export const PLAN_NAMES: Record<PlanId, string> = { monthly: "Mensuel", quarterly: "3 mois", semiannual: "6 mois", yearly: "Annuel" };

/** « Équipe · trimestrielle »: the period as an adjective of the formula. */
const PLAN_ADJECTIVES: Record<PlanId, string> = {
  monthly: "mensuelle",
  quarterly: "trimestrielle",
  semiannual: "semestrielle",
  yearly: "annuelle",
};

/** How often a period is charged: « 80,97 € tous les 3 mois ». */
const PLAN_BILLING: Record<PlanId, string> = {
  monthly: "par mois",
  quarterly: "tous les 3 mois",
  semiannual: "tous les 6 mois",
  yearly: "par an",
};

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** « Équipe · annuelle » — a formula and its billing period on one line (admin list); an offered one has no billing period. */
export function formulaLabel(tier: SubscriptionTier, plan: PlanId, offered = false): string {
  const period = offered ? "offerte" : PLAN_ADJECTIVES[plan];
  return `${TIER_INFO[tier].name} · ${period}`;
}

/** "Formule Équipe · Annuelle · jusqu'à 5 personnes"; `null` before a first subscription. */
export function describeFormula(subscription: MySubscription): string | null {
  if (subscription.state === "none") return null;
  const parts = [`Formule ${TIER_INFO[subscription.tier].name}`];
  // An offered subscription isn't billed, so it has no billing period to speak of.
  if (!subscription.offered) parts.push(capitalized(PLAN_ADJECTIVES[subscription.plan]));
  parts.push(subscription.teamLimit > 1 ? `jusqu'à ${subscription.teamLimit} personnes` : "vous seul·e");
  return parts.join(" · ");
}

export function formatEuros(amount: number, currency: string): string {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: currency.toUpperCase(),
    maximumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount);
}

export function priceFor(
  prices: readonly PlanPrice[] | null,
  tier: SubscriptionTier,
  plan: PlanId,
): PlanPrice | undefined {
  return prices?.find((price) => price.tier === tier && price.plan === plan);
}

export interface PriceDisplay {
  /** What one month costs on this plan: "19,99 €". */
  perMonth: string;
  /** "facturé 239,88 € par an"; `null` on a monthly plan, which is billed every month. */
  billing: string | null;
}

/** A longer period is shown per month, with what is actually billed at once. */
export function describePrice(price: PlanPrice): PriceDisplay {
  if (price.plan === "monthly") return { perMonth: formatEuros(price.amount, price.currency), billing: null };
  // Whole cents: the period's price needn't divide evenly by its months.
  const perMonth = Math.round((price.amount * 100) / PLAN_MONTHS[price.plan]) / 100;
  return {
    perMonth: formatEuros(perMonth, price.currency),
    billing: `facturé ${formatEuros(price.amount, price.currency)} ${PLAN_BILLING[price.plan]}`,
  };
}

/** What the first charge will be, after the free days; empty when there are none. */
export function trialSentence(trialDays: number, price: PlanPrice): string {
  if (trialDays <= 0) return "";
  const days = trialDays === 1 ? "1 jour" : `${trialDays} jours`;
  return `${days} d'essai gratuit, puis ${formatEuros(price.amount, price.currency)} ${PLAN_BILLING[price.plan]}.`;
}

/**
 * What a whole period costs, in euros, as the server prices it in Stripe
 * (server/src/subscriptions/stripe-catalog.ts's planAmountCents): the
 * monthly price × the months, less the discount, in whole cents.
 */
export function periodAmount(monthly: number, months: number, discountPercent: number): number {
  const monthlyCents = Math.round(monthly * 100);
  const discountBasisPoints = Math.round(discountPercent * 100);
  return Math.round((monthlyCents * months * (10_000 - discountBasisPoints)) / 10_000) / 100;
}

/** "−10 %": what a period saves against paying its months one by one, in whole percent. */
export function periodSaving(monthly: number, months: number, amount: number): string | null {
  // Whole cents: 29,99 × 3 in floating point isn't 89,97.
  const fullCents = Math.round(monthly * 100) * months;
  const percent = Math.round(((fullCents - Math.round(amount * 100)) / fullCents) * 100);
  return percent >= 1 ? `−${percent} %` : null;
}

/** The saving of one tier on one period, from the prices the API lists — each tier has its own. */
export function planSaving(prices: readonly PlanPrice[] | null, tier: SubscriptionTier, plan: PlanId): string | null {
  if (plan === "monthly") return null;
  const monthly = priceFor(prices, tier, "monthly");
  const period = priceFor(prices, tier, plan);
  return monthly && period ? periodSaving(monthly.amount, PLAN_MONTHS[plan], period.amount) : null;
}

/** The periods every formula can be bought for: one Stripe doesn't sell yet is left out. */
export function availablePlans(prices: readonly PlanPrice[] | null): PlanId[] {
  return PLAN_IDS.filter((plan) => TIERS.every((tier) => priceFor(prices, tier, plan)));
}

/**
 * Where the website's sign-in lands: a coiffeur may come back to the pro
 * page they were sent to (by email). `next` is resolved like the browser
 * would — dot segments included — so it can only ever stay under /pro/ on
 * this site.
 */
export function landingAfterSignIn(role: "admin" | "coiffeur", next: string | null): string {
  if (role === "admin") return "/admin";
  if (!next) return "/pro/abonnement";
  const base = "https://worldhair.invalid";
  let url: URL;
  try {
    url = new URL(next, base);
  } catch {
    return "/pro/abonnement";
  }
  return url.origin === base && url.pathname.startsWith("/pro/") ? url.pathname + url.search : "/pro/abonnement";
}
