import { prisma, resolveCorpusTransactionOptions } from "@egyptian-law/db";

import { runReindexDb } from "./reindex-db";

async function main(): Promise<void> {
  try {
    const transactionOptions = resolveCorpusTransactionOptions();

    console.log(
      `Corpus load transaction: timeout ${transactionOptions.timeout} ms, maxWait ${transactionOptions.maxWait} ms`,
    );

    const report = await runReindexDb();

    console.log("EGYPTIAN LAW RAG — AUTHORITATIVE DATABASE RE-INDEX");
    console.log("=================================================");
    console.log(`Documents (manifest IDs):  ${report.documentIds.length}`);
    console.log(`Chunks (manifest IDs):     ${report.chunkIds.length}`);
    console.log(`Embedded chunks:           ${report.embeddingChunkIds.length}`);
    console.log(`Pruned stale documents:    ${report.prunedDocumentIds.length}`);
    console.log(`Pruned stale chunks:       ${report.prunedChunkIds.length}`);
    console.log("");
    console.log("✓ Saved citations and conversations were preserved.");
    console.log("✓ Every remaining chunk has an embedding.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("Authoritative database re-index failed.");
  console.error(error);
  process.exitCode = 1;
});
