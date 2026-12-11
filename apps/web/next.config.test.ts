import type { NextConfig } from "next";

import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("next.config.ts allowed origins", () => {
  it("drives both dev origins and server actions from the env var", async () => {
    vi.stubEnv("ALLOWED_SERVER_ACTION_ORIGINS", "new-tunnel.example:3000");
    vi.resetModules();

    const config = (await import("./next.config")).default as NextConfig;
    const expected = ["localhost:3000", "new-tunnel.example:3000"];

    expect(config.allowedDevOrigins).toEqual(expected);
    expect(config.experimental?.serverActions?.allowedOrigins).toEqual(expected);
    expect(JSON.stringify(config)).not.toContain("w8scbqgx-3000");
  });
});
