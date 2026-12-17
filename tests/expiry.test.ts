import { describe, expect, it } from "vitest";
import { fmtExpiry, parseExpiry } from "@/lib/expiry";

describe("expiry month/year", () => {
  it("reads what people type and stores the month's last day", () => {
    expect(parseExpiry("05/2027")).toBe("2027-05-31");
    expect(parseExpiry("5/27")).toBe("2027-05-31");
    expect(parseExpiry("0228")).toBe("2028-02-29");
    expect(parseExpiry("022027")).toBe("2027-02-28");
    expect(parseExpiry("2027-11-15")).toBe("2027-11-30");
    expect(parseExpiry("13/2027")).toBe("");
    expect(parseExpiry("05/")).toBe("");
  });
  it("shows MM/YYYY", () => {
    expect(fmtExpiry("2027-05-31")).toBe("05/2027");
    expect(fmtExpiry(null)).toBe("");
  });
});
