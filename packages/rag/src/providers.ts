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

import {
  resolveModelConfig,
  type EmbeddingModelConfig,
  type GenerationModelConfig,
} from "./model-config";

export function createGenerationProvider(
  config: GenerationModelConfig,
): GenerationProvider {
  if (config.provider === "gemini") {
    return new GeminiGenerationProvider({
      apiKey: config.apiKey,
      model: config.model,
      baseUrl: config.baseUrl,
      timeoutMs: config.timeoutMs,
    });
  }

  return new OllamaGenerationProvider({
    model: config.model,
    ...(config.baseUrl !== undefined ? { host: config.baseUrl } : {}),
    ...(config.think !== undefined ? { think: config.think } : {}),
    timeoutMs: config.timeoutMs,
  });
}

export function createEmbeddingProvider(
  config: EmbeddingModelConfig,
): EmbeddingProvider {
  if (config.provider === "cloudflare") {
    return new CloudflareEmbeddingProvider({
      accountId: config.accountId,
      apiToken: config.apiToken,
      model: config.model,
      dimensions: config.dimensions,
      baseUrl: config.baseUrl,
      timeoutMs: config.timeoutMs,
    });
  }

  return new OllamaEmbeddingProvider({
    model: config.model,
    dimensions: config.dimensions,
    ...(config.baseUrl !== undefined ? { base_url: config.baseUrl } : {}),
  });
}

let embeddingProvider: EmbeddingProvider | undefined;

/**
 * Lazy embedding provider from `process.env`, for server actions that embed
 * a single article without building the whole RAG service.
 */
export function getEmbeddingProvider(): EmbeddingProvider {
  if (embeddingProvider) {
    return embeddingProvider;
  }

  const { embedding } = resolveModelConfig(process.env);

  const provider = createEmbeddingProvider(embedding);

  embeddingProvider = provider;

  return provider;
}
