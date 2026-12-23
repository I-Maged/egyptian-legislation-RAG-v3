"use client";

import Link from "next/link";

import type {
  Citation,
  Message,
  MessageFeedbackType,
} from "@/app/types/types";
import { formatCitation } from "@/lib/utils/format-citation";

import { FeedbackControls } from "./feedback-controls";
import { MessageContent } from "./chat-message-content";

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

export function MessageList({
  messages,
  loading,
  onCitationClick,
  onFeedbackChange,
}: {
  messages: Message[];
  loading: boolean;
  onCitationClick: (citation: Citation) => void;
  onFeedbackChange: (
    messageId: string,
    feedback: MessageFeedbackType | null,
  ) => void;
}) {
  return (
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
              onCitationClick={onCitationClick}
            />
            {message.role === "assistant" && message.persistedId && (
              <FeedbackControls
                messageId={message.persistedId}
                feedback={message.feedback ?? null}
                onChange={(value) => onFeedbackChange(message.id, value)}
              />
            )}
            <DegradedNotice message={message} />
            {message.role === "assistant" && message.guest && (
              <p className="guest-prompt">
                <Link href="/sign-in">سجّل حسابك لتكمل</Link>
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
  );
}
