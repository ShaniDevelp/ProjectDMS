import { describe, expect, it } from "vitest";
import { mayUseApp, subscriptionOf } from "@/lib/billing";

const at = (iso: string) => new Date(`${iso}T10:00:00Z`);
const trialOf = (signup: string) => new Date(at(signup).getTime() + 30 * 86_400_000);

describe("subscription", () => {
  it("is a free trial for 30 days after sign-up", () => {
    const s = subscriptionOf({ trialEndsAt: trialOf("2026-12-01"), paidUntil: null }, at("2026-12-10"));
    expect(s).toMatchObject({ status: "trial", daysLeft: 21, endsOn: "2026-12-31" });
    expect(mayUseApp(s)).toBe(true);
  });

  it("still works on the last trial day and locks the day after", () => {
    expect(subscriptionOf({ trialEndsAt: trialOf("2026-12-01"), paidUntil: null }, at("2026-12-31")).status).toBe("trial");
    const after = subscriptionOf({ trialEndsAt: trialOf("2026-12-01"), paidUntil: null }, at("2027-01-01"));
    expect(after.status).toBe("expired");
    expect(mayUseApp(after)).toBe(false);
  });

  it("is active while a payment covers today", () => {
    const s = subscriptionOf({ trialEndsAt: trialOf("2026-01-01"), paidUntil: "2027-03-01" }, at("2026-12-24"));
    expect(s).toMatchObject({ status: "active", endsOn: "2027-03-01" });
  });

  it("locks again once the paid period is over", () => {
    expect(subscriptionOf({ trialEndsAt: trialOf("2026-01-01"), paidUntil: "2026-12-23" }, at("2026-12-24")).status).toBe("expired");
  });
});

import { isSuperAdmin } from "@/server/auth/super";

describe("super admin", () => {
  it("only listed admin emails", () => {
    const env = { SUPER_ADMIN_EMAILS: " Boss@x.com , other@x.com" };
    expect(isSuperAdmin({ email: "boss@x.com", role: "admin" }, env)).toBe(true);
    expect(isSuperAdmin({ email: "boss@x.com", role: "salesperson" }, env)).toBe(false);
    expect(isSuperAdmin({ email: "nobody@x.com", role: "admin" }, env)).toBe(false);
    expect(isSuperAdmin({ email: "boss@x.com", role: "admin" }, {})).toBe(false);
  });
});
