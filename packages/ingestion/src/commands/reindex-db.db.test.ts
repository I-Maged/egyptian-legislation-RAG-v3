import { randomUUID } from "node:crypto";

import { prisma } from "@egyptian-law/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runReindexDb } from "./reindex-db";

/**
 * Real-Postgres proof of the two properties an in-memory fake cannot show:
 * stable-ID idempotency against the actual tables, and the ON DELETE RESTRICT
 * behaviour of rag_citations.chunk_id. Run via `npm run test:db`.
 */
describe("reindex:db on Postgres", () => {
  beforeAll(async () => {
    // Normalise the corpus first: other suites may have left stale rows, and
    // these tests assume the manifest is already loaded.
    await runReindexDb();
  }, 180_000);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("leaves the same IDs when run twice", async () => {
    const first = await runReindexDb();
    const second = await runReindexDb();

    expect(first.documentIds).toEqual(second.documentIds);
    expect(first.chunkIds).toEqual(second.chunkIds);
    expect(first.embeddingChunkIds).toEqual(second.embeddingChunkIds);
    expect(first.embeddingChunkIds).toEqual(first.chunkIds);
    expect(first.documentIds).toHaveLength(16);
    expect(first.chunkIds).toHaveLength(802);
  }, 180_000);

  it("fails safely and changes nothing when a stale chunk is cited", async () => {
    const suffix = randomUUID().replaceAll("-", "");
    const ids = {
      user: `reindex-user-${suffix}`,
      conversation: `reindex-conversation-${suffix}`,
      message: `reindex-message-${suffix}`,
      ragRun: `reindex-rag-run-${suffix}`,
      citation: `reindex-citation-${suffix}`,
      document: `reindex-document-${suffix}`,
      chunk: `reindex-chunk-${suffix}`,
    };

    await prisma.user.create({
      data: {
        id: ids.user,
        email: `reindex-${suffix}@example.com`,
        passwordHash: "not-used",
        name: "Reindex Test",
      },
    });
    await prisma.conversation.create({
      data: { id: ids.conversation, userId: ids.user, title: "reindex test" },
    });
    await prisma.message.create({
      data: {
        id: ids.message,
        conversationId: ids.conversation,
        role: "USER",
        content: "reindex test",
      },
    });
    await prisma.ragRun.create({
      data: { id: ids.ragRun, messageId: ids.message, model: "test" },
    });
    await prisma.lawDocument.create({
      data: {
        id: ids.document,
        lawName: "reindex-test-law",
        jurisdiction: "EG",
        language: "ar",
        sourceFile: "reindex-test.pdf",
      },
    });
    await prisma.lawChunk.create({
      data: {
        id: ids.chunk,
        documentId: ids.document,
        articleNumber: "1",
        text: "stale chunk",
        textForEmbedding: "stale chunk",
      },
    });
    await prisma.ragCitation.create({
      data: {
        id: ids.citation,
        ragRunId: ids.ragRun,
        chunkId: ids.chunk,
        rank: 1,
      },
    });

    try {
      const before = {
        chunks: await prisma.lawChunk.count(),
        documents: await prisma.lawDocument.count(),
        citations: await prisma.ragCitation.count(),
      };

      await expect(runReindexDb()).rejects.toThrow(
        /Refusing to prune: 1 stale chunk\(s\) are still cited/,
      );
      await expect(runReindexDb()).rejects.toThrow(
        /document "reindex-test-law"/,
      );

      expect(
        await prisma.lawChunk.findUnique({ where: { id: ids.chunk } }),
      ).not.toBeNull();
      expect(
        await prisma.ragCitation.findUnique({ where: { id: ids.citation } }),
      ).not.toBeNull();
      expect(await prisma.lawChunk.count()).toBe(before.chunks);
      expect(await prisma.lawDocument.count()).toBe(before.documents);
      expect(await prisma.ragCitation.count()).toBe(before.citations);
    } finally {
      await prisma.ragCitation.delete({ where: { id: ids.citation } });
      await prisma.ragRun.delete({ where: { id: ids.ragRun } });
      await prisma.message.delete({ where: { id: ids.message } });
      await prisma.conversation.delete({ where: { id: ids.conversation } });
      await prisma.user.delete({ where: { id: ids.user } });
      await prisma.lawChunk.delete({ where: { id: ids.chunk } });
      await prisma.lawDocument.delete({ where: { id: ids.document } });
    }
  }, 180_000);
});
