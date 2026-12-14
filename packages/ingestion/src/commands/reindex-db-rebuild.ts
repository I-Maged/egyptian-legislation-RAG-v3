import { prisma } from "@egyptian-law/db";

import { runReindexDb } from "./reindex-db";

/**
 * Explicit maintenance command for a full destructive corpus rebuild.
 *
 * This is deliberately NOT part of `reindex:db`. It removes every corpus row
 * before reloading, so it refuses to run while any saved citation exists —
 * rag_citations.chunk_id is ON DELETE RESTRICT and clearing citations would
 * break the source links on old conversations.
 */
async function main(): Promise<void> {
  try {
    const citationCount = await prisma.ragCitation.count();

    if (citationCount > 0) {
      throw new Error(
        `Refusing destructive rebuild: ${citationCount} saved citation(s) ` +
          `reference law chunks. Run reindex:db instead, which preserves ` +
          `citations and prunes only unreferenced stale rows.`,
      );
    }

    console.warn(
      "DESTRUCTIVE CORPUS REBUILD — all documents, chunks and embeddings " +
        "will be deleted and reloaded.",
    );

    await prisma.$transaction(
      async (tx) => {
        await tx.lawChunkEmbedding.deleteMany({});
        await tx.lawChunk.deleteMany({});
        await tx.lawDocument.deleteMany({});
      },
      { maxWait: 10_000, timeout: 120_000 },
    );

    const report = await runReindexDb();

    console.log("DESTRUCTIVE CORPUS REBUILD COMPLETE");
    console.log(`Documents: ${report.documentIds.length}`);
    console.log(`Chunks:    ${report.chunkIds.length}`);
    console.log(`Embedded:  ${report.embeddingChunkIds.length}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("Destructive corpus rebuild failed.");
  console.error(error);
  process.exitCode = 1;
});
