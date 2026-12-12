import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import type { NextConfig } from "next";

import { afterEach, describe, expect, it, vi } from "vitest";

const initialEnvKeys = new Set(Object.keys(process.env));
const tempDirs: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const key of Object.keys(process.env)) {
    if (!initialEnvKeys.has(key)) {
      delete process.env[key];
    }
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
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

describe("next.config.ts root env precedence", () => {
  it("applies runtime > root .env.local > root .env", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "egyptian-law-env-"));
    tempDirs.push(dir);

    writeFileSync(
      path.join(dir, ".env"),
      [
        "RUNTIME_ONLY_VAR=from-dotenv",
        "LOCAL_OVERRIDE_VAR=from-dotenv",
        "BASE_ONLY_VAR=from-dotenv",
      ].join("\n"),
      "utf8",
    );
    writeFileSync(
      path.join(dir, ".env.local"),
      [
        "RUNTIME_ONLY_VAR=from-local",
        "LOCAL_OVERRIDE_VAR=from-local",
      ].join("\n"),
      "utf8",
    );

    vi.stubEnv("RUNTIME_ONLY_VAR", "from-runtime");
    delete process.env.LOCAL_OVERRIDE_VAR;
    delete process.env.BASE_ONLY_VAR;

    const { loadRootEnv } = await import("./next.config");
    loadRootEnv(dir);

    expect(process.env.RUNTIME_ONLY_VAR).toBe("from-runtime");
    expect(process.env.LOCAL_OVERRIDE_VAR).toBe("from-local");
    expect(process.env.BASE_ONLY_VAR).toBe("from-dotenv");
  });
});
