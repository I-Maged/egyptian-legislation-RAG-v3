import "server-only";

import {
  getRagService as createRagService,
  type RagService,
} from "@egyptian-law/rag";

let service: RagService | undefined;

/**
 * Lazily creates the singleton RAG service.
 *
 * Called per-request (first request wins), so `process.env` is read at
 * container runtime — not at `next build` time. Configure via:
 * `OLLAMA_HOST`, `EMBEDDING_BASE_URL`, `EMBEDDING_MODEL`,
 * `EMBEDDING_DIMENSIONS`, `EMBEDDING_TIMEOUT_MS`, `GENERATION_MODEL`,
 * `GENERATION_THINK`, `GENERATION_TIMEOUT_MS`, `GENERATION_PROVIDER`,
 * `GENERATION_BASE_URL`, `GEMINI_API_KEY`, `EMBEDDING_PROVIDER`,
 * `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`.
 * `RAG_QUERY_REWRITE_ENABLED=false` skips the follow-up rewrite in local
 * development only; production always enables it.
 */
export function getRagService(): RagService {
  if (service) {
    return service;
  }

  service = createRagService({
    ...(process.env.OLLAMA_HOST?.trim()
      ? { ollamaHost: process.env.OLLAMA_HOST.trim() }
      : {}),
    ...(process.env.EMBEDDING_BASE_URL?.trim()
      ? { embeddingBaseUrl: process.env.EMBEDDING_BASE_URL.trim() }
      : {}),
    ...(process.env.EMBEDDING_MODEL?.trim()
      ? { embeddingModel: process.env.EMBEDDING_MODEL.trim() }
      : {}),
    ...(process.env.GENERATION_MODEL?.trim()
      ? { generationModel: process.env.GENERATION_MODEL.trim() }
      : {}),
    ...(process.env.GENERATION_TIMEOUT_MS?.trim()
      ? {
          generationTimeoutMs: Number.parseInt(
            process.env.GENERATION_TIMEOUT_MS.trim(),
            10,
          ),
        }
      : {}),
  });

  return service;
}
