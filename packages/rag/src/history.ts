import type { RagHistoryMessage } from "./types";

export const MAX_HISTORY_TURNS = 3;
export const MAX_HISTORY_MESSAGE_CHARS = 400;
export const MAX_HISTORY_TOTAL_CHARS = 2400;
export const MAX_HISTORY_MESSAGES = MAX_HISTORY_TURNS * 2;

function truncate(value: string, maxChars: number): string {
  if (value.length <= maxChars) {
    return value;
  }

  if (maxChars <= 1) {
    return value.slice(0, maxChars);
  }

  return `${value.slice(0, maxChars - 1)}…`;
}

/**
 * Render the most recent completed turns as plain history text. Every message
 * is truncated, and the rendered block (labels and newlines included) never
 * exceeds `MAX_HISTORY_TOTAL_CHARS`; the oldest content is trimmed first.
 */
export function formatConversationHistory(
  history: RagHistoryMessage[],
): string {
  const recent = history
    .filter((message) => message.content.trim().length > 0)
    .slice(-MAX_HISTORY_MESSAGES)
    .map((message) => {
      const label = message.role === "user" ? "المستخدم" : "المساعد";
      const content = truncate(
        message.content.trim(),
        MAX_HISTORY_MESSAGE_CHARS,
      );

      return `${label}: ${content}`;
    });

  const keptNewestFirst: string[] = [];
  let used = 0;

  for (let index = recent.length - 1; index >= 0; index -= 1) {
    const entry = recent[index]!;
    const separator = keptNewestFirst.length > 0 ? 1 : 0;
    const available = MAX_HISTORY_TOTAL_CHARS - used - separator;

    if (available <= 0) {
      break;
    }

    if (entry.length <= available) {
      keptNewestFirst.push(entry);
      used += separator + entry.length;
      continue;
    }

    if (available > 1) {
      keptNewestFirst.push(truncate(entry, available));
    }

    break;
  }

  return keptNewestFirst.reverse().join("\n");
}
