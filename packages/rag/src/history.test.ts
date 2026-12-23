import { describe, expect, it } from "vitest";

import {
  formatConversationHistory,
  MAX_HISTORY_MESSAGE_CHARS,
  MAX_HISTORY_MESSAGES,
  MAX_HISTORY_TOTAL_CHARS,
} from "./history";
import type { RagHistoryMessage } from "./types";

function user(content: string): RagHistoryMessage {
  return { role: "user", content };
}

function assistant(content: string): RagHistoryMessage {
  return { role: "assistant", content };
}

describe("formatConversationHistory", () => {
  it("keeps only the last three turns", () => {
    const history: RagHistoryMessage[] = [];

    for (let turn = 1; turn <= 4; turn += 1) {
      history.push(user(`سؤال-${turn}`), assistant(`إجابة-${turn}`));
    }

    const formatted = formatConversationHistory(history);

    expect(MAX_HISTORY_MESSAGES).toBe(6);
    expect(formatted).not.toContain("سؤال-1");
    expect(formatted).not.toContain("إجابة-1");
    expect(formatted).toContain("المستخدم: سؤال-2");
    expect(formatted).toContain("المساعد: إجابة-2");
    expect(formatted).toContain("المستخدم: سؤال-4");
    expect(formatted).toContain("المساعد: إجابة-4");
  });

  it("truncates each message before assembling the block", () => {
    const long = "ا".repeat(MAX_HISTORY_MESSAGE_CHARS + 100);
    const formatted = formatConversationHistory([user(long)]);

    const content = formatted.replace(/^المستخدم: /, "");

    expect(content).toHaveLength(MAX_HISTORY_MESSAGE_CHARS);
    expect(content.endsWith("…")).toBe(true);
  });

  it("caps the total rendered history and drops the oldest content first", () => {
    const history: RagHistoryMessage[] = [];

    for (let turn = 1; turn <= 3; turn += 1) {
      history.push(
        user(`قديم-${turn}-${"س".repeat(MAX_HISTORY_MESSAGE_CHARS)}`),
        assistant(`جديد-${turn}-${"ج".repeat(MAX_HISTORY_MESSAGE_CHARS)}`),
      );
    }

    const formatted = formatConversationHistory(history);
    const oldestLine = formatted.split("\n")[0]!;

    expect(formatted.length).toBeLessThanOrEqual(MAX_HISTORY_TOTAL_CHARS);
    expect(formatted).toContain("جديد-3");
    expect(oldestLine).toContain("قديم-1");
    expect(oldestLine.endsWith("…")).toBe(true);
    expect(oldestLine.length).toBeLessThan(
      MAX_HISTORY_MESSAGE_CHARS + "المستخدم: ".length,
    );
  });

  it("returns an empty block when there is no usable history", () => {
    expect(formatConversationHistory([])).toBe("");
    expect(formatConversationHistory([user("   ")])).toBe("");
  });
});
