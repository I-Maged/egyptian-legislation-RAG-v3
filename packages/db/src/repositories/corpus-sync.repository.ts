import { prisma } from "../client";

export interface CorpusIds {
  documentIds: Set<string>;
  chunkIds: Set<string>;
  embeddingChunkIds: Set<string>;
}

export interface StaleCitationRef {
  chunkId: string;
  documentId: string;
  lawName: string;
}

/** Read-only snapshot of the corpus ID sets used by the authoritative loader. */
export async function getCorpusIds(): Promise<CorpusIds> {
  const [documents, chunks, embeddings] = await Promise.all([
    prisma.lawDocument.findMany({ select: { id: true } }),
    prisma.lawChunk.findMany({ select: { id: true } }),
    prisma.lawChunkEmbedding.findMany({ select: { chunkId: true } }),
  ]);

  return {
    documentIds: new Set(documents.map((row) => row.id)),
    chunkIds: new Set(chunks.map((row) => row.id)),
    embeddingChunkIds: new Set(embeddings.map((row) => row.chunkId)),
  };
}

/** Citations that reference the given chunk IDs, with their document details. */
export async function findCitationsByChunkIds(
  chunkIds: string[],
): Promise<StaleCitationRef[]> {
  if (chunkIds.length === 0) {
    return [];
  }

  const rows = await prisma.ragCitation.findMany({
    where: { chunkId: { in: chunkIds } },
    select: {
      chunkId: true,
      chunk: {
        select: {
          documentId: true,
          document: { select: { lawName: true } },
        },
      },
    },
  });

  return rows.map((row) => ({
    chunkId: row.chunkId,
    documentId: row.chunk.documentId,
    lawName: row.chunk.document.lawName,
  }));
}

/**
 * Delete stale chunks and documents only. The caller has already preflighted
 * citations; the count check inside the transaction still guards against a
 * citation created between preflight and prune (the FK is ON DELETE RESTRICT).
 */
export async function pruneStaleCorpusRows(input: {
  documentIds: string[];
  chunkIds: string[];
}): Promise<{ chunks: number; documents: number }> {
  if (input.documentIds.length === 0 && input.chunkIds.length === 0) {
    return { chunks: 0, documents: 0 };
  }

  return prisma.$transaction(
    async (tx) => {
      if (input.chunkIds.length > 0) {
        const cited = await tx.ragCitation.count({
          where: { chunkId: { in: input.chunkIds } },
        });

        if (cited > 0) {
          throw new Error(
            `Cannot prune: ${cited} stale chunk(s) are cited by saved ` +
              `answers. No rows were deleted.`,
          );
        }
      }

      const chunks =
        input.chunkIds.length > 0
          ? await tx.lawChunk.deleteMany({
              where: { id: { in: input.chunkIds } },
            })
          : { count: 0 };

      const documents =
        input.documentIds.length > 0
          ? await tx.lawDocument.deleteMany({
              where: { id: { in: input.documentIds } },
            })
          : { count: 0 };

      return { chunks: chunks.count, documents: documents.count };
    },
    { maxWait: 10_000, timeout: 120_000 },
  );
}
