import { describe, expect, it } from "vitest";

import { formatGuardedRate } from "./format";

describe("formatGuardedRate", () => {
  it("suppresses percentages below the minimum denominator", () => {
    expect(formatGuardedRate(3, 4)).toEqual({
      value: "—",
      detail: "3/4",
      suppressed: true,
    });
    expect(formatGuardedRate(9, 9)).toEqual({
      value: "—",
      detail: "9/9",
      suppressed: true,
    });
    expect(formatGuardedRate(0, 0)).toEqual({
      value: "—",
      detail: "0/0",
      suppressed: true,
    });
  });

  it("renders a percentage once the denominator reaches ten", () => {
    expect(formatGuardedRate(9, 10)).toEqual({
      value: "90%",
      detail: "9/10",
      suppressed: false,
    });
    expect(formatGuardedRate(40, 50)).toEqual({
      value: "80%",
      detail: "40/50",
      suppressed: false,
    });
  });
});
