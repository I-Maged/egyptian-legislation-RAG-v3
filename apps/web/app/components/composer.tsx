"use client";

import type { FormEvent, KeyboardEvent, RefObject } from "react";

import {
  CHAT_QUERY_COUNTER_THRESHOLD,
  CHAT_QUERY_TOO_LONG_MESSAGE,
  MAX_CHAT_QUERY_LENGTH,
} from "@/lib/chat-limits";
import { textDirection } from "@/lib/utils/text-direction";

export function Composer({
  input,
  onInputChange,
  onSubmit,
  loading,
  textareaRef,
}: {
  input: string;
  onInputChange: (value: string) => void;
  onSubmit: (event?: FormEvent) => void;
  loading: boolean;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const queryLength = input.trim().length;
  const showQueryCounter = queryLength >= CHAT_QUERY_COUNTER_THRESHOLD;
  const queryTooLong = queryLength > MAX_CHAT_QUERY_LENGTH;
  const inputDirection = textDirection(input);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void onSubmit();
    }
  }

  return (
    <form className="composer-wrap" onSubmit={onSubmit}>
      <div className="composer">
        <textarea
          ref={textareaRef}
          value={input}
          onChange={(event) => onInputChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="اكتب سؤالك القانوني..."
          rows={1}
          disabled={loading}
          aria-label="السؤال القانوني"
          aria-describedby={
            showQueryCounter ? "chat-query-counter" : undefined
          }
          aria-invalid={queryTooLong || undefined}
          dir={inputDirection}
          style={{ direction: inputDirection }}
        />
        <button
          type="submit"
          className="send"
          disabled={loading || !input.trim() || queryTooLong}
          aria-label="إرسال"
        >
          ↑
        </button>
      </div>
      {showQueryCounter && (
        <div
          id="chat-query-counter"
          className={`composer-counter${queryTooLong ? " composer-counter--warning" : ""}`}
          aria-live="polite"
        >
          <span>
            {queryLength} / {MAX_CHAT_QUERY_LENGTH}
          </span>
          {queryTooLong && <span>{CHAT_QUERY_TOO_LONG_MESSAGE}</span>}
        </div>
      )}
      <div className="disclaimer">
        الإجابة تجريبية وليست استشارة قانونية ملزمة. الأسئلة تُرسَل إلى
        نموذج ذكاء اصطناعي مجاني وقد يراجعها بشر، فلا تكتب بيانات شخصية.
      </div>
    </form>
  );
}
