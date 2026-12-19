import type { GenerationThink } from "@egyptian-law/generation";

import { ModelConfigError } from "@egyptian-law/core/errors";

export type GenerationProviderName = "ollama" | "gemini";
export type EmbeddingProviderName = "ollama" | "cloudflare";

export const DEFAULT_GENERATION_PROVIDER: GenerationProviderName = "ollama";
export const DEFAULT_EMBEDDING_PROVIDER: EmbeddingProviderName = "ollama";
export const DEFAULT_OLLAMA_GENERATION_MODEL = "gemma4";
export const DEFAULT_OLLAMA_EMBEDDING_MODEL = "bge-m3";
export const DEFAULT_CLOUDFLARE_EMBEDDING_MODEL = "@cf/baai/bge-m3";
export const DEFAULT_GEMINI_BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai";
export const DEFAULT_GENERATION_TIMEOUT_MS = 120_000;
export const DEFAULT_EMBEDDING_TIMEOUT_MS = 30_000;
/** The Prisma column is `Unsupported("vector(1024)")`. */
export const EMBEDDING_DIMENSIONS = 1024;

export interface OllamaGenerationConfig {
  provider: "ollama";
  model: string;
  baseUrl?: string;
  timeoutMs: number;
  think?: GenerationThink;
}

export interface GeminiGenerationConfig {
  provider: "gemini";
  model: string;
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
}

export type GenerationModelConfig =
  | OllamaGenerationConfig
  | GeminiGenerationConfig;

export interface OllamaEmbeddingConfig {
  provider: "ollama";
  model: string;
  dimensions: number;
  baseUrl?: string;
  timeoutMs: number;
}

export interface CloudflareEmbeddingConfig {
  provider: "cloudflare";
  model: string;
  dimensions: number;
  accountId: string;
  apiToken: string;
  baseUrl: string;
  timeoutMs: number;
}

export type EmbeddingModelConfig =
  | OllamaEmbeddingConfig
  | CloudflareEmbeddingConfig;

export interface ResolvedModelConfig {
  generation: GenerationModelConfig;
  embedding: EmbeddingModelConfig;
}

export type ModelEnv = Record<string, string | undefined>;

function read(env: ModelEnv, name: string): string | undefined {
  const value = env[name];

  return value?.trim() ? value.trim() : undefined;
}

function positiveInt(value: string | undefined, fallback: number): number {
  if (!value || !/^\d+$/.test(value)) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);

  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parseThink(value: string | undefined): GenerationThink | undefined {
  const raw = value?.toLowerCase();

  if (!raw) {
    return undefined;
  }

  if (raw === "true" || raw === "false") {
    return raw === "true";
  }

  if (raw === "low" || raw === "medium" || raw === "high") {
    return raw;
  }

  return undefined;
}

/**
 * Resolve and validate every provider setting from the supplied environment.
 *
 * Pure: callers pass the env object; this function never reads `process.env`.
 * Every problem is collected so one run can fix them all, and one
 * `ModelConfigError` is thrown with one problem per line.
 */
