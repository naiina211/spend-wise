import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProgressRing } from "./ProgressRing";

const shown = (value) => {
  const { unmount } = render(<ProgressRing value={value} label="Goal" />);
  const bar = screen.getByRole("progressbar", { name: "Goal" });
  const result = [bar.getAttribute("aria-valuenow"), bar.textContent];
  unmount();
  return result;
};

describe("ProgressRing", () => {
  it("rounds down so it never claims 100% before the goal is complete", () => {
    expect(shown(99.9)).toEqual(["99", "99%"]);
    expect(shown(37.5)).toEqual(["37", "37%"]);
    expect(shown(0.9)).toEqual(["0", "0%"]);
    expect(shown(100)).toEqual(["100", "100%"]);
  });
  it("keeps odd inputs in range", () => {
    expect(shown(-5)).toEqual(["0", "0%"]);
    expect(shown(250)).toEqual(["100", "100%"]);
    expect(shown(undefined)).toEqual(["0", "0%"]);
  });
});
