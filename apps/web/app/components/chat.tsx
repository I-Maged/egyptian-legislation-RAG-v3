"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  ChatRequestError,
  deriveChatTitle,
  fetchConversation,
  fetchConversations,
  sendChatMessage,
} from "@/lib/api";
import type {
  ConversationMessage,
  ConversationSummary,
} from "@/lib/api";

import type {
  Citation,
  Message,
  MessageFeedbackType,
} from "@/app/types/types";

import { MAX_CHAT_QUERY_LENGTH } from "@/lib/chat-limits";
import { buildCorpusLine, type CorpusFacts } from "@/lib/utils/corpus-line";

import { CitationModal } from "./citation-modal";
import { Composer } from "./composer";
import { MessageList } from "./message-list";
import { useNavbarAction, useSidebarHistory } from "./navbar";
import { onDrawerOpened } from "./ui-events";
import { useUser } from "./user-provider";

function toLocalMessages(messages: ConversationMessage[]): Message[] {
  return messages.map((message) => ({
    id: message.id,
    role: message.role === "USER" ? "user" : "assistant",
    content: message.content,
    persistedId: message.id,
    ...(message.role === "ASSISTANT"
      ? {
          feedback: message.myFeedback ?? null,
          ...(message.citations ? { citations: message.citations } : {}),
          citationsDegraded: message.citationsDegraded ?? false,
          droppedCitationCount: message.droppedCitationCount ?? 0,
          droppedCitationIds: message.droppedCitationIds ?? [],
        }
      : {}),
  }));
}

interface RecoveredAnswer {
  conversationId: string;
  messages: Message[];
}

const RECOVERY_CANDIDATE_LIMIT = 5;
// Stored timestamps come from the server; allow modest client/server skew.
const RECOVERY_CLOCK_TOLERANCE_MS = 60_000;

function hasVerifiedAnswer(
  messages: ConversationMessage[],
  query: string,
  boundary: number,
): boolean {
  const lastUserIndex = messages.reduce(
    (found, message, index) => (message.role === "USER" ? index : found),
    -1,
  );

  if (lastUserIndex < 0 || messages[lastUserIndex]?.content !== query) {
    return false;
  }

  return messages
    .slice(lastUserIndex + 1)
    .some(
      (message) =>
        message.role === "ASSISTANT" &&
        Date.parse(message.createdAt) >= boundary,
    );
}

/**
 * A proxy may cut the response after the server already saved the answer.
 * Reconcile with the stored conversation instead of showing a bogus error.
 */
async function recoverSavedAnswer(
  query: string,
  conversationId: string | null,
  requestStartedAt: number,
): Promise<RecoveredAnswer | null> {
  const boundary = requestStartedAt - RECOVERY_CLOCK_TOLERANCE_MS;

  if (conversationId) {
    const detail = await fetchConversation(conversationId);

    if (hasVerifiedAnswer(detail.messages, query, boundary)) {
      console.info("[chat-recovery] matched by active conversation", {
        conversationId,
      });
      return {
        conversationId,
        messages: toLocalMessages(detail.messages),
      };
    }

    console.warn("[chat-recovery] active conversation did not verify", {
      conversationId,
    });
    return null;
  }

  const conversations = await fetchConversations();
  const expectedTitle = deriveChatTitle(query);
  // Every candidate must be recent — a stale title match is not evidence of
  // a saved answer for this turn.
  const recent = conversations.filter(
    (conversation) => Date.parse(conversation.updatedAt) >= boundary,
  );
  const titleMatches = recent.filter(
    (conversation) => conversation.title === expectedTitle,
  );

  const candidates: Array<{
    conversation: ConversationSummary;
    path: "title" | "recency fallback";
  }> = [
    ...titleMatches.map((conversation) => ({
      conversation,
      path: "title" as const,
    })),
    ...recent
      .filter(
        (conversation) =>
          !titleMatches.some((match) => match.id === conversation.id),
      )
      .map((conversation) => ({
        conversation,
        path: "recency fallback" as const,
      })),
  ].slice(0, RECOVERY_CANDIDATE_LIMIT);

  for (const { conversation, path } of candidates) {
    const detail = await fetchConversation(conversation.id);

    if (!hasVerifiedAnswer(detail.messages, query, boundary)) {
      console.warn("[chat-recovery] candidate failed verification", {
        path,
        conversationId: conversation.id,
      });
      continue;
    }

    console.info(`[chat-recovery] matched by ${path}`, {
      conversationId: conversation.id,
    });

    return {
      conversationId: conversation.id,
      messages: toLocalMessages(detail.messages),
    };
  }

  console.warn("[chat-recovery] no verified saved answer", {
    title: expectedTitle,
    boundary: new Date(boundary).toISOString(),
    candidateCount: candidates.length,
  });

  return null;
}

