import { describe, expect, it } from "vitest";
import { currencySymbol, validateAmount } from "./money";
import { todayIn } from "./dates";
import { filenameFrom } from "./download";
import { hasActiveFilters, parseFilters, toApiParams, toSearchParams } from "@/pages/transactions/filters";

describe("validateAmount", () => {
  it.each(["12", "12.5", "12.50", "0.01", "1000000.00", "9999999999.99"])("accepts %s", (v) => expect(validateAmount(v)).toBe(""));
  it.each([
    ["", "Enter an amount."], ["   ", "Enter an amount."],
    ["12,5", "Use a dot for decimals"], ["1,234.50", "Use a dot for decimals"],
    ["abc", "Enter a number"], ["12.", "Enter a number"], [".5", "Enter a number"], ["-5", "Enter a number"], ["1e5", "Enter a number"],
    ["1.234", "at most 2 decimal places"], ["0", "greater than zero"], ["0.00", "greater than zero"],
    ["12345678901", "too large"],
  ])("rejects %j", (value, message) => expect(validateAmount(value)).toContain(message));
});

describe("currencySymbol", () => {
  it("returns the symbol for a currency", () => {
    expect(currencySymbol("USD", "en-US")).toBe("$");
    expect(currencySymbol("INR", "en-IN")).toBe("₹");
    expect(currencySymbol("NOPE!", "en-US")).toBe("NOPE!");
  });
});

describe("todayIn", () => {
  const instant = new Date("2026-03-10T20:00:00Z");
  it("uses the user's timezone, not the browser's", () => {
    expect(todayIn("UTC", instant)).toBe("2026-03-10");
    expect(todayIn("Asia/Kolkata", instant)).toBe("2026-03-11");       // already tomorrow there
    expect(todayIn("Pacific/Honolulu", instant)).toBe("2026-03-10");
  });
  it("falls back to UTC for an unknown timezone", () => {
    expect(todayIn("Mars/Base", instant)).toBe("2026-03-10");
  });
});

describe("filenameFrom", () => {
  it("reads the filename from Content-Disposition", () => {
    expect(filenameFrom('attachment; filename="spendwise-transactions-2026-03-10.csv"', "x.csv")).toBe("spendwise-transactions-2026-03-10.csv");
    expect(filenameFrom(undefined, "fallback.csv")).toBe("fallback.csv");
  });
});

describe("transaction filters in the URL", () => {
  it("round-trips and omits defaults", () => {
    const f = parseFilters(new URLSearchParams("type=expense&category=3&method=upi&from=2026-01-01&to=2026-02-01&sort=-amount&page=2&q=rent"));
    expect(f).toEqual({ q: "rent", type: "expense", category: "3", method: "upi", from: "2026-01-01", to: "2026-02-01", sort: "-amount", page: 2 });
    expect(parseFilters(toSearchParams(f))).toEqual(f);
    expect(toSearchParams(parseFilters(new URLSearchParams())).toString()).toBe("");
  });
  it("ignores anything invalid instead of passing it to the API", () => {
    const f = parseFilters(new URLSearchParams("type=gift&category=abc&method=bitcoin&from=yesterday&to=2026-13&sort=hax&page=-2"));
    expect(f).toEqual({ q: "", type: "", category: "", method: "", from: "", to: "", sort: "-date", page: 1 });
    expect(parseFilters(new URLSearchParams("page=1.5")).page).toBe(1);
    expect(parseFilters(new URLSearchParams(`q=${"x".repeat(500)}`)).q).toHaveLength(100);
  });
  it("maps to the API's parameter names, with or without paging", () => {
    const f = parseFilters(new URLSearchParams("type=income&method=cash&from=2026-01-01&to=2026-01-31&q=pay&category=9&page=3"));
    expect(toApiParams(f)).toEqual({ ordering: "-date", search: "pay", type: "income", category: "9", payment_method: "cash", date_from: "2026-01-01", date_to: "2026-01-31", page: 3 });
    expect(toApiParams(f, { paged: false })).not.toHaveProperty("page");
  });
  it("knows when filters are active (sort and page alone are not filters)", () => {
    expect(hasActiveFilters(parseFilters(new URLSearchParams("sort=amount&page=4")))).toBe(false);
    expect(hasActiveFilters(parseFilters(new URLSearchParams("q=x")))).toBe(true);
  });
});
