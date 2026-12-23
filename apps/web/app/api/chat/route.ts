import { NextResponse } from "next/server";

import * as Sentry from "@sentry/nextjs";

import type { RagResponse } from "@egyptian-law/rag";

import { getRagService } from "@egyptian-law/rag";

import {
  appendMessage,
  ConversationNotFoundError,
  createConversation,
  getConversationOwnership,
  getRecentConversationMessages,
} from "@egyptian-law/db";

import type { ChatBody } from "@/app/types/types";

import { deriveChatTitle } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth/session";
import {
  CHAT_QUERY_TOO_LONG_MESSAGE,
  MAX_CHAT_QUERY_LENGTH,
} from "@/lib/chat-limits";
import { toModelErrorResponse } from "@/lib/model-errors";
import { enforceRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

// Deployed-host execution limit only. It does not affect local dev: a dev
// tunnel/proxy can still cut the response, so the client reconciles with the
// saved message instead of losing the answer.
export const maxDuration = 300;

function buildCitationRecords(response: RagResponse) {
  // `rank` is the 1-based index used to number the prompt context in
  // RagService, so it is the only id the answer can legitimately reference.
  return response.citations.map((citation) => ({
    chunkId: citation.chunkId,
    rank: citation.rank,
    score: response.retrieved[citation.rank - 1]?.retrievalScore ?? null,
  }));
}

/** The answer payload shared by guest and signed-in responses. */
function buildChatPayload(response: RagResponse) {
  return {
    answer: response.answer,
    citations: response.citations,
    citationsDegraded: response.citationsDegraded,
    droppedCitationCount: response.droppedCitationCount,
    droppedCitationIds: response.droppedCitationIds,
    queryRewrite: response.queryRewrite,
    generation: response.generation,
  };
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();

    // Generation is the costly operation: throttle before any conversation or
    // message write and before the RAG service is called. Signed-in callers get
    // a per-user budget; everyone else gets a per-IP budget.
    const limited = await enforceRateLimit(
      user ? "chatUser" : "chatIp",
      user?.id,
    );

    if (!limited.ok) {
      return NextResponse.json(
        { error: limited.error },
        { status: limited.status },
      );
    }

    let body: ChatBody;

    try {
      body = (await request.json()) as ChatBody;
    } catch {
      return NextResponse.json(
        { error: "طلب غير صالح." },
        { status: 400 },
      );
    }

    const query = typeof body.query === "string" ? body.query.trim() : "";

    if (!query) {
      return NextResponse.json(
        {
          error: "السؤال لا يمكن أن يكون فارغًا.",
        },
        { status: 400 },
      );
    }

    if (query.length > MAX_CHAT_QUERY_LENGTH) {
      return NextResponse.json(
        { error: CHAT_QUERY_TOO_LONG_MESSAGE },
        { status: 400 },
      );
    }

    if (!user) {
      const service = getRagService();

      const response: RagResponse = await service.answer({ query });

      // No conversation, message, RAG run or citation row for a guest: there
      // is no user to own them and nothing to reconcile on a later visit.
      return NextResponse.json(buildChatPayload(response));
    }

    const requestedConversationId =
      typeof body.conversationId === "string" ? body.conversationId.trim() : "";

    let conversationId: string;
    let history: Array<{ role: "user" | "assistant"; content: string }> = [];

    if (requestedConversationId) {
      const existing = await getConversationOwnership(
        requestedConversationId,
        user.id,
      );

      if (!existing) {
        return NextResponse.json(
          { error: "المحادثة غير موجودة." },
          { status: 404 },
        );
      }

      conversationId = existing.id;

      // Load history before appending the current question, so it contains
      // only completed prior turns. The query scopes the read to the owner.
      const recentMessages = await getRecentConversationMessages(
        conversationId,
        user.id,
      );

      history = recentMessages.map((message) => ({
        role: message.role === "USER" ? "user" : "assistant",
        content: message.content,
      }));
    } else {
      const created = await createConversation({
        userId: user.id,
        title: deriveChatTitle(query),
      });

      conversationId = created.id;
    }

    await appendMessage({
      conversationId,
      userId: user.id,
      role: "USER",
      content: query,
    });

    const service = getRagService();

    const lawDocumentId =
      typeof body.lawDocumentId === "string" ? body.lawDocumentId.trim() : "";

    const startedAt = performance.now();

    const response: RagResponse = await service.answer({
      query,

      ...(history.length > 0 ? { history } : {}),

      ...(lawDocumentId
        ? {
            retrieval: {
              lawDocumentId,
            },
          }
        : {}),
    });

    const assistantMessage = await appendMessage({
      conversationId,
      userId: user.id,
      role: "ASSISTANT",
      content: response.answer,
      ragRun: {
        model: response.generation.model,
        retrievalTimeMs: Math.round(response.retrieval.durationMs),
        generationTimeMs: Math.round(response.generation.durationMs),
        totalTimeMs: Math.round(performance.now() - startedAt),
        citations: buildCitationRecords(response),
        citationsDegraded: response.citationsDegraded,
        droppedCitationCount: response.droppedCitationCount,
        droppedCitationIds: response.droppedCitationIds,
      },
    });

    return NextResponse.json({
      conversationId,
      ...buildChatPayload(response),
      messageId: assistantMessage.id,
    });
  } catch (error) {
    // The append is scoped to the session user. If the conversation was
    // deleted or reassigned after the ownership check, the transaction throws
    // ConversationNotFoundError — that is the same 404 as the pre-check.
    if (error instanceof ConversationNotFoundError) {
      return NextResponse.json(
        { error: "المحادثة غير موجودة." },
        { status: 404 },
      );
    }

    const modelError = toModelErrorResponse(error);

    if (modelError) {
      if (modelError.status >= 500) {
        console.error("/api/chat model provider error", error);

        Sentry.captureException(error, {
          tags: {
            route: "/api/chat",
            "chat.failure": "provider",
            "privacy.normalized": "1",
            "provider.status": String(modelError.status),
          },
        });
      } else {
        console.warn("/api/chat model provider error", error);
      }

      return NextResponse.json(
        { error: modelError.error },
        {
          status: modelError.status,
          ...(modelError.retryAfterSeconds !== undefined
            ? {
                headers: {
                  "Retry-After": String(modelError.retryAfterSeconds),
                },
              }
            : {}),
        },
      );
    }

    console.error("/api/chat failed", error);

    Sentry.captureException(error, {
      tags: {
        route: "/api/chat",
        "chat.failure": "internal",
        "privacy.normalized": "1",
      },
    });

    return NextResponse.json(
      { error: "حدث خطأ أثناء معالجة السؤال." },
      { status: 500 },
    );
  }
}