export default function Chat({
  corpusFacts,
}: {
  corpusFacts?: CorpusFacts;
}) {
  const { user: sessionUser } = useUser();
  const corpusLine = corpusFacts ? buildCorpusLine(corpusFacts) : null;
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const chatAreaRef = useRef<HTMLElement>(null);

  const handleNewChat = useCallback(() => {
    setMessages([]);
    setConversationId(null);
    setHistoryError(null);
  }, []);

  useNavbarAction({ onClick: handleNewChat, disabled: loading });

  const handleDeleteConversation = useCallback(
    (id: string) => {
      if (id === conversationId) {
        setMessages([]);
        setConversationId(null);
      }
    },
    [conversationId],
  );

  const handleSelectConversation = useCallback(
    async (id: string) => {
      if (loading) return;

      setHistoryError(null);
      setLoading(true);

      try {
        const detail = await fetchConversation(id);

        setConversationId(detail.id);
        setMessages(toLocalMessages(detail.messages));
      } catch (error) {
        setHistoryError(
          error instanceof Error ? error.message : "تعذر تحميل المحادثة.",
        );
      } finally {
        setLoading(false);
        inputRef.current?.focus();
      }
    },
    [loading],
  );

  useSidebarHistory({
    activeId: conversationId,
    refreshKey,
    onDeleted: handleDeleteConversation,
    onSelect: handleSelectConversation,
  });

  useEffect(() => {
    if (!activeCitation) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setActiveCitation(null);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    const stopListeningForDrawer = onDrawerOpened(() => {
      setActiveCitation(null);
    });

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      stopListeningForDrawer();
    };
  }, [activeCitation]);

  // Keep the newest turn in view: the question, the typing indicator, the
  // answer (or recovered answer) and a loaded conversation all scroll down.
  const lastMessageId = messages[messages.length - 1]?.id;

  useEffect(() => {
    const area = chatAreaRef.current;
    if (!area) return;

    const reduceMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = reduceMotion ? "auto" : "smooth";

    try {
      area.scrollTo({ top: area.scrollHeight, behavior });
    } catch {
      // jsdom and older browsers do not implement Element.scrollTo.
      area.scrollTop = area.scrollHeight;
    }
  }, [lastMessageId, loading]);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const query = input.trim();
    if (!query || query.length > MAX_CHAT_QUERY_LENGTH || loading) return;

    const requestStartedAt = Date.now();

    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content: query,
    };

    setMessages((current) => [...current, userMessage]);
    setInput("");
    setLoading(true);

    try {
      const payload = await sendChatMessage(
        query,
        conversationId ?? undefined,
      );

      if (payload.conversationId) {
        if (!conversationId) {
          setRefreshKey((key) => key + 1);
        }

        setConversationId(payload.conversationId);
      }

      const assistantMessageId = payload.messageId ?? crypto.randomUUID();
      const isGuestAnswer = !payload.conversationId && !payload.messageId;

      setMessages((current) => [
        ...current,
        {
          id: assistantMessageId,
          role: "assistant",
          content: payload.answer,
          citations: payload.citations,
          citationsDegraded: payload.citationsDegraded ?? false,
          droppedCitationCount: payload.droppedCitationCount ?? 0,
          droppedCitationIds: payload.droppedCitationIds ?? [],
          persistedId: payload.messageId ?? undefined,
          feedback: null,
          ...(isGuestAnswer ? { guest: true } : {}),
        },
      ]);
    } catch (error) {
      // 4xx failures never produced a saved answer; 5xx/timeouts might have.
      // A guest response has no conversation to recover: skip the lookup so
      // it never calls fetchConversations. Signed-in first turns can still be
      // reconciled with a saved answer via the recency fallback.
      const hasRecoverableSession = Boolean(conversationId || sessionUser);

      const canHaveSavedAnswer =
        hasRecoverableSession &&
        (!(error instanceof ChatRequestError) || error.status >= 500);

      const recovered = canHaveSavedAnswer
        ? await recoverSavedAnswer(query, conversationId, requestStartedAt).catch(
            (lookupError) => {
              console.warn("[chat-recovery] lookup failed", lookupError);
              return null;
            },
          )
        : null;

      if (recovered) {
        if (!conversationId) {
          setConversationId(recovered.conversationId);
          setRefreshKey((key) => key + 1);
        }

        setMessages(recovered.messages);
      } else {
        setMessages((current) => [
          ...current,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            content:
              error instanceof Error ? error.message : "حدث خطأ غير متوقع.",
          },
        ]);
      }
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  }

  function handleFeedbackChange(
    messageId: string,
    value: MessageFeedbackType | null,
  ) {
    setMessages((current) =>
      current.map((item) =>
        item.id === messageId ? { ...item, feedback: value } : item,
      ),
    );
  }

  return (
    <div className="workspace">
      <main className="shell">
        {historyError && (
          <div className="history-error" role="alert">
            {historyError}
            <button type="button" onClick={() => setHistoryError(null)}>
              ×
            </button>
          </div>
        )}
        <section className="chat-area" ref={chatAreaRef}>
        {messages.length === 0 ? (
          <div className="welcome">
            <h1>كيف يمكنني مساعدتك؟</h1>
            <p>
              اسأل عن مادة أو حكم أو قاعدة واردة في التشريعات المصرية الموجودة
              في قاعدة المعرفة.
            </p>
            <div className="suggestions">
              <button
                onClick={() =>
                  setInput("ما هي شروط إنهاء عقد العمل وفقًا لقانون العمل؟")
                }
              >
                شروط إنهاء عقد العمل
              </button>
              <button
                onClick={() =>
                  setInput("ما الذي ينظمه قانون العمل بشأن الإجازات؟")
                }
              >
                الإجازات في قانون العمل
              </button>
              <button
                onClick={() =>
                  setInput("ما هي مدة الإخطار المطلوبة قبل إنهاء عقد العمل؟")
                }
              >
                مدة الإخطار
              </button>
            </div>
            {corpusLine && <p className="welcome-corpus">{corpusLine}</p>}
          </div>
        ) : (
          <MessageList
            messages={messages}
            loading={loading}
            onCitationClick={setActiveCitation}
            onFeedbackChange={handleFeedbackChange}
          />
        )}
      </section>

      <Composer
        input={input}
        onInputChange={setInput}
        onSubmit={submit}
        loading={loading}
        textareaRef={inputRef}
      />

      <CitationModal
        citation={activeCitation}
        onClose={() => setActiveCitation(null)}
      />
      </main>
    </div>
  );
}