export function resolveModelConfig(env: ModelEnv): ResolvedModelConfig {
  const problems: string[] = [];

  const rawGenerationProvider = read(env, "GENERATION_PROVIDER");
  const generationProvider: GenerationProviderName =
    rawGenerationProvider === "gemini" ? "gemini" : "ollama";

  if (
    rawGenerationProvider !== undefined &&
    rawGenerationProvider !== "ollama" &&
    rawGenerationProvider !== "gemini"
  ) {
    problems.push(
      `GENERATION_PROVIDER: must be "ollama" or "gemini"; received "${rawGenerationProvider}".`,
    );
  }

  const rawEmbeddingProvider = read(env, "EMBEDDING_PROVIDER");
  const embeddingProvider: EmbeddingProviderName =
    rawEmbeddingProvider === "cloudflare" ? "cloudflare" : "ollama";

  if (
    rawEmbeddingProvider !== undefined &&
    rawEmbeddingProvider !== "ollama" &&
    rawEmbeddingProvider !== "cloudflare"
  ) {
    problems.push(
      `EMBEDDING_PROVIDER: must be "ollama" or "cloudflare"; received "${rawEmbeddingProvider}".`,
    );
  }

  const rawDimensions = read(env, "EMBEDDING_DIMENSIONS");
  let dimensions = EMBEDDING_DIMENSIONS;

  if (rawDimensions !== undefined) {
    const parsed = /^\d+$/.test(rawDimensions)
      ? Number.parseInt(rawDimensions, 10)
      : Number.NaN;

    if (parsed !== EMBEDDING_DIMENSIONS) {
      problems.push(
        `EMBEDDING_DIMENSIONS: must be ${EMBEDDING_DIMENSIONS} because the database column is vector(${EMBEDDING_DIMENSIONS}); received "${rawDimensions}".`,
      );
    } else {
      dimensions = parsed;
    }
  }

  const generationTimeoutMs = positiveInt(
    read(env, "GENERATION_TIMEOUT_MS"),
    DEFAULT_GENERATION_TIMEOUT_MS,
  );
  const embeddingTimeoutMs = positiveInt(
    read(env, "EMBEDDING_TIMEOUT_MS"),
    DEFAULT_EMBEDDING_TIMEOUT_MS,
  );

  let generation: GenerationModelConfig;

  if (generationProvider === "gemini") {
    const model = read(env, "GENERATION_MODEL");
    const apiKey = read(env, "GEMINI_API_KEY");

    if (!model) {
      problems.push(
        "GENERATION_MODEL: must be set when GENERATION_PROVIDER=gemini; use the Gemini model id from Google AI Studio.",
      );
    } else if (!/^gemini/i.test(model)) {
      problems.push(
        `GENERATION_MODEL: "${model}" still looks like the local Ollama model; when GENERATION_PROVIDER=gemini set it to the Gemini model id from Google AI Studio.`,
      );
    }

    if (!apiKey) {
      problems.push(
        "GEMINI_API_KEY: must be set when GENERATION_PROVIDER=gemini (key from Google AI Studio).",
      );
    }

    generation = {
      provider: "gemini",
      model: model ?? "",
      apiKey: apiKey ?? "",
      baseUrl: read(env, "GENERATION_BASE_URL") ?? DEFAULT_GEMINI_BASE_URL,
      timeoutMs: generationTimeoutMs,
    };
  } else {
    const model =
      read(env, "GENERATION_MODEL") ?? DEFAULT_OLLAMA_GENERATION_MODEL;
    const baseUrl = read(env, "GENERATION_HOST") ?? read(env, "OLLAMA_HOST");
    const think = parseThink(read(env, "GENERATION_THINK"));

    generation = {
      provider: "ollama",
      model,
      ...(baseUrl !== undefined ? { baseUrl } : {}),
      timeoutMs: generationTimeoutMs,
      ...(think !== undefined ? { think } : {}),
    };
  }

  let embedding: EmbeddingModelConfig;

  if (embeddingProvider === "cloudflare") {
    const rawModel = read(env, "EMBEDDING_MODEL");
    const accountId = read(env, "CLOUDFLARE_ACCOUNT_ID");
    const apiToken = read(env, "CLOUDFLARE_API_TOKEN");

    if (rawModel !== undefined && !rawModel.startsWith("@cf/")) {
      problems.push(
        `EMBEDDING_MODEL: must start with "@cf/" when EMBEDDING_PROVIDER=cloudflare (for example "@cf/baai/bge-m3"); received "${rawModel}".`,
      );
    }

    if (!accountId) {
      problems.push(
        "CLOUDFLARE_ACCOUNT_ID: must be set when EMBEDDING_PROVIDER=cloudflare.",
      );
    }

    if (!apiToken) {
      problems.push(
        "CLOUDFLARE_API_TOKEN: must be set when EMBEDDING_PROVIDER=cloudflare (Workers AI permission).",
      );
    }

    embedding = {
      provider: "cloudflare",
      model: rawModel ?? DEFAULT_CLOUDFLARE_EMBEDDING_MODEL,
      dimensions,
      accountId: accountId ?? "",
      apiToken: apiToken ?? "",
      baseUrl: `https://api.cloudflare.com/client/v4/accounts/${accountId ?? ""}/ai/v1`,
      timeoutMs: embeddingTimeoutMs,
    };
  } else {
    const model =
      read(env, "EMBEDDING_MODEL") ?? DEFAULT_OLLAMA_EMBEDDING_MODEL;
    const baseUrl =
      read(env, "EMBEDDING_BASE_URL") ?? read(env, "OLLAMA_HOST");

    embedding = {
      provider: "ollama",
      model,
      dimensions,
      ...(baseUrl !== undefined ? { baseUrl } : {}),
      timeoutMs: embeddingTimeoutMs,
    };
  }

  if (read(env, "VERCEL") === "1") {
    if (generation.provider === "ollama") {
      problems.push(
        "GENERATION_PROVIDER: local Ollama is not reachable from Vercel; set GENERATION_PROVIDER=gemini.",
      );
    }

    if (embedding.provider === "ollama") {
      problems.push(
        "EMBEDDING_PROVIDER: local Ollama is not reachable from Vercel; set EMBEDDING_PROVIDER=cloudflare.",
      );
    }
  }

  if (problems.length > 0) {
    throw new ModelConfigError(problems);
  }

  return { generation, embedding };
}
