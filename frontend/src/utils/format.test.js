import { describe, expect, it } from "vitest";
import { displayName, formatDate, formatMoney, formatMonth, formatMonthName, formatPercent, initials } from "./format";

describe("formatMoney", () => {
  it("formats the API's money strings without float arithmetic", () => {
    expect(formatMoney("1350.00", "USD", { locale: "en-US" })).toBe("$1,350.00");
    expect(formatMoney("0.30", "USD", { locale: "en-US" })).toBe("$0.30");
    expect(formatMoney("-30.00", "USD", { locale: "en-US" })).toBe("-$30.00");
  });
  it("respects the currency and the locale's grouping", () => {
    expect(formatMoney("1234567.50", "INR", { locale: "en-IN" })).toBe("₹12,34,567.50");
    expect(formatMoney("99.9", "EUR", { locale: "de-DE" })).toBe("99,90\u00a0€");
  });
  it("shows a dash for missing values instead of NaN", () => {
    for (const bad of [null, undefined, "abc"]) expect(formatMoney(bad, "USD", { locale: "en-US" })).toBe("–");
  });
  it("can show an explicit sign", () => {
    expect(formatMoney("5", "USD", { locale: "en-US", signed: true })).toBe("+$5.00");
  });
});

describe("formatPercent", () => {
  it("formats, signs and handles overspending and missing values", () => {
    expect(formatPercent(58.3)).toBe("58.3%");
    expect(formatPercent(20, { signed: true })).toBe("+20%");
    expect(formatPercent(-50)).toBe("−50%");           // a negative savings rate stays negative
    expect(formatPercent(0, { signed: true })).toBe("0%");
    expect(formatPercent(null)).toBe("–");
  });
});

describe("dates", () => {
  it("does not shift ISO dates by a day in any timezone", () => {
    expect(formatDate("2026-03-01", "en-US")).toBe("Mar 1, 2026");
    expect(formatDate("2026-12-31", "en-US")).toBe("Dec 31, 2026");
    expect(formatMonth("2026-03", "en-US")).toBe("March 2026");
    expect(formatMonthName("2026-02", "en-US")).toBe("February");
  });
});

describe("names", () => {
  it("builds initials and display names with sensible fallbacks", () => {
    expect(initials({ first_name: "jane", last_name: "doe", email: "x@y.z" })).toBe("JD");
    expect(initials({ first_name: "", last_name: "", email: "bob@example.com" })).toBe("B");
    expect(displayName({ first_name: "Jane", last_name: "", email: "j@x.com" })).toBe("Jane");
    expect(displayName({ first_name: "", last_name: "", email: "j@x.com" })).toBe("j@x.com");
  });
});
