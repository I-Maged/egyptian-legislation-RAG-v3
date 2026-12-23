import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "../client";
import {
  appendMessage,
  ConversationNotFoundError,
  createConversation,
  deleteConversation,
  getConversationForUser,
  getConversationOwnership,
  getRecentConversationMessages,
  listConversations,
} from "./conversation.repository";

const suffix = Date.now().toString(36);

const testUserId = `test-conv-user-${suffix}`;
const otherUserId = `test-conv-other-${suffix}`;

async function waitFor(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

beforeAll(async () => {
  await prisma.user.createMany({
    data: [
      {
        id: testUserId,
        email: `conv-repo-test-${suffix}@example.com`,
        passwordHash: "test-hash",
        name: "Conversation Repo Test",
      },
      {
        id: otherUserId,
        email: `conv-repo-other-${suffix}@example.com`,
        passwordHash: "test-hash",
        name: "Conversation Repo Other",
      },
    ],
  });
});

afterAll(async () => {
  await prisma.user.deleteMany({
    where: { id: { in: [testUserId, otherUserId] } },
  });

  await prisma.$disconnect();
});

describe("conversation repository", () => {
  it("creates a conversation with a title", async () => {
    const conversation = await createConversation({
      userId: testUserId,
      title: "سؤال عن قانون العمل",
    });

    expect(conversation.id).toBeTruthy();
    expect(conversation.userId).toBe(testUserId);
    expect(conversation.title).toBe("سؤال عن قانون العمل");
    expect(conversation.createdAt).toBeInstanceOf(Date);
    expect(conversation.updatedAt).toBeInstanceOf(Date);
  });

  it("creates a conversation without a title (null)", async () => {
    const conversation = await createConversation({ userId: testUserId });

    expect(conversation.title).toBeNull();
  });

  it("appends USER and ASSISTANT messages in order and touches updatedAt", async () => {
    const conversation = await createConversation({ userId: testUserId });
    const initialUpdatedAt = conversation.updatedAt;

    const userMessage = await appendMessage({
      conversationId: conversation.id,
      userId: testUserId,
      role: "USER",
      content: "ما هي شروط إنهاء عقد العمل؟",
    });

    await waitFor(10);

    const assistantMessage = await appendMessage({
      conversationId: conversation.id,
      userId: testUserId,
      role: "ASSISTANT",
      content: "وفقًا للمادة [1]، يحدد القانون ذلك.",
    });

    expect(userMessage.role).toBe("USER");
    expect(userMessage.content).toBe("ما هي شروط إنهاء عقد العمل؟");
    expect(assistantMessage.role).toBe("ASSISTANT");

    const loaded = await getConversationForUser(conversation.id, testUserId);

    expect(loaded).not.toBeNull();
    expect(loaded!.messages).toHaveLength(2);
    expect(loaded!.messages[0]!.role).toBe("USER");
    expect(loaded!.messages[1]!.role).toBe("ASSISTANT");
    expect(loaded!.updatedAt.getTime()).toBeGreaterThan(
      initialUpdatedAt.getTime(),
    );
  });

  it("stores rag run metadata on assistant messages", async () => {
    const conversation = await createConversation({ userId: testUserId });

    const message = await appendMessage({
      conversationId: conversation.id,
      userId: testUserId,
      role: "ASSISTANT",
      content: "إجابة مع بيانات تشغيل.",
      ragRun: {
        model: "gemma4:cloud",
        retrievalTimeMs: 120,
        generationTimeMs: 800,
        totalTimeMs: 950,
      },
    });

    expect(message.ragRun).not.toBeNull();
    expect(message.ragRun!.model).toBe("gemma4:cloud");
    expect(message.ragRun!.retrievalTimeMs).toBe(120);
    expect(message.ragRun!.generationTimeMs).toBe(800);
    expect(message.ragRun!.totalTimeMs).toBe(950);
  });

  it("loads stored rag citations with their chunk and document", async () => {
    const documentId = `test-doc-${suffix}`;
    const chunkId = `test-chunk-${suffix}`;

    await prisma.lawDocument.create({
      data: {
        id: documentId,
        lawName: "قانون العمل",
        lawNumber: "148",
        year: "2019",
        jurisdiction: "EG",
        language: "ar",
        sourceFile: "labour.pdf",
      },
    });

    await prisma.lawChunk.create({
      data: {
        id: chunkId,
        documentId,
        articleNumber: "241",
        text: "النص القانوني.",
        textForEmbedding: "النص القانوني.",
        sourcePageStart: 10,
        sourcePageEnd: 11,
      },
    });

    try {
      const conversation = await createConversation({ userId: testUserId });

      await appendMessage({
        conversationId: conversation.id,
        userId: testUserId,
        role: "ASSISTANT",
        content: "المادة [1].",
        ragRun: {
          model: "gemma4",
          citations: [{ chunkId, rank: 1, score: 0.9 }],
        },
      });

      const loaded = await getConversationForUser(conversation.id, testUserId);

      expect(loaded?.messages[0]?.ragRun?.citations[0]).toMatchObject({
        rank: 1,
        chunkId,
        chunk: {
          articleNumber: "241",
          document: { lawName: "قانون العمل" },
        },
      });
    } finally {
      await prisma.ragCitation.deleteMany({ where: { chunkId } });
      await prisma.lawChunk.delete({ where: { id: chunkId } });
      await prisma.lawDocument.delete({ where: { id: documentId } });
    }
  });

  it("orders stored citations by rank ascending", async () => {
    const documentId = `order-doc-${suffix}`;
    const firstChunkId = `order-chunk-1-${suffix}`;
    const secondChunkId = `order-chunk-2-${suffix}`;

    await prisma.lawDocument.create({
      data: {
        id: documentId,
        lawName: "قانون العمل",
        lawNumber: "148",
        year: "2019",
        jurisdiction: "EG",
        language: "ar",
        sourceFile: "labour.pdf",
      },
    });

    await prisma.lawChunk.createMany({
      data: [
        {
          id: firstChunkId,
          documentId,
          articleNumber: "1",
          text: "المادة الأولى.",
          textForEmbedding: "المادة الأولى.",
        },
        {
          id: secondChunkId,
          documentId,
          articleNumber: "2",
          text: "المادة الثانية.",
          textForEmbedding: "المادة الثانية.",
        },
      ],
    });

    try {
      const conversation = await createConversation({ userId: testUserId });

      // Insert in reverse rank order to prove the read path does the sorting.
      await appendMessage({
        conversationId: conversation.id,
        userId: testUserId,
        role: "ASSISTANT",
        content: "المادة [1] ثم [2].",
        ragRun: {
          model: "gemma4",
          citations: [
            { chunkId: secondChunkId, rank: 2 },
            { chunkId: firstChunkId, rank: 1 },
          ],
        },
      });

      const loaded = await getConversationForUser(conversation.id, testUserId);

      expect(
        loaded?.messages[0]?.ragRun?.citations.map((citation) => citation.rank),
      ).toEqual([1, 2]);
    } finally {
      await prisma.ragCitation.deleteMany({
        where: { chunkId: { in: [firstChunkId, secondChunkId] } },
      });
      await prisma.lawChunk.deleteMany({
        where: { id: { in: [firstChunkId, secondChunkId] } },
      });
      await prisma.lawDocument.delete({ where: { id: documentId } });
    }
  });

  it("lists only the owner's conversations, newest activity first, with message counts", async () => {
    const first = await createConversation({
      userId: testUserId,
      title: "الأقدم نشاطًا",
    });

    await waitFor(10);

    const second = await createConversation({
      userId: testUserId,
      title: "الأحدث نشاطًا",
    });

    await appendMessage({
      conversationId: first.id,
      userId: testUserId,
      role: "USER",
      content: "رسالة تجعل الأول الأحدث",
    });

    await appendMessage({
      conversationId: first.id,
      userId: testUserId,
      role: "ASSISTANT",
      content: "رد",
    });

    await createConversation({ userId: otherUserId, title: "محادثة مستخدم آخر" });

    const conversations = await listConversations(testUserId);

    const ids = conversations.map((conversation) => conversation.id);

    expect(ids).toContain(first.id);
    expect(ids).toContain(second.id);
    expect(ids.indexOf(first.id)).toBeLessThan(ids.indexOf(second.id));

    const firstEntry = conversations.find(
      (conversation) => conversation.id === first.id,
    );

    expect(firstEntry!._count.messages).toBe(2);

    const other = await listConversations(otherUserId);

    expect(other).toHaveLength(1);
    expect(other[0]!.title).toBe("محادثة مستخدم آخر");
  });

  it("getConversationForUser enforces ownership", async () => {
    const conversation = await createConversation({
      userId: testUserId,
      title: "خاصة",
    });

    const owned = await getConversationForUser(conversation.id, testUserId);
    expect(owned).not.toBeNull();
    expect(owned!.id).toBe(conversation.id);

    const foreign = await getConversationForUser(conversation.id, otherUserId);
    expect(foreign).toBeNull();

    const missing = await getConversationForUser("does-not-exist", testUserId);
    expect(missing).toBeNull();
  });

  it("getConversationOwnership checks ownership without loading messages", async () => {
    const conversation = await createConversation({
      userId: testUserId,
      title: "ملكية",
    });

    await appendMessage({
      conversationId: conversation.id,
      userId: testUserId,
      role: "USER",
      content: "رسالة لا يجب تحميلها",
    });

    const owned = await getConversationOwnership(conversation.id, testUserId);

    expect(owned).toEqual({ id: conversation.id, userId: testUserId });

    const foreign = await getConversationOwnership(conversation.id, otherUserId);

    expect(foreign).toBeNull();
  });

  it("isolates a conversation from another user on read, ownership and delete", async () => {
    const conversation = await createConversation({
      userId: testUserId,
      title: "خاصة",
    });

    await appendMessage({
      conversationId: conversation.id,
      userId: testUserId,
      role: "USER",
      content: "رسالة خاصة",
    });

    expect(
      await getConversationForUser(conversation.id, otherUserId),
    ).toBeNull();
    expect(
      await getConversationOwnership(conversation.id, otherUserId),
    ).toBeNull();

    const removed = await deleteConversation(conversation.id, otherUserId);

    expect(removed.count).toBe(0);

    // The foreign delete must leave the owner's conversation and message intact.
    const stillOwned = await getConversationForUser(
      conversation.id,
      testUserId,
    );

    expect(stillOwned).not.toBeNull();
    expect(stillOwned!.id).toBe(conversation.id);
    expect(stillOwned!.messages).toHaveLength(1);
  });

  it("refuses to append a message to another user's conversation", async () => {
    const conversation = await createConversation({ userId: testUserId });

    await expect(
      appendMessage({
        conversationId: conversation.id,
        userId: otherUserId,
        role: "USER",
        content: "محاولة اختراق",
      }),
    ).rejects.toBeInstanceOf(ConversationNotFoundError);

    const messages = await prisma.message.findMany({
      where: { conversationId: conversation.id },
    });

    expect(messages).toHaveLength(0);
  });

  it("loads a bounded window of recent messages for the owner only", async () => {
    const conversation = await createConversation({ userId: testUserId });

    for (let index = 1; index <= 8; index += 1) {
      await appendMessage({
        conversationId: conversation.id,
        userId: testUserId,
        role: index % 2 === 1 ? "USER" : "ASSISTANT",
        content: `رسالة-${index}`,
      });
      await waitFor(5);
    }

    const own = await getRecentConversationMessages(
      conversation.id,
      testUserId,
    );
    const foreign = await getRecentConversationMessages(
      conversation.id,
      otherUserId,
    );

    expect(own.map((message) => message.content)).toEqual([
      "رسالة-3",
      "رسالة-4",
      "رسالة-5",
      "رسالة-6",
      "رسالة-7",
      "رسالة-8",
    ]);
    expect(own.map((message) => message.role)).toEqual([
      "USER",
      "ASSISTANT",
      "USER",
      "ASSISTANT",
      "USER",
      "ASSISTANT",
    ]);
    expect(foreign).toEqual([]);
    await expect(
      getRecentConversationMessages(conversation.id, testUserId, 0),
    ).rejects.toThrow("Invalid recent-message limit");
  });

  it("deletes a conversation and cascades to messages", async () => {
    const conversation = await createConversation({ userId: testUserId });

    await appendMessage({
      conversationId: conversation.id,
      userId: testUserId,
      role: "USER",
      content: "سيتم حذفها",
    });

    const deleted = await deleteConversation(conversation.id, testUserId);

    expect(deleted.count).toBe(1);

    const loaded = await getConversationForUser(conversation.id, testUserId);
    expect(loaded).toBeNull();

    const messages = await prisma.message.findMany({
      where: { conversationId: conversation.id },
    });
    expect(messages).toHaveLength(0);
  });
});
