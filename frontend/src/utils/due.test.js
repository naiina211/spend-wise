import { describe, expect, it } from "vitest";
import { dueLabel, daysBetween, plural } from "./due";
import { frequencyLabel } from "./constants";

describe("due dates in words", () => {
  const today = "2026-03-10";
  it.each([["2026-03-10", "today"], ["2026-03-11", "tomorrow"], ["2026-03-09", "yesterday"], ["2026-03-15", "in 5 days"], ["2026-03-01", "9 days ago"], ["2026-04-10", "in 31 days"]])("%s is %s", (due, text) => expect(dueLabel(due, today)).toBe(text));
  it("counts across month and year ends without drift", () => {
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2026-02-28", "2026-03-01")).toBe(1);
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2);     // leap year
  });
  it("pluralises", () => {
    expect(plural(1, "day")).toBe("1 day");
    expect(plural(0, "day")).toBe("0 days");
    expect(plural(120, "day")).toBe("120 days");
  });
  it("names frequencies", () => {
    expect(frequencyLabel("monthly")).toBe("Monthly");
    expect(frequencyLabel("unknown")).toBe("unknown");
  });
});
