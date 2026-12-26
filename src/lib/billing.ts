/** Subscription rules. Pure, so the layout, the actions and the tests all agree. */

export const TRIAL_DAYS = 30;
const DAY = 86_400_000;

export type Subscription =
  | { status: "trial"; daysLeft: number; endsOn: string }
  | { status: "active"; daysLeft: number; endsOn: string }
  | { status: "expired"; daysLeft: 0; endsOn: string };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utcDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

/**
 * Where a business stands. The free trial (30 days from sign-up, stored as trialEndsAt) counts through its last day;
 * a recorded payment (paidUntil) counts through its date. Whichever reaches further wins. After both, the app is locked.
 */
export function subscriptionOf(input: { trialEndsAt: Date; paidUntil: string | null }, now = new Date()): Subscription {
  const today = utcDay(now);
  const trialEnds = utcDay(input.trialEndsAt);
  const paid = input.paidUntil ? Date.parse(`${input.paidUntil}T00:00:00Z`) : null;
  const left = (end: number) => Math.round((end - today) / DAY);

  if (paid !== null && paid >= today && paid >= trialEnds) return { status: "active", daysLeft: left(paid), endsOn: input.paidUntil! };
  if (trialEnds >= today) return { status: "trial", daysLeft: left(trialEnds), endsOn: iso(new Date(trialEnds)) };
  return { status: "expired", daysLeft: 0, endsOn: iso(new Date(Math.max(trialEnds, paid ?? 0))) };
}

export const mayUseApp = (s: Subscription) => s.status !== "expired";

/** Where to pay. Filled from the environment so the numbers never live in code (see .env.example). */
export type PaymentMethod = { key: string; label: string; rows: { k: string; v: string }[] };

export function paymentMethods(env: Record<string, string | undefined> = process.env): { methods: PaymentMethod[]; whatsapp: string } {
  const v = (name: string) => env[name]?.trim() || "";
  return {
    whatsapp: v("PAYMENT_WHATSAPP").replace(/\D/g, ""),
    methods: [
      { key: "easypaisa", label: "EasyPaisa", rows: [{ k: "Account title", v: v("PAYMENT_EASYPAISA_TITLE") }, { k: "Number", v: v("PAYMENT_EASYPAISA_NUMBER") }] },
      { key: "jazzcash", label: "JazzCash", rows: [{ k: "Account title", v: v("PAYMENT_JAZZCASH_TITLE") }, { k: "Number", v: v("PAYMENT_JAZZCASH_NUMBER") }] },
      {
        key: "bank",
        label: "Bank transfer",
        rows: [
          { k: "Bank", v: v("PAYMENT_BANK_NAME") },
          { k: "Account title", v: v("PAYMENT_BANK_TITLE") },
          { k: "Account number", v: v("PAYMENT_BANK_ACCOUNT") },
          { k: "IBAN", v: v("PAYMENT_BANK_IBAN") },
        ],
      },
    ],
  };
}

export type PlanKey = "trial" | "starter" | "growth" | "scale";

/** What each plan allows. null = no limit. Warehouses and pharmacies are unlimited on every plan; the free trial has what Pro has. */
export const PLAN_LIMITS: Record<PlanKey, { logins: number | null }> = {
  trial: { logins: 20 },
  starter: { logins: 5 },
  growth: { logins: 20 },
  scale: { logins: null },
};

/** How a plan is called on screen. (The stored key "growth" is the Pro plan.) */
export const PLAN_LABEL: Record<PlanKey, string> = { trial: "Free trial", starter: "Starter", growth: "Pro", scale: "Scale" };
