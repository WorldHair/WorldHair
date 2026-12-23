"use client";

import { formatEuros, PLAN_IDS, PLAN_MONTHS, periodAmount, TIER_INFO, TIERS } from "@/lib/subscription";
import {
  type AdminPricingView,
  type SubscriptionPricing,
  getSubscriptionPricing,
  updateSubscriptionPricing,
} from "@/services/adminApi";
import type { PlanId, SubscriptionTier } from "@/services/proApi";
import { isAxiosError } from "axios";
import { useEffect, useState } from "react";

type DiscountedPlan = Exclude<PlanId, "monthly">;

const DISCOUNTED: readonly DiscountedPlan[] = ["quarterly", "semiannual", "yearly"];

const LENGTHS: Record<PlanId, string> = { monthly: "1 mois", quarterly: "3 mois", semiannual: "6 mois", yearly: "12 mois" };

/** The form as typed: French decimals ("29,99"), checked on save. */
interface Draft {
  monthly: Record<SubscriptionTier, string>;
  discounts: Record<DiscountedPlan, string>;
}

function frenchNumber(value: number): string {
  return String(value).replace(".", ",");
}

function toDraft(pricing: SubscriptionPricing): Draft {
  return {
    monthly: { solo: frenchNumber(pricing.monthly.solo), team: frenchNumber(pricing.monthly.team) },
    discounts: {
      quarterly: frenchNumber(pricing.discounts.quarterly),
      semiannual: frenchNumber(pricing.discounts.semiannual),
      yearly: frenchNumber(pricing.discounts.yearly),
    },
  };
}

/** `null` for an empty or non-numeric field: an emptied field must never read as 0 €. */
function parse(text: string): number | null {
  if (text.trim() === "") return null;
  const value = Number(text.replace(",", "."));
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
}

/** The draft as numbers, or what is wrong with it. */
function validate(draft: Draft): { pricing: SubscriptionPricing } | { error: string } {
  const monthly = {} as SubscriptionPricing["monthly"];
  for (const tier of TIERS) {
    const value = parse(draft.monthly[tier]);
    if (value === null || value < 1 || value > 9999) {
      return { error: `Prix ${TIER_INFO[tier].name} : entre 1 et 9 999 € par mois.` };
    }
    monthly[tier] = value;
  }
  const discounts = {} as SubscriptionPricing["discounts"];
  for (const plan of DISCOUNTED) {
    const value = parse(draft.discounts[plan]);
    if (value === null || value < 0 || value > 90) {
      return { error: `Réduction ${LENGTHS[plan]} : entre 0 et 90 %.` };
    }
    discounts[plan] = value;
  }
  return { pricing: { monthly, discounts } };
}

function loadError(error: unknown): string {
  if (isAxiosError(error) && error.response?.status === 503) {
    return "Stripe n'est pas encore connecté au serveur : les prix seront modifiables une fois Stripe configuré.";
  }
  return "Impossible de charger les prix.";
}

/**
 * « Gestion des abonnements » (client request 2026-12-23): the main admin
 * sets the monthly price of each formula and one discount grid for 3, 6 and
 * 12 months paid at once. Saving puts new prices on sale in Stripe at once;
 * salons already subscribed keep the price they signed up at.
 */
