import { describe, expect, it } from "vitest";

import { shouldShowWorstRuns } from "./worst-runs";

describe("shouldShowWorstRuns", () => {
  it("hides the tables below three runs", () => {
    expect(shouldShowWorstRuns(2)).toBe(false);
    expect(shouldShowWorstRuns(0)).toBe(false);
  });

  it("shows the tables at three runs", () => {
    expect(shouldShowWorstRuns(3)).toBe(true);
  });
});
