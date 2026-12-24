import { afterEach, describe, expect, it, vi } from "vitest";

import { announceDrawerOpened, onDrawerOpened } from "./ui-events";

describe("drawer open events", () => {
  const unsubscribes: Array<() => void> = [];

  afterEach(() => {
    unsubscribes.splice(0).forEach((unsubscribe) => unsubscribe());
  });

  it("notifies subscribers when the drawer opens", () => {
    const handler = vi.fn();
    unsubscribes.push(onDrawerOpened(handler));

    announceDrawerOpened();

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("does not notify an unsubscribed handler", () => {
    const handler = vi.fn();
    const unsubscribe = onDrawerOpened(handler);
    unsubscribe();

    announceDrawerOpened();

    expect(handler).not.toHaveBeenCalled();
  });
});
