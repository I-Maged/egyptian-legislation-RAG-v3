import { getChunksByIds } from "@egyptian-law/db";

import {
  PostgresVectorRetriever,
  BaselineReranker,
} from "@egyptian-law/ingestion";

import { ModelConfigError } from "@egyptian-law/core/errors";

import {
  EMBEDDING_DIMENSIONS,
  resolveModelConfig,
  type ModelEnv,
} from "./model-config";

import {
  createEmbeddingProvider,
  createGenerationProvider,
} from "./providers";
import { isQueryRewriteEnabled } from "./query-rewrite";

import { RagService, type RagServiceOptions } from "./service";

import { DbRagRetriever } from "./retriever";

export interface RagServiceFactoryOptions extends RagServiceOptions {
  embeddingModel?: string;
  embeddingDimensions?: number;
  embeddingBaseUrl?: string;

  generationModel?: string;
  /** Generation request timeout in milliseconds. */
  generationTimeoutMs?: number;
  /** Ollama server base URL shared by embeddings + generation. */
  ollamaHost?: string;
  /** Generation-specific host override (defaults to `ollamaHost`). */
  generationHost?: string;
  /** Environment used to resolve providers. Defaults to `process.env`. */
  env?: ModelEnv;
}

let defaultRagService: RagService | undefined;

function nonEmpty(value: string | undefined): string | undefined {
  return value?.trim() ? value.trim() : undefined;
}

export function getRagService(
  options: RagServiceFactoryOptions = {},
): RagService {
  if (defaultRagService && Object.keys(options).length === 0) {
    return defaultRagService;
  }

  const env = options.env ?? process.env;

  const config = resolveModelConfig(env);

  const embeddingModelOverride = nonEmpty(options.embeddingModel);

  if (
    options.embeddingDimensions !== undefined &&
    options.embeddingDimensions !== EMBEDDING_DIMENSIONS
  ) {
    throw new ModelConfigError(
      `embeddingDimensions: must be ${EMBEDDING_DIMENSIONS} because the database column is vector(${EMBEDDING_DIMENSIONS}); received ${options.embeddingDimensions}.`,
    );
  }

  let embeddingConfig = config.embedding;

  if (embeddingConfig.provider === "cloudflare") {
    const model = embeddingModelOverride ?? embeddingConfig.model;

    if (!model.startsWith("@cf/")) {
      throw new ModelConfigError(
        `embeddingModel: must start with "@cf/" when EMBEDDING_PROVIDER=cloudflare (for example "@cf/baai/bge-m3"); received "${model}".`,
      );
    }

    embeddingConfig = { ...embeddingConfig, model };
  } else {
    const model = embeddingModelOverride ?? embeddingConfig.model;

    const baseUrl =
      nonEmpty(options.embeddingBaseUrl) ??
      (nonEmpty(env.EMBEDDING_BASE_URL) !== undefined
        ? undefined
        : nonEmpty(options.ollamaHost));

    embeddingConfig = {
      ...embeddingConfig,
      model,
      ...(baseUrl !== undefined ? { baseUrl } : {}),
    };
  }

  let generationConfig = config.generation;

  const generationModelOverride = nonEmpty(options.generationModel);

  if (generationConfig.provider === "gemini") {
    const model = generationModelOverride ?? generationConfig.model;

    if (!/^gemini/i.test(model)) {
      throw new ModelConfigError(
        `generationModel: "${model}" still looks like the local Ollama model; when GENERATION_PROVIDER=gemini set it to the Gemini model id from Google AI Studio.`,
      );
    }

    generationConfig = {
      ...generationConfig,
      model,
      ...(options.generationTimeoutMs !== undefined
        ? { timeoutMs: options.generationTimeoutMs }
        : {}),
    };
  } else {
    const model = generationModelOverride ?? generationConfig.model;

    const host =
      nonEmpty(options.generationHost) ??
      (nonEmpty(env.GENERATION_HOST) !== undefined
        ? undefined
        : nonEmpty(options.ollamaHost));

    generationConfig = {
      ...generationConfig,
      model,
      ...(host !== undefined ? { baseUrl: host } : {}),
      ...(options.generationTimeoutMs !== undefined
        ? { timeoutMs: options.generationTimeoutMs }
        : {}),
    };
  }

  const embeddingProvider = createEmbeddingProvider(embeddingConfig);

  const vectorRetriever = new PostgresVectorRetriever({
    getChunksByIds,
  });

  const ragRetriever = new DbRagRetriever(
    embeddingProvider,
    vectorRetriever,
    new BaselineReranker(),
  );

  const generator = createGenerationProvider(generationConfig);

  const queryRewriteEnabled = isQueryRewriteEnabled(
    env,
    options.queryRewriteEnabled,
  );

  const service = new RagService(ragRetriever, generator, {
    ...options,
    queryRewriteEnabled,
  });

  if (Object.keys(options).length === 0) {
    defaultRagService = service;
  }

  return service;
}
