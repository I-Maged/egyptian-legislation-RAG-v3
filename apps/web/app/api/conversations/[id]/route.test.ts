// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/session", () => ({
  getCurrentUser: vi.fn(),
}));

vi.mock("@egyptian-law/db", () => ({
  getConversationForUser: vi.fn(),
  getConversationOwnership: vi.fn(),
  getFeedbackForMessages: vi.fn(),
  deleteConversation: vi.fn(),
}));

import { getCurrentUser } from "@/lib/auth/session";
import {
  deleteConversation,
  getConversationForUser,
  getConversationOwnership,
  getFeedbackForMessages,
} from "@egyptian-law/db";

import { DELETE, GET } from "./route";

const mockedGetCurrentUser = vi.mocked(getCurrentUser);
const mockedGetConversationForUser = vi.mocked(getConversationForUser);
const mockedGetConversationOwnership = vi.mocked(getConversationOwnership);
const mockedGetFeedbackForMessages = vi.mocked(getFeedbackForMessages);
const mockedDeleteConversation = vi.mocked(deleteConversation);

const user = { id: "user-1", email: "u@example.com", name: null, role: "USER" as const };

const conversation = {
  id: "conv-1",
  userId: "user-1",
  title: "محادثة",
  createdAt: new Date(),
  updatedAt: new Date(),
  messages: [
    {
      id: "msg-1",
      conversationId: "conv-1",
      role: "USER" as const,
      content: "سؤال",
      createdAt: new Date(),
      ragRun: null,
    },
  ],
};

