// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SERVICE_UNAVAILABLE_MESSAGE } from "@/lib/model-errors";

import { GET } from "./route";

const ENV_KEYS = [
  "VERCEL",
  "GENERATION_PROVIDER",
  "GENERATION_MODEL",
  "GEMINI_API_KEY",
  "EMBEDDING_PROVIDER",
  "EMBEDDING_MODEL",
  "EMBEDDING_DIMENSIONS",
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_API_TOKEN",
] as const;

let savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  savedEnv = {};

  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
  }
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = savedEnv[key];

    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

describe("GET /api/health", () => {
  it("returns ok with a valid local (Ollama) config", async () => {
    delete process.env.VERCEL;
    delete process.env.EMBEDDING_DIMENSIONS;
    process.env.GENERATION_PROVIDER = "ollama";
    process.env.EMBEDDING_PROVIDER = "ollama";

    const response = await GET();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("returns 503 when the model config is invalid", async () => {
    process.env.VERCEL = "1";
    process.env.GENERATION_PROVIDER = "ollama";
    process.env.EMBEDDING_PROVIDER = "ollama";

    const response = await GET();
    const body = (await response.json()) as {
      status: string;
      error: string;
    };

    expect(response.status).toBe(503);
    expect(body).toEqual({
      status: "error",
      error: SERVICE_UNAVAILABLE_MESSAGE,
    });
    expect(JSON.stringify(body)).not.toContain("GENERATION_PROVIDER");
    expect(JSON.stringify(body)).not.toContain("EMBEDDING_PROVIDER");
  });
});
