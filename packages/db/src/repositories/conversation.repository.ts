import type { MessageRole } from "../../generated/prisma/client";
import { prisma } from "../client";

/** Raised when an ownership-scoped conversation write matches no row. */
export class ConversationNotFoundError extends Error {
  constructor() {
    super("Conversation not found for this user.");
    this.name = "ConversationNotFoundError";
  }
}

export interface CreateConversationInput {
  userId: string;
  title?: string | null;
}

export interface CreateRagCitationInput {
  chunkId: string;
  rank?: number | null;
  score?: number | null;
}

export interface CreateRagRunInput {
  model: string;
  retrievalTimeMs?: number | null;
  generationTimeMs?: number | null;
  totalTimeMs?: number | null;
  citations?: CreateRagCitationInput[];
  citationsDegraded?: boolean;
  droppedCitationCount?: number;
  droppedCitationIds?: string[];
}

export interface AppendMessageInput {
  conversationId: string;
  userId: string;
  role: MessageRole;
  content: string;

  ragRun?: CreateRagRunInput;
}

export async function createConversation(input: CreateConversationInput) {
  return prisma.conversation.create({
    data: {
      userId: input.userId,
      title: input.title ?? null,
    },
  });
}

export async function getConversationForUser(id: string, userId: string) {
  return prisma.conversation.findFirst({
    where: { id, userId },
    include: {
      messages: {
        orderBy: { createdAt: "asc" },
        include: {
          ragRun: {
            include: {
              citations: {
                orderBy: { rank: "asc" },
                include: { chunk: { include: { document: true } } },
              },
            },
          },
        },
      },
    },
  });
}

/**
 * Admin-only read model. The caller (admin layout) must enforce ADMIN auth;
 * this intentionally is not user-scoped and has no write counterpart.
 */
export async function getConversationForAdmin(id: string) {
  return prisma.conversation.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, name: true, email: true } },
      messages: {
        orderBy: { createdAt: "asc" },
        include: {
          ragRun: {
            include: {
              citations: {
                orderBy: { rank: "asc" },
                include: { chunk: { include: { document: true } } },
              },
            },
          },
        },
      },
    },
  });
}

/** Cheap ownership check for mutation routes — no messages or citations. */
export async function getConversationOwnership(id: string, userId: string) {
  return prisma.conversation.findFirst({
    where: { id, userId },
    select: { id: true, userId: true },
  });
}

export const RECENT_CONVERSATION_MESSAGES_LIMIT = 6;

/**
 * Bounded history read for follow-up questions. Scoped to the conversation
 * owner, returning the last completed messages in chronological order.
 */
export async function getRecentConversationMessages(
  conversationId: string,
  userId: string,
  limit: number = RECENT_CONVERSATION_MESSAGES_LIMIT,
) {
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new Error(`Invalid recent-message limit: ${limit}`);
  }

  const messages = await prisma.message.findMany({
    where: {
      conversationId,
      conversation: { userId },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    select: { role: true, content: true },
  });

  return messages.reverse();
}

export async function listConversations(userId: string) {
  return prisma.conversation.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    include: {
      _count: {
        select: { messages: true },
      },
    },
  });
}

export async function deleteConversation(id: string, userId: string) {
  return prisma.conversation.deleteMany({
    where: { id, userId },
  });
}

export async function appendMessage(input: AppendMessageInput) {
  return prisma.$transaction(async (tx) => {
    // Scope the write to the owner inside the same transaction as the message
    // insert: a foreign conversation matches nothing and aborts before any
    // message is stored.
    const updated = await tx.conversation.updateMany({
      where: { id: input.conversationId, userId: input.userId },
      data: { updatedAt: new Date() },
    });

    if (updated.count === 0) {
      throw new ConversationNotFoundError();
    }

    return tx.message.create({
      data: {
        conversationId: input.conversationId,
        role: input.role,
        content: input.content,

        ...(input.ragRun
          ? {
              ragRun: {
                create: {
                  model: input.ragRun.model,
                  retrievalTimeMs: input.ragRun.retrievalTimeMs ?? null,
                  generationTimeMs: input.ragRun.generationTimeMs ?? null,
                  totalTimeMs: input.ragRun.totalTimeMs ?? null,
                  citationsDegraded: input.ragRun.citationsDegraded ?? false,
                  droppedCitationCount: input.ragRun.droppedCitationCount ?? 0,
                  droppedCitationIds: input.ragRun.droppedCitationIds ?? [],
                  ...(input.ragRun.citations && input.ragRun.citations.length > 0
                    ? {
                        citations: {
                          create: input.ragRun.citations.map((citation) => ({
                            chunkId: citation.chunkId,
                            rank: citation.rank ?? null,
                            score: citation.score ?? null,
                          })),
                        },
                      }
                    : {}),
                },
              },
            }
          : {}),
      },
      include: { ragRun: true },
    });
  });
}
