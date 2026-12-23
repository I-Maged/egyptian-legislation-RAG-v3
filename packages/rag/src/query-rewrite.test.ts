import { afterEach, describe, expect, it, vi } from "vitest";

import type { GenerationProvider } from "@egyptian-law/generation";

import {
  buildQueryRewritePrompt,
  isQueryRewriteEnabled,
  QUERY_REWRITE_MAX_TOKENS,
  QUERY_REWRITE_SYSTEM_PROMPT,
  rewriteFollowUpQuery,
} from "./query-rewrite";
import type { RagHistoryMessage } from "./types";

const history: RagHistoryMessage[] = [
  {
    role: "user",
    content: "ما هي مدة الإخطار المطلوبة لإنهاء عقد العمل غير محدد المدة؟",
  },
  {
    role: "assistant",
    content: "وفقًا للمادة [1]، المدة ستون يومًا.",
  },
];

function provider(generate: GenerationProvider["generate"]): GenerationProvider {
  return { model: "test-model", generate };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("rewriteFollowUpQuery", () => {
  it("resolves a reference from history into a standalone retrieval query", async () => {
    const generate = vi.fn().mockResolvedValue({
      answer: "ما هي مدة الإخطار في حالة إنهاء عقد العمل غير محدد المدة؟",
      metadata: { model: "test-model", durationMs: 23 },
    });

    const result = await rewriteFollowUpQuery(
      provider(generate),
      "وإيه مدة الإخطار في الحالة دي؟",
      history,
    );

    expect(result.applied).toBe(true);
    expect(result.query).toBe(
      "ما هي مدة الإخطار في حالة إنهاء عقد العمل غير محدد المدة؟",
    );
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(generate).toHaveBeenCalledTimes(1);

    const request = generate.mock.calls[0]![0];
    expect(request.system).toBe(QUERY_REWRITE_SYSTEM_PROMPT);
    expect(request.system).toContain("إذا كان السؤال مستقلًا وواضحًا بذاته، فأعده كما هو حرفيًا");
    expect(request.system).toContain("يُمنع منعًا باتًا إضافة أي تفاصيل");
    expect(request.system).toContain("أسماء قوانين أو أرقام مواد");
    expect(request.temperature).toBe(0);
    expect(request.maxTokens).toBe(QUERY_REWRITE_MAX_TOKENS);
    expect(request.prompt).toContain("وإيه مدة الإخطار في الحالة دي؟");
    expect(request.prompt).toContain("غير محدد المدة");
  });

  it("keeps an already self-contained query unchanged when the model returns it verbatim", async () => {
    const question = "ما هي مدة الإخطار المنصوص عليها في قانون العمل؟";
    const generate = vi.fn().mockResolvedValue({
      answer: question,
      metadata: { model: "test-model", durationMs: 1 },
    });

    const result = await rewriteFollowUpQuery(
      provider(generate),
      question,
      history,
    );

    expect(result.query).toBe(question);
    expect(buildQueryRewritePrompt(question, history)).toContain(question);
  });

  it("falls back to the original query when the rewrite is empty", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const generate = vi.fn().mockResolvedValue({
      answer: "   ",
      metadata: { model: "test-model", durationMs: 1 },
    });

    const result = await rewriteFollowUpQuery(
      provider(generate),
      "الحالة دي؟",
      history,
    );

    expect(result).toMatchObject({
      applied: false,
      query: "الحالة دي؟",
    });
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(warn).toHaveBeenCalled();
  });

  it("falls back to the original query when the rewrite call fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const generate = vi.fn().mockRejectedValue(new Error("provider down"));

    const result = await rewriteFollowUpQuery(
      provider(generate),
      "وده بيحصل إمتى؟",
      history,
    );

    expect(result).toMatchObject({
      applied: false,
      query: "وده بيحصل إمتى؟",
    });
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(warn).toHaveBeenCalledWith(
      "[rag] query rewrite failed; using the original query",
      expect.objectContaining({ name: "Error" }),
    );
  });
});

describe("isQueryRewriteEnabled", () => {
  it("is enabled by default", () => {
    expect(isQueryRewriteEnabled({})).toBe(true);
    expect(isQueryRewriteEnabled({ NODE_ENV: "development" })).toBe(true);
    expect(isQueryRewriteEnabled({ RAG_QUERY_REWRITE_ENABLED: "true" })).toBe(
      true,
    );
  });

  it("can be disabled in local development", () => {
    expect(
      isQueryRewriteEnabled({
        NODE_ENV: "development",
        RAG_QUERY_REWRITE_ENABLED: "false",
      }),
    ).toBe(false);
    expect(
      isQueryRewriteEnabled({
        NODE_ENV: "test",
        RAG_QUERY_REWRITE_ENABLED: "0",
      }),
    ).toBe(false);
  });

  it("is always enabled in production regardless of the flag", () => {
    expect(
      isQueryRewriteEnabled({
        NODE_ENV: "production",
        RAG_QUERY_REWRITE_ENABLED: "false",
      }),
    ).toBe(true);
    expect(
      isQueryRewriteEnabled({
        NODE_ENV: "production",
        RAG_QUERY_REWRITE_ENABLED: "0",
      }),
    ).toBe(true);
    expect(
      isQueryRewriteEnabled({
        VERCEL: "1",
        RAG_QUERY_REWRITE_ENABLED: "false",
      }),
    ).toBe(true);
  });
});
