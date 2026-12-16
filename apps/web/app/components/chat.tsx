"use client";

import Link from "next/link";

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

import { formatCitation, formatLawName } from "@/lib/utils/format-citation";
import { textDirection } from "@/lib/utils/text-direction";

import ConversationsSidebar from "./conversations-sidebar";
import { FeedbackControls } from "./feedback-controls";
import { MessageContent } from "./chat-message-content";
import { useNavbarAction, useNavbarSecondaryToggle } from "./navbar";
import { useUser } from "./user-provider";

export interface CorpusFacts {
  lawCount: number;
  indexedChunkCount: number;
  evaluationQuestionCount: number;
  verifiedCitationCount: number;
}

/** Names the exact markers the server could not tie to a source, or flags a total drop. */
function DegradedNotice({ message }: { message: Message }) {
  if (!message.citationsDegraded && !(message.droppedCitationCount ?? 0)) {
    return null;
  }

  const totalDrop = (message.citations?.length ?? 0) === 0;
  const ids = message.droppedCitationIds ?? [];

  const text = totalDrop
    ? "تعذّر التحقق من مصادر الإجابة"
    : ids.length === 0
      ? "لم يتم التحقق من بعض المصادر؛ الاستشهادات المعروضة غير مكتملة."
      : ids.length === 1
        ? `لم يتم التحقق من المصدر ${ids[0]}؛ لا يوجد مرجع موثوق يقابله.`
        : `لم يتم التحقق من المصادر ${ids.join("، ")}؛ لا توجد مراجع موثوقة تقابلها.`;

  return (
    <p className="sources-degraded" role="status">
      {text}
    </p>
  );
}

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
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const handleNewChat = useCallback(() => {
    setMessages([]);
    setConversationId(null);
    setHistoryError(null);
    setSidebarOpen(false);
  }, []);

  useNavbarAction({ onClick: handleNewChat, disabled: loading });

  useNavbarSecondaryToggle({
    onClick: () => setSidebarOpen((open) => !open),
    active: sidebarOpen,
  });

  async function handleSelectConversation(id: string) {
    if (loading) return;

    setHistoryError(null);
    setLoading(true);

    try {
      const detail = await fetchConversation(id);

      setConversationId(detail.id);
      setMessages(toLocalMessages(detail.messages));
      setSidebarOpen(false);
    } catch (error) {
      setHistoryError(
        error instanceof Error ? error.message : "تعذر تحميل المحادثة.",
      );
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  }

  function handleDeleteConversation(id: string) {
    if (id === conversationId) {
      setMessages([]);
      setConversationId(null);
    }
  }

  useEffect(() => {
    if (!activeCitation) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setActiveCitation(null);
      }
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeCitation]);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const query = input.trim();
    if (!query || loading) return;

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

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  }

  const inputDirection = textDirection(input);

  return (
    <div
      className={`workspace workspace--${
        sidebarOpen ? "sidebar-open" : "sidebar-collapsed"
      }`}
    >
      <div
        className={`sidebar-wrap${
          sidebarOpen ? " sidebar-wrap--open" : ""
        }`}
      >
        <ConversationsSidebar
          activeId={conversationId}
          onSelect={(id) => void handleSelectConversation(id)}
          onDeleted={handleDeleteConversation}
          refreshKey={refreshKey}
        />
      </div>

      {sidebarOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <main className="shell">
        {historyError && (
          <div className="history-error" role="alert">
            {historyError}
            <button type="button" onClick={() => setHistoryError(null)}>
              ×
            </button>
          </div>
        )}
        <section className="chat-area">
        {messages.length === 0 ? (
          <div className="welcome">
            <div className="welcome-icon">§</div>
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
            {corpusFacts && (
              <p className="welcome-corpus">
                تغطي قاعدة المعرفة{" "}
                {corpusFacts.lawCount.toLocaleString("ar-EG")} قانونًا، و
                {corpusFacts.indexedChunkCount.toLocaleString("ar-EG")} مادة
                مفهرسة، و
                {corpusFacts.evaluationQuestionCount.toLocaleString("ar-EG")}{" "}
                سؤال تقييم، و
                {corpusFacts.verifiedCitationCount.toLocaleString("ar-EG")}{" "}
                استشهاد موثّق.
              </p>
            )}
          </div>
        ) : (
          <div className="messages">
            {messages.map((message) => (
              <article key={message.id} className={`message ${message.role}`}>
                <div className="avatar">
                  {message.role === "user" ? "أنت" : "ق"}
                </div>
                <div className="message-body">
                  <div className="message-role">
                    {message.role === "user" ? "أنت" : "المساعد القانوني"}
                  </div>
                  <MessageContent
                    content={message.content}
                    citations={message.citations}
                    onCitationClick={setActiveCitation}
                  />
                  {message.role === "assistant" && message.persistedId && (
                    <FeedbackControls
                      messageId={message.persistedId}
                      feedback={message.feedback ?? null}
                      onChange={(value) =>
                        setMessages((current) =>
                          current.map((item) =>
                            item.id === message.id
                              ? { ...item, feedback: value }
                              : item,
                          ),
                        )
                      }
                    />
                  )}
                  <DegradedNotice message={message} />
                  {message.role === "assistant" && message.guest && (
                    <p className="guest-prompt">
                      سجّل حسابك لتكمل{" "}
                      <Link href="/sign-in">تسجيل الدخول</Link>
                    </p>
                  )}
                  {message.citations && message.citations.length > 0 && (
                    <div className="sources">
                      <div className="sources-title">المصادر</div>
                      {message.citations.map((citation) => (
                        <div className="source" key={citation.id}>
                          <span className="source-id">{citation.id}</span>
                          <span>{formatCitation(citation)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            ))}
            {loading && (
              <article className="message assistant">
                <div className="avatar">ق</div>
                <div className="message-body">
                  <div className="message-role">المساعد القانوني</div>
                  <div className="typing">
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
              </article>
            )}
          </div>
        )}
      </section>

      <form className="composer-wrap" onSubmit={submit}>
        <div className="composer">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="اكتب سؤالك القانوني..."
            rows={1}
            disabled={loading}
            aria-label="السؤال القانوني"
            dir={inputDirection}
            style={{ direction: inputDirection }}
          />
          <button
            type="submit"
            className="send"
            disabled={loading || !input.trim()}
            aria-label="إرسال"
          >
            ↑
          </button>
        </div>
        <div className="disclaimer">
          الإجابة تجريبية وليست استشارة قانونية ملزمة.
        </div>
      </form>

      {activeCitation && (
        <div
          className="citation-overlay"
          onClick={() => setActiveCitation(null)}
        >
          <div
            className="citation-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`المصدر ${activeCitation.id}`}
            onClick={(event) => event.stopPropagation()}
          >
            <header className="citation-modal-header">
              <div className="citation-modal-title">
                <span className="source-id">{activeCitation.id}</span>
                <span>{formatCitation(activeCitation)}</span>
              </div>
              <button
                type="button"
                className="citation-modal-close"
                onClick={() => setActiveCitation(null)}
                aria-label="إغلاق"
              >
                ×
              </button>
            </header>
            <dl className="citation-meta">
              <div>
                <dt>القانون</dt>
                <dd>{formatLawName(activeCitation)}</dd>
              </div>
              {activeCitation.articleTitle && (
                <div>
                  <dt>عنوان المادة</dt>
                  <dd>{activeCitation.articleTitle}</dd>
                </div>
              )}
              {(activeCitation.pageStart !== null ||
                activeCitation.pageEnd !== null) && (
                <div>
                  <dt>الصفحات</dt>
                  <dd>
                    {activeCitation.pageEnd === null ||
                    activeCitation.pageEnd === activeCitation.pageStart
                      ? `${activeCitation.pageStart}`
                      : `${activeCitation.pageStart}-${activeCitation.pageEnd}`}
                  </dd>
                </div>
              )}
              <div>
                <dt>الملف المصدر</dt>
                <dd>{activeCitation.sourceFile}</dd>
              </div>
            </dl>
            <div className="citation-text-title">النص القانوني</div>
            <blockquote
              className="citation-text"
              dir="rtl"
              style={{ direction: "rtl" }}
            >
              {activeCitation.text}
            </blockquote>
          </div>
        </div>
      )}
      </main>
    </div>
  );
}