export function SubscriptionPricingCard() {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSubscriptionPricing()
      .then((view) => setDraft(toDraft(view)))
      .catch((err: unknown) => setError(loadError(err)));
  }, []);

  const checked = draft ? validate(draft) : null;
  const preview = checked && "pricing" in checked ? checked.pricing : null;

  const save = async () => {
    if (!checked) return;
    if ("error" in checked) {
      setError(checked.error);
      return;
    }
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const saved: AdminPricingView = await updateSubscriptionPricing(checked.pricing);
      setDraft(toDraft(saved));
      setMessage("Enregistré : les nouveaux prix sont en vente. Les salons déjà abonnés gardent leur prix.");
    } catch (err) {
      const detail = isAxiosError<{ message?: string }>(err) ? err.response?.data?.message : null;
      setError(detail ? `Enregistrement impossible : ${detail}` : "Enregistrement impossible. Réessayez.");
    } finally {
      setSaving(false);
    }
  };

  const field = (
    label: string,
    value: string,
    unit: string,
    onChange: (value: string) => void,
  ) => (
    <label key={label} className="flex flex-col gap-1.5">
      <span className="text-xs text-[#93a6bc]">{label}</span>
      <span className="flex h-11 items-center gap-2 rounded-xl bg-[#080f1a] px-3 focus-within:outline-2 focus-within:outline-[#2a93d5]">
        <input
          inputMode="decimal"
          value={value}
          disabled={!draft}
          onChange={(event) => onChange(event.target.value)}
          className="min-w-0 flex-1 bg-transparent text-sm text-[#f2f6fb] outline-none"
        />
        <span className="text-xs text-[#93a6bc]">{unit}</span>
      </span>
    </label>
  );

  return (
    <div className="flex flex-col gap-4 rounded-2xl bg-[#111c2e] p-5">
      <div>
        <p className="text-sm font-medium text-[#f2f6fb]">Gestion des abonnements</p>
        <p className="text-xs text-[#93a6bc]">
          Prix des nouveaux abonnements coiffeurs. Les salons déjà abonnés gardent le prix auquel ils ont souscrit.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {TIERS.map((tier) =>
          field(`Formule ${TIER_INFO[tier].name}, prix mensuel`, draft?.monthly[tier] ?? "", "€ / mois", (value) =>
            setDraft((current) => current && { ...current, monthly: { ...current.monthly, [tier]: value } }),
          ),
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <p className="text-xs text-[#93a6bc]">Réduction quand le salon paie plusieurs mois d&apos;un coup</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {DISCOUNTED.map((plan) =>
            field(LENGTHS[plan], draft?.discounts[plan] ?? "", "%", (value) =>
              setDraft((current) => current && { ...current, discounts: { ...current.discounts, [plan]: value } }),
            ),
          )}
        </div>
      </div>

      {preview && (
        <div className="overflow-x-auto rounded-xl bg-[#080f1a] p-3">
          <table className="w-full min-w-[480px] text-left text-xs">
            <caption className="sr-only">Prix qui seront en vente</caption>
            <thead>
              <tr className="text-[#93a6bc]">
                <th scope="col" className="pb-2 font-normal">
                  Formule
                </th>
                {PLAN_IDS.map((plan) => (
                  <th key={plan} scope="col" className="pb-2 font-normal">
                    {LENGTHS[plan]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {TIERS.map((tier) => (
                <tr key={tier} className="text-[#f2f6fb]">
                  <th scope="row" className="py-1 pr-3 font-medium">
                    {TIER_INFO[tier].name}
                  </th>
                  {PLAN_IDS.map((plan) => {
                    const months = PLAN_MONTHS[plan];
                    const total = periodAmount(preview.monthly[tier], months, plan === "monthly" ? 0 : preview.discounts[plan]);
                    return (
                      <td key={plan} className="py-1 pr-3">
                        {formatEuros(total, "eur")}
                        {months > 1 && (
                          <span className="block text-[#93a6bc]">
                            soit {formatEuros(Math.round((total * 100) / months) / 100, "eur")} / mois
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <button
        type="button"
        disabled={!draft || saving}
        onClick={() => void save()}
        className="h-11 self-start rounded-full bg-[#2a93d5] px-6 text-xs font-medium text-white transition-colors hover:bg-[#2480ba] disabled:opacity-50"
      >
        {saving ? "Enregistrement…" : "Enregistrer les prix"}
      </button>
      {error && <p className="text-xs text-[#ff7a70]">{error}</p>}
      {message && <p className="text-xs text-[#1f9d55]">{message}</p>}
    </div>
  );
}
