import { NextResponse } from "next/server";

import {
  getConversationForUser,
  getFeedbackForMessages,
  deleteConversation,
} from "@egyptian-law/db";

import type { ChatCitation } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth/session";
import { enforceRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

type StoredMessage = NonNullable<
  Awaited<ReturnType<typeof getConversationForUser>>
>["messages"][number];

function toApiCitations(message: StoredMessage): ChatCitation[] {
  return (message.ragRun?.citations ?? []).flatMap((stored) => {
    // The badge id is the stored 1-based retrieval index. Never rebuild it
    // from the answer text or from the chunk's article number.
    if (stored.rank === null || stored.rank < 1) {
      return [];
    }

    const { chunk } = stored;

    return [
      {
        id: `[${stored.rank}]`,
        chunkId: stored.chunkId,
        lawName: chunk.document.lawName,
        lawNumber: chunk.document.lawNumber,
        year: chunk.document.year,
        articleNumber: chunk.articleNumber,
        articleTitle: chunk.articleTitle,
        text: chunk.text,
        sourceFile: chunk.document.sourceFile,
        pageStart: chunk.sourcePageStart,
        pageEnd: chunk.sourcePageEnd,
      },
    ];
  });
}

export async function GET(_request: Request, context: RouteContext) {
  const user = await getCurrentUser();

  if (!user) {
    return NextResponse.json(
      { error: "يجب تسجيل الدخول." },
      { status: 401 },
    );
  }

  const limited = await enforceRateLimit("conversationRead", user.id);

  if (!limited.ok) {
    return NextResponse.json(
      { error: limited.error },
      { status: limited.status },
    );
  }

  const { id } = await context.params;

  const conversation = await getConversationForUser(id, user.id);

  if (!conversation) {
    return NextResponse.json(
      { error: "المحادثة غير موجودة." },
      { status: 404 },
    );
  }

  const feedbacks = await getFeedbackForMessages(
    conversation.messages.map((message) => message.id),
    user.id,
  );

  const feedbackByMessageId = new Map(
    feedbacks.map((feedback) => [feedback.messageId, feedback.type]),
  );

  return NextResponse.json({
    conversation: {
      id: conversation.id,
      title: conversation.title,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt,
      messages: conversation.messages.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        createdAt: message.createdAt,
        ...(message.role === "ASSISTANT"
          ? {
              myFeedback: feedbackByMessageId.get(message.id) ?? null,
              citations: toApiCitations(message),
              citationsDegraded: message.ragRun?.citationsDegraded ?? false,
              droppedCitationCount: message.ragRun?.droppedCitationCount ?? 0,
              droppedCitationIds: message.ragRun?.droppedCitationIds ?? [],
            }
          : {}),
      })),
    },
  });
}

export async function DELETE(_request: Request, context: RouteContext) {
  const user = await getCurrentUser();

  if (!user) {
    return NextResponse.json(
      { error: "يجب تسجيل الدخول." },
      { status: 401 },
    );
  }

  const { id } = await context.params;

  // One authorization decision, at the data layer: deleteMany is scoped to
  // the current user, so a missing or foreign conversation removes nothing.
  // No separate ownership pre-check — that would add a round trip and a
  // check/delete race instead of enforcing the rule where the write happens.
  const removed = await deleteConversation(id, user.id);

  if (removed.count === 0) {
    return NextResponse.json(
      { error: "المحادثة غير موجودة." },
      { status: 404 },
    );
  }

  return new Response(null, { status: 204 });
}
