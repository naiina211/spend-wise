import { describe, expect, it, vi } from "vitest";
import { deviceTimezone, MODERN_NAME, normalizeTimezone, timezoneGroups } from "./timezones";
import { CATEGORY_COLORS, CURRENCIES } from "./constants";

describe("timezoneGroups", () => {
  const groups = timezoneGroups("UTC");
  const flat = groups.flatMap((g) => g.items.map((i) => i.value));
  it("groups zones by region with readable names, General (UTC) first", () => {
    expect(groups[0].region).toBe("General");
    expect(groups[0].items).toEqual([{ value: "UTC", label: "UTC" }]);
    const asia = groups.find((g) => g.region === "Asia");
    expect(asia.items).toContainEqual({ value: "Asia/Kolkata", label: "Kolkata" });
    expect(groups.find((g) => g.region === "America").items).toContainEqual({ value: "America/New_York", label: "New York" });
    expect(groups.find((g) => g.region === "America").items.some((i) => i.label.includes("_"))).toBe(false);
  });
  it("always contains the user's current value, even an unusual one", () => {
    expect(timezoneGroups("Etc/Weird").flatMap((g) => g.items.map((i) => i.value))).toContain("Etc/Weird");
    expect(flat).toContain("Europe/Berlin");
  });
  it("lists each zone once", () => expect(new Set(flat).size).toBe(flat.length));
});

describe("choices must match what the API accepts", () => {
  it("offers exactly the backend's currencies", () => {
    expect(CURRENCIES.map((c) => c.value).sort()).toEqual(["AED", "AUD", "CAD", "CHF", "CNY", "EUR", "GBP", "INR", "JPY", "SGD", "USD"]);
  });
  it("offers named, valid, distinct colours", () => {
    expect(CATEGORY_COLORS.every((c) => /^#[0-9A-F]{6}$/i.test(c.value) && c.name)).toBe(true);
    expect(new Set(CATEGORY_COLORS.map((c) => c.value)).size).toBe(CATEGORY_COLORS.length);
  });
});

describe("old timezone names (browsers still list some, the server only accepts current ones)", () => {
  const flat = timezoneGroups("UTC").flatMap((g) => g.items.map((i) => i.value));
  it("offers India, Nepal, Vietnam and Ukraine under their current names", () => {
    for (const modern of ["Asia/Kolkata", "Asia/Kathmandu", "Asia/Ho_Chi_Minh", "Europe/Kyiv", "Asia/Yangon"]) expect(flat).toContain(modern);
  });
  it("never offers a legacy name the server would refuse", () => {
    for (const legacy of Object.keys(MODERN_NAME)) expect(flat).not.toContain(legacy);
  });
  it("translates a device that reports an old name, and leaves current names alone", () => {
    expect(normalizeTimezone("Asia/Calcutta")).toBe("Asia/Kolkata");
    expect(normalizeTimezone("Asia/Kolkata")).toBe("Asia/Kolkata");
    expect(normalizeTimezone("Europe/Berlin")).toBe("Europe/Berlin");
    const Real = Intl.DateTimeFormat;
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation((...args) => (args.length ? new Real(...args) : { resolvedOptions: () => ({ timeZone: "Asia/Calcutta" }) }));
    expect(deviceTimezone()).toBe("Asia/Kolkata");
    vi.restoreAllMocks();
  });
  it("has no alias that points at another alias", () => {
    for (const target of Object.values(MODERN_NAME)) expect(MODERN_NAME).not.toHaveProperty(target);
  });
});
