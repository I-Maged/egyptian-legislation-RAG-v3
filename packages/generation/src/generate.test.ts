import { describe, expect, it, vi } from "vitest";

import type { LawChunk } from "@egyptian-law/core";

import type { GenerationProvider } from "./provider";
import { generateAnswer, sanitizeGeneratedAnswer } from "./generate";
import { GenerationProviderResponse } from "./provider";

function createChunk(): LawChunk {
  return {
    id: "chunk-1",
    document_id: "doc-1",
    law_name: "قانون العمل",
    law_number: "148",
    year: "2019",
    article_number: "1",
    article_title: null,
    source_order: 1,
    hierarchy: [],
    text: "يحدد القانون نطاق تطبيقه.",
    text_for_embedding: "يحدد القانون نطاق تطبيقه.",
    provenance: {
      source_file: "labour-law.pdf",
      page_start: 1,
      page_end: 1,
    },
    metadata: {
      parser_version: "test",
      normalization_version: "test",
      ocr_confidence: 1,
    },
  };
}

describe("generateAnswer", () => {
  it("generates an answer and resolves citations", async () => {
    const provider: GenerationProvider = {
      model: "test-model",

      generate: vi.fn(
        async (): Promise<GenerationProviderResponse> => ({
          answer: "ينص القانون على ذلك في المادة الأولى. [1]",
          metadata: {
            model: "test-model",
            durationMs: 10,
          },
        }),
      ),
    };

    const result = await generateAnswer(provider, {
      query: "ما هو نطاق تطبيق القانون؟",
      chunks: [createChunk()],
    });

    expect(result.answer).toBe("ينص القانون على ذلك في المادة الأولى. [1]");

    expect(result.citations).toHaveLength(1);

    expect(result.citations[0]).toMatchObject({
      citationId: "[1]",
      chunkId: "chunk-1",
      articleNumber: "1",
    });

    expect(result.metadata.model).toBe("test-model");
    expect(result.metadata.contextChunkCount).toBe(1);
    expect(result.metadata.citationCount).toBe(1);
    expect(result.metadata.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("removes model-added legal disclaimer boilerplate", async () => {
    const provider: GenerationProvider = {
      model: "test-model",
      generate: vi.fn().mockResolvedValue({
        answer: "ينص القانون على ذلك في المادة الأولى. [1]\n\nيرجى العلم أن هذه الإجابة مستمدة من النصوص القانونية المقدمة ولا تمثل استشارة قانونية ملزمة.",
        metadata: { model: "test-model", durationMs: 10 },
      }),
    };

    const result = await generateAnswer(provider, {
      query: "ما هو الحكم؟",
      chunks: [createChunk()],
    });

    expect(result.answer).toBe("ينص القانون على ذلك في المادة الأولى. [1]");
    expect(result.citations).toHaveLength(1);
  });

  it("sanitizes only known trailing meta boilerplate", () => {
    expect(
      sanitizeGeneratedAnswer(
        "الإجابة القانونية [1]\n\nهذه الإجابة لا تمثل استشارة قانونية ملزمة.",
      ),
    ).toBe("الإجابة القانونية [1]");

    expect(
      sanitizeGeneratedAnswer(
        "النص القانوني ينص على الحكم المذكور [1].",
      ),
    ).toBe("النص القانوني ينص على الحكم المذكور [1].");
  });

  it("strips markdown emphasis from the returned answer without altering Arabic text", async () => {
    const rawSentence =
      "إذا أنهى صاحب العمل **العقد غير محدد المدة** لسبب غير مشروع، كان للعامل الحق في تعويض [1].";
    const expectedSentence =
      "إذا أنهى صاحب العمل العقد غير محدد المدة لسبب غير مشروع، كان للعامل الحق في تعويض [1].";

    const provider: GenerationProvider = {
      model: "test-model",
      generate: vi.fn().mockResolvedValue({
        answer: rawSentence,
        metadata: { model: "test-model", durationMs: 10 },
      }),
    };

    const result = await generateAnswer(provider, {
      query: "ما حكم إنهاء العقد غير محدد المدة؟",
      chunks: [createChunk()],
    });

    expect(result.answer).not.toContain("**");
    expect(result.answer).toBe(expectedSentence);
    expect(
      sanitizeGeneratedAnswer("* **العقد غير محدد المدة**: *تسرى* أحكام __القانون__ [1]."),
    ).toBe("* العقد غير محدد المدة: تسرى أحكام القانون [1].");
  });

  it("passes generation configuration to the provider", async () => {
    const provider: GenerationProvider = {
      model: "test-model",
      generate: vi.fn().mockResolvedValue({
        answer: "الإجابة [1]",
        metadata: {
          model: "test-model",
          durationMs: 10,
        },
      }),
    };

    await generateAnswer(provider, {
      query: "السؤال",
      chunks: [createChunk()],
      temperature: 0.1,
      maxTokens: 500,
    });

    expect(provider.generate).toHaveBeenCalledWith(
      expect.objectContaining({
        temperature: 0.1,
        maxTokens: 500,
      }),
    );
  });

  it("rejects an empty query", async () => {
    const provider: GenerationProvider = {
      model: "test-model",
      generate: vi.fn(),
    };

    await expect(
      generateAnswer(provider, {
        query: "   ",
        chunks: [createChunk()],
      }),
    ).rejects.toThrow("Generation query cannot be empty.");

    expect(provider.generate).not.toHaveBeenCalled();
  });

  it("rejects an empty context", async () => {
    const provider: GenerationProvider = {
      model: "test-model",
      generate: vi.fn(),
    };

    await expect(
      generateAnswer(provider, {
        query: "السؤال",
        chunks: [],
      }),
    ).rejects.toThrow("Generation requires at least one retrieved chunk.");

    expect(provider.generate).not.toHaveBeenCalled();
  });
});

describe("sanitizeGeneratedAnswer emphasis boundaries", () => {
  it("keeps double-underscore identifiers intact", () => {
    expect(sanitizeGeneratedAnswer("case__id__v2")).toBe("case__id__v2");
  });

  it("keeps double-asterisk identifiers intact", () => {
    expect(sanitizeGeneratedAnswer("case**id**v2")).toBe("case**id**v2");
  });

  it("strips standalone double underscores", () => {
    expect(sanitizeGeneratedAnswer("__bold__")).toBe("bold");
  });

  it("strips standalone double asterisks", () => {
    expect(sanitizeGeneratedAnswer("**bold**")).toBe("bold");
  });

  it("keeps a single underscore inside a word intact", () => {
    expect(sanitizeGeneratedAnswer("snake_case")).toBe("snake_case");
  });

  it("leaves ordinary Arabic text unchanged", () => {
    const text = "يحدد القانون نطاق تطبيقه.";

    expect(sanitizeGeneratedAnswer(text)).toBe(text);
  });
});

describe("sanitizeGeneratedAnswer leading preamble", () => {
  it.each([
    ["استنادًا", "إلى", "النصوص"],
    ["استنادا", "على", "النصوص"],
    ["بناءً", "على", "النصوص"],
    ["بناء", "إلى", "النصوص"],
    ["اعتمادًا", "على", "النصوص"],
    ["اعتمادا", "إلى", "النصوص"],
    ["وفقًا", "على", "النصوص"],
    ["وفقا", "إلى", "النصوص"],
    ["طبقًا", "على", "للنصوص"],
    ["طبقا", "إلى", "للنصوص"],
  ])("drops a standalone preamble opening with %s", (opener, preposition, noun) => {
    expect(
      sanitizeGeneratedAnswer(
        `${opener} ${preposition} ${noun} القانونية المقدمة.`,
      ),
    ).toBe("");
  });

  it("drops a preamble that uses the لام form without a preposition", () => {
    expect(
      sanitizeGeneratedAnswer("وفقًا للنصوص القانونية المقدمة."),
    ).toBe("");
  });

  it("strips an inline preamble and keeps the answer on the same line", () => {
    expect(
      sanitizeGeneratedAnswer(
        "استنادًا إلى النصوص القانونية المقدمة: تنص المادة الخامسة على أن العامل يستحق أجره [1].",
      ),
    ).toBe("تنص المادة الخامسة على أن العامل يستحق أجره [1].");
  });

  it("keeps a real answer that mentions النصوص mid-sentence", () => {
    const answer = "تسري أحكام القانون على النصوص الواردة في المادة الأولى [1].";

    expect(sanitizeGeneratedAnswer(answer)).toBe(answer);
  });

  it("removes a preamble line and leaves only the real answer", () => {
    const answer = "ينص القانون على ذلك في المادة الأولى [1].";

    expect(
      sanitizeGeneratedAnswer(
        `استنادًا إلى النصوص القانونية المقدمة.\n\n${answer}`,
      ),
    ).toBe(answer);
  });
});
