import { describe, expect, it } from "vitest";

import { focusEntryIndex } from "./focus-entry";

describe("focusEntryIndex", () => {
  it("enters at the first element on forward Tab", () => {
    expect(focusEntryIndex({ shiftKey: false, count: 3 })).toBe(0);
  });

  it("enters at the last element on backward Tab", () => {
    expect(focusEntryIndex({ shiftKey: true, count: 3 })).toBe(2);
  });

  it("enters the sole element in either direction", () => {
    expect(focusEntryIndex({ shiftKey: false, count: 1 })).toBe(0);
    expect(focusEntryIndex({ shiftKey: true, count: 1 })).toBe(0);
  });

  it("returns null when there are no focusable elements", () => {
    expect(focusEntryIndex({ shiftKey: false, count: 0 })).toBeNull();
    expect(focusEntryIndex({ shiftKey: true, count: 0 })).toBeNull();
  });
});
