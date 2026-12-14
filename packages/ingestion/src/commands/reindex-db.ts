import { resolve } from "path";
import { fileURLToPath } from "url";

import type { EmbeddingArtifact } from "@egyptian-law/core";
import {
  findCitationsByChunkIds,
  getCorpusIds,
  prisma,
  pruneStaleCorpusRows,
  upsertCorpus,
  upsertEmbeddings,
} from "@egyptian-law/db";

import {
  reindexDatabase,
  type CorpusStore,
  type ReindexReport,
} from "../corpus/authoritative-sync";

export const ROOT_DIR = resolve(
  fileURLToPath(new URL("../../../../", import.meta.url)),
);

export const CANONICAL_DIR = resolve(ROOT_DIR, "data/canonical");
export const EMBEDDINGS_DIR = resolve(
  ROOT_DIR,
  "data/embeddings/reindex-v3.3.0",
);

/** Database-backed store for the normal (non-destructive) reindex. */
export function createPrismaCorpusStore(): CorpusStore {
  return {
    getIds: getCorpusIds,
    upsertCorpus: async (corpus) => {
      await upsertCorpus(corpus);
    },
    upsertEmbeddings: async (artifact: EmbeddingArtifact) => {
      await upsertEmbeddings(artifact);
    },
    findCitationsByChunkIds,
    prune: async ({ documentIds, chunkIds }) => {
      await pruneStaleCorpusRows({ documentIds, chunkIds });
    },
  };
}

export async function runReindexDb(): Promise<ReindexReport> {
  return reindexDatabase({
    canonicalDir: CANONICAL_DIR,
    embeddingsDir: EMBEDDINGS_DIR,
    store: createPrismaCorpusStore(),
  });
}
