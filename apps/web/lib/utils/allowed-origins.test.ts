import { afterEach, describe, expect, it, vi } from "vitest";

import { getAllowedOrigins, parseAllowedOrigins } from "./allowed-origins";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("allowed origins", () => {
  it("keeps localhost when no tunnel host is configured", () => {
    expect(parseAllowedOrigins(undefined)).toEqual(["localhost:3000"]);
    expect(parseAllowedOrigins("")).toEqual(["localhost:3000"]);
  });

  it("trims, lowercases and de-duplicates configured hosts", () => {
    expect(
      parseAllowedOrigins(" New-Tunnel.example:3000, localhost:3000, ,old.example:3000"),
    ).toEqual([
      "localhost:3000",
      "new-tunnel.example:3000",
      "old.example:3000",
    ]);
  });

  it("reads the single environment variable", () => {
    vi.stubEnv("ALLOWED_SERVER_ACTION_ORIGINS", "tunnel.example:3000");

    expect(getAllowedOrigins()).toEqual([
      "localhost:3000",
      "tunnel.example:3000",
    ]);
  });
});
