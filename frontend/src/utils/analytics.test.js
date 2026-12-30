import { describe, expect, it } from "vitest";
import { fromCents, percentOf, sumCents, toCents } from "./cents";
import { formatMonthShort, formatShortDate } from "./format";
import { categoryData, incomeExpenseData, predictionData, savingsData, weeklyData } from "@/pages/analytics/chartData";
import { parseRange, presetRange, rangeToParams, validateCustom } from "@/pages/analytics/range";

describe("exact money maths (cents)", () => {
  it.each([["1234.56", 123456n], ["0.30", 30n], ["7", 700n], ["7.5", 750n], ["-30.00", -3000n], ["-0.05", -5n], ["0.00", 0n]])("toCents(%s)", (v, c) => expect(toCents(v)).toBe(c));
  it("treats anything that is not money as zero instead of NaN", () => {
    for (const bad of [null, undefined, "", "abc", "1,000.00", "1.234", "1e5"]) expect(toCents(bad)).toBe(0n);
  });
  it("adds without floating point error", () => {
    expect(fromCents(sumCents(["0.10", "0.20"]))).toBe("0.30");                    // 0.1 + 0.2 is 0.30000000000000004 in JS numbers
    expect(fromCents(sumCents(["4000.00", "1500.50", "1500.00"]))).toBe("7000.50");
    expect(fromCents(sumCents(Array(1000).fill("0.01")))).toBe("10.00");
    expect(fromCents(sumCents(["9999999999.99", "9999999999.99"]))).toBe("19999999999.98");
  });
  it("formats negatives and small amounts", () => {
    expect(fromCents(-5n)).toBe("-0.05");
    expect(fromCents(-123456n)).toBe("-1234.56");
    expect(fromCents(5n)).toBe("0.05");
    expect(fromCents(0n)).toBe("0.00");
  });
  it("rounds percentages half away from zero, like the backend", () => {
    expect(percentOf(156929n, 486359n)).toBe(32.3);          // 32.27 -> 32.3 (truncating would give 32.2)
    expect(percentOf(-5000n, 10000n)).toBe(-50);
    expect(percentOf(1n, 8n)).toBe(12.5);
    expect(percentOf(-1n, 8n)).toBe(-12.5);
    expect(percentOf(5n, 0n)).toBeNull();
    expect(percentOf(0n, 100n)).toBe(0);
  });
});

describe("period presets", () => {
  it("count this month and the months before it, ending today", () => {
    expect(presetRange("3m", "2026-12-21")).toEqual({ from: "2026-10-01", to: "2026-12-21" });
    expect(presetRange("6m", "2026-12-21")).toEqual({ from: "2026-07-01", to: "2026-12-21" });
    expect(presetRange("12m", "2026-12-21")).toEqual({ from: "2026-01-01", to: "2026-12-21" });
    expect(presetRange("ytd", "2026-12-21")).toEqual({ from: "2026-01-01", to: "2026-12-21" });
  });
  it("crosses the year boundary", () => {
    expect(presetRange("3m", "2026-01-15")).toEqual({ from: "2025-11-01", to: "2026-01-15" });
    expect(presetRange("12m", "2026-03-05")).toEqual({ from: "2025-04-01", to: "2026-03-05" });
  });
});

describe("custom periods", () => {
  it.each([
    ["2026-01-01", "2026-03-01", ""],
    ["2026-03-01", "2026-03-01", ""],
    ["2026-03-02", "2026-03-01", "on or before"],
    ["", "2026-03-01", "both a start and an end"],
    ["2026-02-30", "2026-03-01", "both a start and an end"],     // not a real date
    ["2020-01-01", "2026-03-01", "5 years or less"],
    ["2021-03-01", "2026-03-01", ""],                            // just under 5 years
  ])("%s to %s", (from, to, message) => {
    const result = validateCustom(from, to);
    if (message) expect(result).toContain(message); else expect(result).toBe("");
  });
});

describe("period in the address", () => {
  const today = "2026-12-21";
  const parse = (qs) => parseRange(new URLSearchParams(qs), today);
  it("defaults to six months", () => expect(parse("")).toEqual({ preset: "6m", from: "2026-07-01", to: today }));
  it("reads presets and custom periods", () => {
    expect(parse("range=3m").from).toBe("2026-10-01");
    expect(parse("range=custom&from=2026-01-01&to=2026-02-28")).toEqual({ preset: "custom", from: "2026-01-01", to: "2026-02-28" });
  });
  it("ignores anything invalid", () => {
    expect(parse("range=forever").preset).toBe("6m");
    expect(parse("range=custom&from=2026-03-01&to=2026-01-01").preset).toBe("6m");
    expect(parse("range=custom").preset).toBe("6m");
    expect(parse("range=custom&from=2000-01-01&to=2026-01-01").preset).toBe("6m");
  });
  it("writes the address back without noise", () => {
    expect(rangeToParams({ preset: "6m", from: "x", to: "y" })).toEqual({});
    expect(rangeToParams({ preset: "ytd", from: "x", to: "y" })).toEqual({ range: "ytd" });
    expect(rangeToParams({ preset: "custom", from: "2026-01-01", to: "2026-02-01" })).toEqual({ range: "custom", from: "2026-01-01", to: "2026-02-01" });
  });
});

describe("chart data", () => {
  it("keeps the API's exact strings alongside the plotted numbers", () => {
    const ie = incomeExpenseData([{ month: "2026-03", income: "100.10", expenses: "50.05", savings: "50.05" }])[0];
    expect(ie).toMatchObject({ label: "Mar 26", income: 100.1, expenses: 50.05 });
    expect(ie.raw.income).toBe("100.10");
    expect(weeklyData([{ week_start: "2026-03-02", income: "0.00", expenses: "12.00" }])[0]).toMatchObject({ label: "Mar 2", expenses: 12 });
    expect(savingsData([{ month: "2026-03", savings: "-5.00", cumulative_savings: "20.00", savings_percent: -5 }])[0]).toMatchObject({ savings: -5, cumulative: 20 });
    expect(categoryData([{ category: { name: "Food", color: "#F97316" }, total: "9.99" }])[0]).toMatchObject({ name: "Food", value: 9.99, color: "#F97316" });
  });
  it("puts the estimate after the past months, with its range as distances", () => {
    const rows = predictionData({ target_month: "2027-01", predicted_expenses: "100.00", range: { low: "0.00", high: "250.00" },
      history: [{ month: "2026-11", actual: "80.00", predicted: null }, { month: "2026-12", actual: "0.00", predicted: "80.00" }] });
    expect(rows.map((r) => [r.label, r.value, r.backtest, r.isForecast])).toEqual([["Nov 26", 80, null, false], ["Dec 26", 0, 80, false], ["Jan 27", 100, null, true]]);
    expect(rows[2].spread).toEqual([100, 150]);
  });
  it("formats short labels", () => {
    expect(formatShortDate("2026-12-07", "en-US")).toBe("Dec 7");
    expect(formatMonthShort("2026-12", "en-US")).toBe("Dec 26");
  });
});
