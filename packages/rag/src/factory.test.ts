import { describe, expect, it } from "vitest";

import type { EmbeddingProvider } from "@egyptian-law/core";

import {
  GeminiGenerationProvider,
  OllamaGenerationProvider,
  type GenerationProvider,
} from "@egyptian-law/generation";

import {
  CloudflareEmbeddingProvider,
  OllamaEmbeddingProvider,
} from "@egyptian-law/ingestion";

import { getRagService, type RagServiceFactoryOptions } from "./factory";

interface InspectableRagService {
  generator: GenerationProvider;
  retriever: { embeddingProvider: EmbeddingProvider };
}

function inspect(options: RagServiceFactoryOptions) {
  const service = getRagService(options);

  const inspected = service as unknown as InspectableRagService;

  return {
    generator: inspected.generator,
    embeddingProvider: inspected.retriever.embeddingProvider,
  };
}

describe("getRagService provider selection", () => {
  it("builds the Ollama providers when the environment has no provider vars", () => {
    const { generator, embeddingProvider } = inspect({ env: {} });

    expect(generator).toBeInstanceOf(OllamaGenerationProvider);
    expect(generator.model).toBe("gemma4");

    expect(embeddingProvider).toBeInstanceOf(OllamaEmbeddingProvider);
    expect(embeddingProvider.model).toBe("bge-m3");
    expect(embeddingProvider.dimensions).toBe(1024);
  });

  it("builds the hosted providers with the env model ids", () => {
    const { generator, embeddingProvider } = inspect({
      env: {
        GENERATION_PROVIDER: "gemini",
        GENERATION_MODEL: "gemini-2.5-flash",
        GEMINI_API_KEY: "test-key",
        EMBEDDING_PROVIDER: "cloudflare",
        EMBEDDING_MODEL: "@cf/baai/bge-m3",
        CLOUDFLARE_ACCOUNT_ID: "acct-123",
        CLOUDFLARE_API_TOKEN: "cf-token",
      },
    });

    expect(generator).toBeInstanceOf(GeminiGenerationProvider);
    expect(generator.model).toBe("gemini-2.5-flash");

    expect(embeddingProvider).toBeInstanceOf(CloudflareEmbeddingProvider);
    expect(embeddingProvider.model).toBe("@cf/baai/bge-m3");
    expect(embeddingProvider.dimensions).toBe(1024);
  });

  it("still lets explicit options override the model", () => {
    const { generator, embeddingProvider } = inspect({
      env: {
        GENERATION_PROVIDER: "gemini",
        GENERATION_MODEL: "gemini-2.5-flash",
        GEMINI_API_KEY: "test-key",
        EMBEDDING_PROVIDER: "cloudflare",
        CLOUDFLARE_ACCOUNT_ID: "acct-123",
        CLOUDFLARE_API_TOKEN: "cf-token",
      },
      generationModel: "gemini-2.5-pro",
      embeddingModel: "@cf/baai/bge-large-en-v1.5",
    });

    expect(generator).toBeInstanceOf(GeminiGenerationProvider);
    expect(generator.model).toBe("gemini-2.5-pro");

    expect(embeddingProvider).toBeInstanceOf(CloudflareEmbeddingProvider);
    expect(embeddingProvider.model).toBe("@cf/baai/bge-large-en-v1.5");
  });

  it("resolves the query rewrite flag from env, always on in production", () => {
    const enabledIn = (env: Record<string, string | undefined>) =>
      (
        getRagService({ env }) as unknown as {
          options: { queryRewriteEnabled?: boolean };
        }
      ).options.queryRewriteEnabled;

    expect(enabledIn({})).toBe(true);
    expect(
      enabledIn({
        NODE_ENV: "development",
        RAG_QUERY_REWRITE_ENABLED: "false",
      }),
    ).toBe(false);
    expect(
      enabledIn({
        NODE_ENV: "production",
        RAG_QUERY_REWRITE_ENABLED: "false",
      }),
    ).toBe(true);
    expect(enabledIn({ NODE_ENV: "production" })).toBe(true);
    expect(
      enabledIn({
        VERCEL: "1",
        RAG_QUERY_REWRITE_ENABLED: "0",
        GENERATION_PROVIDER: "gemini",
        GENERATION_MODEL: "gemini-2.5-flash",
        GEMINI_API_KEY: "test-key",
        EMBEDDING_PROVIDER: "cloudflare",
        EMBEDDING_MODEL: "@cf/baai/bge-m3",
        CLOUDFLARE_ACCOUNT_ID: "acct-123",
        CLOUDFLARE_API_TOKEN: "cf-token",
      }),
    ).toBe(true);
  });
});
