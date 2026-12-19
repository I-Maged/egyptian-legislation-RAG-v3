import type { EmbeddingProvider } from "@egyptian-law/core";
import {
  ModelConfigError,
  ProviderRateLimitError,
  ProviderRequestError,
} from "@egyptian-law/core/errors";

import { validateEmbeddingVector } from "./provider";

const DEFAULT_MODEL = "@cf/baai/bge-m3";
const DEFAULT_DIMENSIONS = 1024;
const DEFAULT_TIMEOUT_MS = 30_000;

export interface CloudflareEmbeddingProviderOptions {
  accountId: string;
  apiToken: string;
  model?: string;
  dimensions?: number;
  /** OpenAI-compatible Workers AI base URL. */
  baseUrl?: string;
  /** Fail an embedding request after this many milliseconds. */
  timeoutMs?: number;
}

interface CloudflareEmbeddingEntry {
  embedding?: unknown;
  index?: unknown;
}

interface CloudflareEmbeddingResponse {
  data?: unknown;
}

/**
 * Cloudflare Workers AI embeddings through its OpenAI-compatible endpoint.
 *
 * The default `@cf/baai/bge-m3` model is the same BAAI model and 1024
 * dimensions as the local Ollama default, but the vectors are not assumed to
 * be interchangeable; `scripts/embedding-parity.ts` measures that separately.
 */
export class CloudflareEmbeddingProvider implements EmbeddingProvider {
  readonly model: string;

  readonly dimensions: number;

  private readonly apiToken: string;

  private readonly baseUrl: string;

  private readonly timeoutMs: number;

  constructor(options: CloudflareEmbeddingProviderOptions) {
    const accountId = options.accountId.trim();
    const apiToken = options.apiToken.trim();

    if (!accountId) {
      throw new ModelConfigError(
        "CLOUDFLARE_ACCOUNT_ID must not be empty when EMBEDDING_PROVIDER=cloudflare.",
      );
    }

    if (!apiToken) {
      throw new ModelConfigError(
        "CLOUDFLARE_API_TOKEN must not be empty when EMBEDDING_PROVIDER=cloudflare.",
      );
    }

    const model = options.model?.trim() || DEFAULT_MODEL;
    const dimensions = options.dimensions ?? DEFAULT_DIMENSIONS;

    if (!Number.isInteger(dimensions) || dimensions <= 0) {
      throw new ModelConfigError(
        "Cloudflare embedding dimensions must be a positive integer.",
      );
    }

    this.model = model;
    this.dimensions = dimensions;
    this.apiToken = apiToken;

    this.baseUrl = (
      options.baseUrl?.trim() ||
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`
    ).replace(/\/+$/, "");

    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    this.timeoutMs =
      Number.isFinite(timeoutMs) && timeoutMs > 0
        ? timeoutMs
        : DEFAULT_TIMEOUT_MS;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) {
      return [];
    }

    const controller = new AbortController();

    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;

    try {
      response = await fetch(`${this.baseUrl}/embeddings`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: this.model,
          input: texts,
        }),
        cache: "no-store",
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new ProviderRequestError(
          "cloudflare",
          `Cloudflare embedding request timed out after ${this.timeoutMs}ms.`,
        );
      }

      throw new ProviderRequestError(
        "cloudflare",
        "Cloudflare embedding request failed.",
        { cause: error },
      );
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 429) {
      throw new ProviderRateLimitError("cloudflare");
    }

    if (!response.ok) {
      const body = await response.text();

      throw new ProviderRequestError(
        "cloudflare",
        `Cloudflare embedding request failed (${response.status}).`,
        { status: response.status, cause: body },
      );
    }

    const json = (await response.json()) as CloudflareEmbeddingResponse;

    if (!Array.isArray(json.data)) {
      throw new ProviderRequestError(
        "cloudflare",
        "Cloudflare embedding response does not contain a data array.",
      );
    }

    const entries = json.data as CloudflareEmbeddingEntry[];

    if (entries.length !== texts.length) {
      throw new ProviderRequestError(
        "cloudflare",
        `Cloudflare returned ${entries.length} embeddings for ${texts.length} inputs.`,
      );
    }

    const ordered = orderByIndex(entries);

    return ordered.map((entry) => {
      if (!Array.isArray(entry.embedding)) {
        throw new ProviderRequestError(
          "cloudflare",
          "Cloudflare returned an invalid embedding vector.",
        );
      }

      const vector = entry.embedding as number[];

      validateEmbeddingVector(vector, this.dimensions);

      return vector;
    });
  }
}

/**
 * OpenAI-compatible responses carry an `index` per item. Order by it when
 * every item has an integer index; otherwise keep the response order.
 */
function orderByIndex(
  entries: CloudflareEmbeddingEntry[],
): CloudflareEmbeddingEntry[] {
  const hasCompleteIndexes = entries.every(
    (entry) => typeof entry.index === "number" && Number.isInteger(entry.index),
  );

  if (!hasCompleteIndexes) {
    return entries;
  }

  return [...entries].sort(
    (left, right) => (left.index as number) - (right.index as number),
  );
}
