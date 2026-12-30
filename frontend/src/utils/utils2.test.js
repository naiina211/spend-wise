import { describe, expect, it } from "vitest";
import { BUDGET_STATUS } from "./budget";
import { currentMonth, dateInTimezone, shiftMonth } from "./dates";
import { timeAgo } from "./time";
import { toChartData } from "@/pages/budgets/chartData";
import { destinationFor, groupByDay } from "@/pages/notifications/Notifications";

describe("months", () => {
  it.each([["2026-03", -1, "2026-02"], ["2026-01", -1, "2025-12"], ["2026-12", 1, "2027-01"], ["2026-03", 13, "2027-04"], ["2026-03", -15, "2024-12"], ["2026-03", 0, "2026-03"]])(
    "shiftMonth(%s, %i) is %s", (ym, delta, expected) => expect(shiftMonth(ym, delta)).toBe(expected));

  it("currentMonth follows the user's timezone, not the browser's", () => {
    const instant = new Date("2026-03-31T20:00:00Z");
    expect(currentMonth("UTC", instant)).toBe("2026-03");
    expect(currentMonth("Asia/Kolkata", instant)).toBe("2026-04");     // already April 1st there
  });

  it("dateInTimezone gives the local calendar day of a timestamp", () => {
    expect(dateInTimezone("2026-03-10T23:30:00Z", "UTC")).toBe("2026-03-10");
    expect(dateInTimezone("2026-03-10T23:30:00Z", "Asia/Kolkata")).toBe("2026-03-11");
  });
});

describe("timeAgo", () => {
  const now = new Date("2026-03-10T12:00:00Z");
  const ago = (ms) => new Date(now.getTime() - ms).toISOString();
  it("speaks in plain relative terms", () => {
    expect(timeAgo(ago(10_000), now)).toBe("just now");
    expect(timeAgo(ago(5 * 60_000), now)).toBe("5 minutes ago");
    expect(timeAgo(ago(60 * 60_000), now)).toBe("1 hour ago");
    expect(timeAgo(ago(3 * 3_600_000), now)).toBe("3 hours ago");
    expect(timeAgo(ago(86_400_000), now)).toBe("yesterday");
    expect(timeAgo(ago(3 * 86_400_000), now)).toBe("3 days ago");
  });
  it("falls back to the date after a week", () => {
    expect(timeAgo(ago(10 * 86_400_000), now, "UTC")).toBe("Feb 28, 2026");
    expect(timeAgo("2026-02-28T20:00:00Z", now, "Asia/Kolkata")).toBe("Mar 1, 2026");       // the user's date, not the machine's
    expect(timeAgo("2026-02-28T20:00:00Z", now, "America/New_York")).toBe("Feb 28, 2026");
  });
});

describe("budget status look", () => {
  it("covers every status the API can return", () => {
    expect(Object.keys(BUDGET_STATUS).sort()).toEqual(["exceeded", "ok", "warning"]);
    expect(BUDGET_STATUS.exceeded.tone).toBe("danger");
  });
});

describe("toChartData", () => {
  it("keeps exact strings for the tooltip and numbers only for drawing", () => {
    const rows = toChartData([{ category: { name: "Food" }, amount: "450.00", spent: "500.50", status: "exceeded" }]);
    expect(rows).toEqual([{ name: "Food", planned: 450, spent: 500.5, plannedLabel: "450.00", spentLabel: "500.50", status: "exceeded" }]);
  });
});

describe("notification destinations", () => {
  it.each([
    [{ type: "budget_warning", metadata: { month: "2026-03" } }, "/budgets?month=2026-03"],
    [{ type: "budget_exceeded", metadata: { month: "2026-02" } }, "/budgets?month=2026-02"],
    [{ type: "budget_exceeded", metadata: {} }, "/budgets"],
    [{ type: "recurring_generated" }, "/recurring"],
    [{ type: "goal_completed" }, "/goals"],
    [{ type: "monthly_summary" }, "/analytics"],
  ])("%j goes to %s", (n, to) => expect(destinationFor(n).to).toBe(to));
  it("has no link for an unknown type", () => expect(destinationFor({ type: "mystery" })).toBeNull());
});

describe("groupByDay", () => {
  const item = (id, created_at) => ({ id, created_at });
  it("groups by the user's own calendar day", () => {
    const now = new Date("2026-03-11T05:00:00Z");                      // 10:30 on March 11th in India
    const groups = groupByDay([item(1, "2026-03-10T23:30:00Z"), item(2, "2026-03-10T10:00:00Z"), item(3, "2026-03-01T10:00:00Z")], "Asia/Kolkata", now);
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([["Today", [1]], ["Yesterday", [2]], ["Mar 1, 2026", [3]]]);
  });
  it("keeps newest-first order within and across groups, and handles an empty list", () => {
    const now = new Date("2026-03-10T12:00:00Z");
    const groups = groupByDay([item(1, "2026-03-10T11:00:00Z"), item(2, "2026-03-10T09:00:00Z"), item(3, "2026-03-09T09:00:00Z")], "UTC", now);
    expect(groups.map((g) => g.items.map((i) => i.id))).toEqual([[1, 2], [3]]);
    expect(groupByDay([], "UTC", now)).toEqual([]);
  });
});
