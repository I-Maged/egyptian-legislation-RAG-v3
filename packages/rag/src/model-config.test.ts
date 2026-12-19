import { describe, expect, it } from "vitest";

import { ModelConfigError } from "@egyptian-law/core/errors";

import { resolveModelConfig, type ModelEnv } from "./model-config";

function configError(env: ModelEnv): ModelConfigError {
  try {
    resolveModelConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(ModelConfigError);
    return error as ModelConfigError;
  }

  throw new Error("Expected resolveModelConfig to throw");
}

describe("resolveModelConfig", () => {
  it("defaults to ollama for generation and embeddings with no env", () => {
    const resolved = resolveModelConfig({});

    expect(resolved.generation).toEqual({
      provider: "ollama",
      model: "gemma4",
      timeoutMs: 120000,
    });
    expect(resolved.embedding).toEqual({
      provider: "ollama",
      model: "bge-m3",
      dimensions: 1024,
      timeoutMs: 30000,
    });
  });

  it("resolves a full valid hosted config", () => {
    const resolved = resolveModelConfig({
      GENERATION_PROVIDER: "gemini",
      GENERATION_MODEL: "gemini-2.5-flash",
      GEMINI_API_KEY: "test-key",
      GENERATION_BASE_URL: "https://generativelanguage.googleapis.com/v1beta/openai",
      GENERATION_TIMEOUT_MS: "45000",
      EMBEDDING_PROVIDER: "cloudflare",
      EMBEDDING_MODEL: "@cf/baai/bge-m3",
      CLOUDFLARE_ACCOUNT_ID: "account-123",
      CLOUDFLARE_API_TOKEN: "token-abc",
      EMBEDDING_TIMEOUT_MS: "12000",
    });

    expect(resolved.generation).toEqual({
      provider: "gemini",
      model: "gemini-2.5-flash",
      apiKey: "test-key",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      timeoutMs: 45000,
    });
    expect(resolved.embedding).toEqual({
      provider: "cloudflare",
      model: "@cf/baai/bge-m3",
      dimensions: 1024,
      accountId: "account-123",
      apiToken: "token-abc",
      baseUrl:
        "https://api.cloudflare.com/client/v4/accounts/account-123/ai/v1",
      timeoutMs: 12000,
    });
  });

  it("defaults the Cloudflare model when EMBEDDING_MODEL is empty", () => {
    const resolved = resolveModelConfig({
      EMBEDDING_PROVIDER: "cloudflare",
      EMBEDDING_MODEL: "",
      CLOUDFLARE_ACCOUNT_ID: "account-123",
      CLOUDFLARE_API_TOKEN: "token-abc",
    });

    expect(resolved.embedding).toMatchObject({
      provider: "cloudflare",
      model: "@cf/baai/bge-m3",
      dimensions: 1024,
    });
  });

  it("collects missing Gemini key and model into one error in production", () => {
    const error = configError({
      NODE_ENV: "production",
      GENERATION_PROVIDER: "gemini",
    });

    expect(error.message).toContain("GENERATION_MODEL");
    expect(error.message).toContain("GEMINI_API_KEY");
  });

  it("rejects the local Ollama model name when generation is Gemini", () => {
    const error = configError({
      GENERATION_PROVIDER: "gemini",
      GENERATION_MODEL: "gemma4",
      GEMINI_API_KEY: "test-key",
    });

    expect(error.message).toContain("GENERATION_MODEL");
    expect(error.message).toMatch(/Ollama/i);
    expect(error.message).toMatch(/AI Studio/i);
  });

  it("rejects Ollama providers when running on Vercel", () => {
    const error = configError({ VERCEL: "1" });

    expect(error.message).toContain("GENERATION_PROVIDER");
    expect(error.message).toContain("EMBEDDING_PROVIDER");
  });

  it("rejects a local embedding model name when embeddings are Cloudflare", () => {
    const error = configError({
      EMBEDDING_PROVIDER: "cloudflare",
      EMBEDDING_MODEL: "bge-m3",
      CLOUDFLARE_ACCOUNT_ID: "account-123",
      CLOUDFLARE_API_TOKEN: "token-abc",
    });

    expect(error.message).toContain("EMBEDDING_MODEL");
  });

  it("rejects embedding dimensions other than 1024", () => {
    const error = configError({ EMBEDDING_DIMENSIONS: "768" });

    expect(error.message).toContain("EMBEDDING_DIMENSIONS");
    expect(error.message).toContain("1024");
  });

  it("rejects an unknown provider value", () => {
    const error = configError({ GENERATION_PROVIDER: "openai" });

    expect(error.message).toContain("GENERATION_PROVIDER");
    expect(error.message).toContain("ollama");
    expect(error.message).toContain("gemini");
  });

  it("treats whitespace-only values as unset", () => {
    const resolved = resolveModelConfig({
      GENERATION_PROVIDER: "   ",
      GENERATION_MODEL: "  ",
      EMBEDDING_PROVIDER: "\t",
      EMBEDDING_MODEL: " ",
      GEMINI_API_KEY: "  ",
      EMBEDDING_DIMENSIONS: "   ",
      GENERATION_TIMEOUT_MS: "  ",
      EMBEDDING_TIMEOUT_MS: "  ",
    });

    expect(resolved.generation).toEqual({
      provider: "ollama",
      model: "gemma4",
      timeoutMs: 120000,
    });
    expect(resolved.embedding).toEqual({
      provider: "ollama",
      model: "bge-m3",
      dimensions: 1024,
      timeoutMs: 30000,
    });
  });
});