function context(id: string) {
  return { params: Promise.resolve({ id }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetCurrentUser.mockResolvedValue(user);
  mockedGetFeedbackForMessages.mockResolvedValue([]);
});

describe("GET /api/conversations/[id]", () => {
  it("returns 401 when unauthenticated", async () => {
    mockedGetCurrentUser.mockResolvedValue(null);

    const response = await GET(new Request("http://localhost/x"), context("conv-1"));

    expect(response.status).toBe(401);
  });

  it("returns 404 when the conversation is missing or foreign", async () => {
    mockedGetConversationForUser.mockResolvedValue(null);

    const response = await GET(new Request("http://localhost/x"), context("nope"));

    expect(response.status).toBe(404);
    expect(mockedGetConversationForUser).toHaveBeenCalledWith("nope", "user-1");
  });

  it("returns the conversation with its ordered messages", async () => {
    mockedGetConversationForUser.mockResolvedValue(conversation);

    const response = await GET(
      new Request("http://localhost/x"),
      context("conv-1"),
    );

    expect(response.status).toBe(200);

    const data = (await response.json()) as {
      conversation: Record<string, unknown>;
    };

    expect(data.conversation.id).toBe("conv-1");
    expect((data.conversation.messages as unknown[]).length).toBe(1);
    expect(mockedGetConversationOwnership).not.toHaveBeenCalled();
  });

  it("returns stored citations with ids from the 1-based retrieval rank", async () => {
    mockedGetConversationForUser.mockResolvedValue({
      ...conversation,
      messages: [
        ...conversation.messages,
        {
          id: "msg-2",
          conversationId: "conv-1",
          role: "ASSISTANT" as const,
          content: "المادة [1، المادة 999].",
          createdAt: new Date(),
          ragRun: {
            id: "run-1",
            messageId: "msg-2",
            model: "gemma4",
            retrievalTimeMs: null,
            generationTimeMs: null,
            totalTimeMs: null,
            citationsDegraded: true,
            droppedCitationCount: 1,
            droppedCitationIds: ["[9]"],
            createdAt: new Date(),
            citations: [
              {
                id: "cit-1",
                ragRunId: "run-1",
                chunkId: "chunk-1",
                rank: 1,
                score: 0.9,
                chunk: {
                  id: "chunk-1",
                  documentId: "doc-1",
                  articleNumber: "241",
                  articleTitle: "التعريف",
                  text: "النص القانوني.",
                  textForEmbedding: "النص القانوني.",
                  sourcePageStart: 10,
                  sourcePageEnd: 11,
                  sourceOrder: null,
                  hierarchy: null,
                  parserVersion: null,
                  normalizationVersion: null,
                  ocrConfidence: null,
                  createdAt: new Date(),
                  updatedAt: new Date(),
                  document: {
                    id: "doc-1",
                    lawName: "قانون العمل",
                    lawNumber: "148",
                    year: "2019",
                    jurisdiction: "EG",
                    language: "ar",
                    sourceFile: "labour.pdf",
                    parserVersion: null,
                    normalizationVersion: null,
                    createdAt: new Date(),
                    updatedAt: new Date(),
                  },
                },
              },
              {
                id: "cit-2",
                ragRunId: "run-1",
                chunkId: "chunk-2",
                rank: null,
                score: null,
                chunk: {
                  id: "chunk-2",
                  documentId: "doc-1",
                  articleNumber: "2",
                  articleTitle: null,
                  text: "نص آخر.",
                  textForEmbedding: "نص آخر.",
                  sourcePageStart: null,
                  sourcePageEnd: null,
                  sourceOrder: null,
                  hierarchy: null,
                  parserVersion: null,
                  normalizationVersion: null,
                  ocrConfidence: null,
                  createdAt: new Date(),
                  updatedAt: new Date(),
                  document: {
                    id: "doc-1",
                    lawName: "قانون العمل",
                    lawNumber: "148",
                    year: "2019",
                    jurisdiction: "EG",
                    language: "ar",
                    sourceFile: "labour.pdf",
                    parserVersion: null,
                    normalizationVersion: null,
                    createdAt: new Date(),
                    updatedAt: new Date(),
                  },
                },
              },
            ],
          },
        },
      ],
    } as never);

    const response = await GET(
      new Request("http://localhost/x"),
      context("conv-1"),
    );

    const data = (await response.json()) as {
      conversation: {
        messages: Array<{
          citations?: Array<Record<string, unknown>>;
          citationsDegraded?: boolean;
          droppedCitationCount?: number;
          droppedCitationIds?: string[];
        }>;
      };
    };

    expect(data.conversation.messages[1]?.citations).toEqual([
      {
        id: "[1]",
        chunkId: "chunk-1",
        lawName: "قانون العمل",
        lawNumber: "148",
        year: "2019",
        articleNumber: "241",
        articleTitle: "التعريف",
        text: "النص القانوني.",
        sourceFile: "labour.pdf",
        pageStart: 10,
        pageEnd: 11,
      },
    ]);
    expect(data.conversation.messages[1]?.citationsDegraded).toBe(true);
    expect(data.conversation.messages[1]?.droppedCitationCount).toBe(1);
    expect(data.conversation.messages[1]?.droppedCitationIds).toEqual(["[9]"]);
  });
});

describe("DELETE /api/conversations/[id]", () => {
  it("returns 401 when unauthenticated", async () => {
    mockedGetCurrentUser.mockResolvedValue(null);

    const response = await DELETE(
      new Request("http://localhost/x", { method: "DELETE" }),
      context("conv-1"),
    );

    expect(response.status).toBe(401);
    expect(mockedDeleteConversation).not.toHaveBeenCalled();
  });

  it("returns 404 when the conversation is missing or foreign", async () => {
    mockedGetConversationOwnership.mockResolvedValue(null);

    const response = await DELETE(
      new Request("http://localhost/x", { method: "DELETE" }),
      context("nope"),
    );

    expect(response.status).toBe(404);
    expect(mockedGetConversationOwnership).toHaveBeenCalledWith(
      "nope",
      "user-1",
    );
    expect(mockedGetConversationForUser).not.toHaveBeenCalled();
    expect(mockedDeleteConversation).not.toHaveBeenCalled();
  });

  it("deletes an owned conversation and returns 204", async () => {
    mockedGetConversationOwnership.mockResolvedValue({
      id: "conv-1",
      userId: "user-1",
    });
    mockedDeleteConversation.mockResolvedValue({
      id: "conv-1",
      userId: "user-1",
      title: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const response = await DELETE(
      new Request("http://localhost/x", { method: "DELETE" }),
      context("conv-1"),
    );

    expect(response.status).toBe(204);
    expect(mockedGetConversationOwnership).toHaveBeenCalledWith(
      "conv-1",
      "user-1",
    );
    expect(mockedGetConversationForUser).not.toHaveBeenCalled();
    expect(mockedDeleteConversation).toHaveBeenCalledWith("conv-1");
  });
});
