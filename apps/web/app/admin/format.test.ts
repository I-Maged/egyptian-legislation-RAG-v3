import { describe, expect, it } from "vitest";

import { formatGuardedRate } from "./format";

describe("formatGuardedRate", () => {
  it("suppresses percentages below the minimum denominator", () => {
    expect(formatGuardedRate(3, 4)).toEqual({
      value: "3 of 4",
      detail: "",
      suppressed: true,
    });
    expect(formatGuardedRate(9, 9)).toEqual({
      value: "9 of 9",
      detail: "",
      suppressed: true,
    });
    expect(formatGuardedRate(0, 0)).toEqual({
      value: "0 of 0",
      detail: "",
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
