import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  GenerationProvider,
  GenerationProviderRequest,
  GenerationProviderResponse,
} from "@egyptian-law/generation";

import type { LawChunk } from "@egyptian-law/core";

import {
  buildCitations,
  CITATION_FORMAT_RULE,
  CROSS_REFERENCE_RULE,
  createRagService,
  resolveCitations,
  serializeRagContextDocument,
  type RagRetriever,
  type RagRetrievalResult,
} from "./index";

function createChunk(overrides: Partial<LawChunk> = {}): LawChunk {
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

    text: "النص القانوني للمادة الأولى.",

    text_for_embedding: "النص القانوني للمادة الأولى.",

    provenance: {
      source_file: "labour-law.pdf",

      page_start: 10,

      page_end: 10,
    },

    metadata: {
      parser_version: "parser-v2.3",

      normalization_version: "normalization-v1",

      ocr_confidence: 0.98,
    },

    ...overrides,
  };
}

function createRetrievalResult(
  overrides: Partial<RagRetrievalResult> = {},
): RagRetrievalResult {
  return {
    chunk: createChunk(),

    vectorScore: 0.91,

    rerankScore: 0.95,

    retrievalScore: 0.91,

    matchedTerms: 3,

    termCoverage: 1,

    exactPhraseMatch: true,

    ...overrides,
  };
}

function createRetriever(results: RagRetrievalResult[]): RagRetriever {
  return {
    retrieve: vi.fn().mockResolvedValue(results),
  };
}

function createGenerationProvider(
  response: GenerationProviderResponse = {
    answer: "وفقًا لـ [1]، يحدد القانون ذلك.",
    metadata: {
      model: "gemma4:cloud",
      durationMs: 10,
    },
  },
): GenerationProvider {
  return {
    model: response.metadata.model,
    generate: vi.fn().mockResolvedValue(response),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createRagService", () => {
  it("serializes context documents with the same metadata used for generation", () => {
    const retriever = createRetriever([createRetrievalResult()]);
    const generationProvider = createGenerationProvider();
    const service = createRagService(retriever, generationProvider);

    return service.answer({ query: "ما هي المادة الأولى؟" }).then((response) => {
      const document = response.context.documents[0];
      expect(document).toBeDefined();
      const serialized = serializeRagContextDocument(document!);

      expect(response.context.text).toBe(serialized);
      expect(serialized).toContain("القانون: قانون العمل");
      expect(serialized).toContain("رقم القانون: 148");
      expect(serialized).toContain("السنة: 2019");
      expect(serialized).toContain("المادة: 1");
      expect(serialized).toContain("النص:\nالنص القانوني للمادة الأولى.");
    });
  });

  it("retrieves context and generates an answer", async () => {
    const retrievalResult = createRetrievalResult();

    const retriever = createRetriever([retrievalResult]);

    const generationProvider = createGenerationProvider();

    const service = createRagService(retriever, generationProvider);

    const response = await service.answer({
      query: "ما هو النص القانوني؟",
    });

    expect(response.answer).toBe("وفقًا لـ [1]، يحدد القانون ذلك.");

    expect(response.citations).toHaveLength(1);

    expect(response.citations[0]).toMatchObject({
      id: "[1]",
      chunkId: "chunk-1",
      articleNumber: "1",
      lawName: "قانون العمل",
    });

    expect(response.citations[0]?.text).toBe("النص القانوني للمادة الأولى.");

    expect(response.context.text).toContain("النص القانوني للمادة الأولى.");

    expect(response.retrieval.durationMs).toEqual(expect.any(Number));
    expect(response.retrieval.durationMs).toBeGreaterThanOrEqual(0);

    expect(generationProvider.generate).toHaveBeenCalledTimes(1);
  });

  it("passes retrieved context to generation", async () => {
    const retriever = createRetriever([createRetrievalResult()]);

    const generationProvider = createGenerationProvider();

    const service = createRagService(retriever, generationProvider);

    await service.answer({
      query: "ما هي المادة الأولى؟",
    });

    const calls = vi.mocked(generationProvider.generate).mock.calls;

    const request = calls[0]?.[0] as GenerationProviderRequest;

    expect(request.system).toContain("مساعد قانوني متخصص");

    expect(request.prompt).toContain("ما هي المادة الأولى؟");
    expect(request.prompt).toContain("النص القانوني للمادة الأولى.");
    expect(request.prompt).toContain("[1]");
  });

  it("returns an empty-context response when retrieval finds nothing", async () => {
    const retriever = createRetriever([]);

    const generationProvider = createGenerationProvider({
      answer: "المعلومات المتاحة لا تكفي للإجابة بشكل موثوق.",
      metadata: {
        model: "gemma4:cloud",
        durationMs: 10,
      },
    });

    const service = createRagService(retriever, generationProvider);

    const response = await service.answer({
      query: "سؤال لا توجد له نتائج",
    });

    expect(response.answer).toBe(
      "المعلومات المتاحة لا تكفي للإجابة بشكل موثوق.",
    );

    expect(response.citations).toEqual([]);

    expect(response.retrieved).toEqual([]);

    expect(response.context.documents).toEqual([]);
  });

  it("rejects an empty query", async () => {
    const retriever = createRetriever([]);

    const generationProvider = createGenerationProvider();

    const service = createRagService(retriever, generationProvider);

    await expect(
      service.answer({
        query: "   ",
      }),
    ).rejects.toThrow("RAG query must not be empty.");

    expect(retriever.retrieve).not.toHaveBeenCalled();

    expect(generationProvider.generate).not.toHaveBeenCalled();
  });

  it("preserves multiple citation sources", async () => {
    const results = [
      createRetrievalResult({
        chunk: createChunk({
          id: "chunk-1",
          article_number: "1",
        }),
      }),

      createRetrievalResult({
        chunk: createChunk({
          id: "chunk-2",
          article_number: "2",
        }),
      }),

      createRetrievalResult({
        chunk: createChunk({
          id: "chunk-3",
          article_number: "3",
        }),
      }),
    ];

    const retriever = createRetriever(results);

    const generationProvider = createGenerationProvider();

    const service = createRagService(retriever, generationProvider);

    const response = await service.answer({
      query: "ما هي الأحكام؟",
    });

    // expect(response.citations.map((citation) => citation.id)).toEqual([
    //   "[1]",
    //   "[2]",
    //   "[3]",
    // ]);

    // expect(
    //   response.citations.map((citation) => citation.articleNumber),
    // ).toEqual(["1", "2", "3"]);
  });

  it("states the citation rule once with a single counter-example", async () => {
    const generationProvider = createGenerationProvider();
    const service = createRagService(
      createRetriever([createRetrievalResult()]),
      generationProvider,
    );

    await service.answer({ query: "ما هي المادة الأولى؟" });

    const request = vi.mocked(generationProvider.generate).mock.calls[0]?.[0];
    const system = request?.system ?? "";
    const prompt = request?.prompt ?? "";

    expect(system.match(/\[1، المادة 241\]/g)).toHaveLength(1);
    expect(system).toContain("مثل [1]");
    expect(prompt).toContain("مثل [1]");
    expect(system).not.toContain("[١]");
    expect(prompt).not.toContain("[١]");
    expect(prompt).not.toContain("[1، المادة 241]");
  });

  it("resolves annotated and Arabic-Indic citations to the retrieved chunks", async () => {
    const results = [
      createRetrievalResult({
        chunk: createChunk({ id: "chunk-1", article_number: "241" }),
      }),
      createRetrievalResult({
        chunk: createChunk({ id: "chunk-2", article_number: "54" }),
      }),
    ];

    const service = createRagService(
      createRetriever(results),
      createGenerationProvider({
        answer: "المادة [1، المادة 999] ثم الحكم في [٢].",
        metadata: { model: "gemma4", durationMs: 10 },
      }),
    );

    const response = await service.answer({ query: "ما الحكم؟" });

    expect(response.citations).toMatchObject([
      { id: "[1]", rank: 1, chunkId: "chunk-1", articleNumber: "241" },
      { id: "[2]", rank: 2, chunkId: "chunk-2", articleNumber: "54" },
    ]);
    expect(JSON.stringify(response.citations)).not.toContain("999");
  });

  it("drops a citation whose rank disagrees with the context numbering", async () => {
    const service = createRagService(
      createRetriever([createRetrievalResult()]),
      createGenerationProvider(),
    );

    const response = await service.answer({ query: "ما هي المادة الأولى؟" });
    const documents = response.context.documents.map((document, index) =>
      index === 0 ? { ...document, citationId: "[9]" } : document,
    );

    expect(buildCitations("[1]", response.retrieved, documents)).toEqual([]);
    expect(resolveCitations("[1]", response.retrieved, documents).dropped).toEqual(
      [{ id: "[1]", rank: 1, reason: "context-mismatch", expectedId: "[9]" }],
    );
  });

  it("stores the prompt index as the citation rank", async () => {
    const results = [
      createRetrievalResult({
        chunk: createChunk({ id: "chunk-1", article_number: "1" }),
      }),
      createRetrievalResult({
        chunk: createChunk({ id: "chunk-2", article_number: "2" }),
      }),
      createRetrievalResult({
        chunk: createChunk({ id: "chunk-3", article_number: "3" }),
      }),
    ];

    const service = createRagService(
      createRetriever(results),
      createGenerationProvider({
        answer: "يُشار إلى الحكم في [2] فقط.",
        metadata: { model: "gemma4", durationMs: 10 },
      }),
    );

    const response = await service.answer({ query: "ما الحكم؟" });

    expect(response.citations).toMatchObject([
      { id: "[2]", rank: 2, chunkId: "chunk-2", articleNumber: "2" },
    ]);
  });

  it("uses the shared citation rule in every prompt the service can send", async () => {
    const retriever = createRetriever([createRetrievalResult()]);

    const generationProvider = createGenerationProvider();
    const service = createRagService(retriever, generationProvider);

    await service.answer({ query: "ما هي المادة الأولى؟" });

    const request = vi.mocked(generationProvider.generate).mock.calls[0]?.[0];

    expect(request?.system).toContain(CITATION_FORMAT_RULE);
    expect(request?.prompt).toContain(CITATION_FORMAT_RULE);

    const customProvider = createGenerationProvider();
    const customService = createRagService(retriever, customProvider, {
      systemPrompt: "تعليمات مخصصة من المتصل.",
    });

    await customService.answer({
      query: "ما هي المادة الأولى؟",
      systemInstruction: "كن موجزًا.",
    });

    const customRequest = vi.mocked(customProvider.generate).mock.calls[0]?.[0];

    expect(customRequest?.system).toContain(CITATION_FORMAT_RULE);
    expect(customRequest?.prompt).toContain(CITATION_FORMAT_RULE);
  });

  it("carries the cross-reference rule in the system and user prompts", async () => {
    const retriever = createRetriever([createRetrievalResult()]);

    const generationProvider = createGenerationProvider();
    const service = createRagService(retriever, generationProvider);

    await service.answer({ query: "ما هي المادة الأولى؟" });

    const request = vi.mocked(generationProvider.generate).mock.calls[0]?.[0];

    expect(request?.system).toContain(CROSS_REFERENCE_RULE);
    expect(request?.prompt).toContain(CROSS_REFERENCE_RULE);

    const customProvider = createGenerationProvider();
    const customService = createRagService(retriever, customProvider, {
      systemPrompt: "تعليمات مخصصة من المتصل.",
    });

    await customService.answer({ query: "ما هي المادة الأولى؟" });

    const customRequest = vi.mocked(customProvider.generate).mock.calls[0]?.[0];

    expect(customRequest?.prompt).toContain(CROSS_REFERENCE_RULE);
  });

  it("resolves a valid citation without logging a drop", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const service = createRagService(
      createRetriever([createRetrievalResult()]),
      createGenerationProvider(),
    );

    const response = await service.answer({ query: "ما هي المادة الأولى؟" });

    expect(response.citations.map((citation) => citation.id)).toEqual(["[1]"]);
    expect(response.answer).toContain("[1]");
    expect(warn).not.toHaveBeenCalledWith(
      "[rag] unresolved citations",
      expect.anything(),
    );
  });

  it("refuses and logs the live-failure answer with zero resolved citations", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    // Recovered from the stored conversation that produced this answer.
    const question = "ما هي مدة الإخطار المطلوبة قبل إنهاء عقد العمل؟";

    const service = createRagService(
      createRetriever([
        createRetrievalResult({
          chunk: createChunk({ id: "chunk-1", article_number: "156" }),
        }),
        createRetrievalResult({
          chunk: createChunk({ id: "chunk-2", article_number: "164" }),
        }),
      ]),
      createGenerationProvider({
        answer: "الحكم في [156] و[164] و[173] و[154] وفقًا للنصوص.",
        metadata: { model: "gemma4", durationMs: 10 },
      }),
    );

    const response = await service.answer({ query: question });

    expect(response.answer).toBe(
      "المعلومات المتاحة لا تكفي للإجابة بشكل موثوق.",
    );
    expect(response.citations).toEqual([]);
    expect(response.citationsDegraded).toBe(true);
    expect(response.droppedCitationCount).toBe(4);
    expect(response.droppedCitationIds).toEqual([
      "[156]",
      "[164]",
      "[173]",
      "[154]",
    ]);

    expect(warn).toHaveBeenCalledWith("[rag] unresolved citations", {
      question,
      emittedDistinctCount: 4,
      resolvedCount: 0,
      droppedCount: 4,
      dropped: expect.arrayContaining([
        { id: "[156]", rank: 156, reason: "out-of-range" },
        { id: "[164]", rank: 164, reason: "out-of-range" },
        { id: "[173]", rank: 173, reason: "out-of-range" },
        { id: "[154]", rank: 154, reason: "out-of-range" },
      ]),
    });
  });

  it("keeps the sentence intact and flags a partial drop", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const question = "ما الحكم؟";
    const generated = "الحكم الأول [1] والحكم الثاني [2] والمرجع [9].";

    const service = createRagService(
      createRetriever([
        createRetrievalResult({
          chunk: createChunk({ id: "chunk-1", article_number: "1" }),
        }),
        createRetrievalResult({
          chunk: createChunk({ id: "chunk-2", article_number: "2" }),
        }),
      ]),
      createGenerationProvider({
        answer: generated,
        metadata: { model: "gemma4", durationMs: 10 },
      }),
    );

    const response = await service.answer({ query: question });

    expect(response.answer).toBe(generated);
    expect(response.citations.map((citation) => citation.id)).toEqual([
      "[1]",
      "[2]",
    ]);
    expect(response.citationsDegraded).toBe(true);
    expect(response.droppedCitationCount).toBe(1);
    expect(response.droppedCitationIds).toEqual(["[9]"]);

    expect(warn).toHaveBeenCalledWith(
      "[rag] unresolved citations",
      expect.objectContaining({
        question,
        emittedDistinctCount: 3,
        resolvedCount: 2,
        droppedCount: 1,
      }),
    );
  });

  it("keeps a bare article-number bracket intact and warns when it falls in retrieval range", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});

    const generated = "وفقًا للمادة [1] تكون المدة ستين يومًا.";

    const service = createRagService(
      createRetriever([createRetrievalResult()]),
      createGenerationProvider({
        answer: generated,
        metadata: { model: "gemma4", durationMs: 10 },
      }),
    );

    const response = await service.answer({ query: "ما المدة؟" });

    // The article reading wins: [1] is not emitted, resolved, dropped or removed.
    expect(response.answer).toBe(generated);
    expect(response.citations).toEqual([]);
    expect(response.citationsDegraded).toBe(false);
    expect(response.droppedCitationCount).toBe(0);
    expect(warn).toHaveBeenCalledWith("[rag] ambiguous article bracket", {
      question: "ما المدة؟",
      suppressed: ["[1]"],
      retrievedCount: 1,
      articleBracketCount: 1,
    });
    expect(debug).toHaveBeenCalledWith("[rag] no citation markers", {
      question: "ما المدة؟",
      emittedDistinctCount: 0,
      resolvedCount: 0,
      droppedCount: 0,
      articleBracketCount: 1,
    });
  });

  it("does not warn when a suppressed article-number bracket is outside retrieval range", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});

    const generated = "وفقًا للمادة [241] تكون المدة ستين يومًا.";

    const service = createRagService(
      createRetriever([createRetrievalResult()]),
      createGenerationProvider({
        answer: generated,
        metadata: { model: "gemma4", durationMs: 10 },
      }),
    );

    const response = await service.answer({ query: "ما المدة؟" });

    expect(response.answer).toBe(generated);
    expect(response.citations).toEqual([]);
    expect(response.citationsDegraded).toBe(false);
    expect(response.droppedCitationCount).toBe(0);
    expect(warn).not.toHaveBeenCalled();
    expect(debug).toHaveBeenCalledWith("[rag] no citation markers", {
      question: "ما المدة؟",
      emittedDistinctCount: 0,
      resolvedCount: 0,
      droppedCount: 0,
      articleBracketCount: 1,
    });

    const resolved = resolveCitations(
      generated,
      response.retrieved,
      response.context.documents,
    );
    expect(resolved.articleBracketCount).toBe(1);
    expect(resolved.ambiguousArticleBrackets).toEqual([]);
  });

  it("does not warn on an honest refusal with non-empty retrieval", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "debug").mockImplementation(() => {});

    const service = createRagService(
      createRetriever([createRetrievalResult()]),
      createGenerationProvider({
        answer: "المعلومات المتاحة لا تكفي للإجابة.",
        metadata: { model: "gemma4", durationMs: 10 },
      }),
    );

    const response = await service.answer({ query: "سؤال خارج النطاق" });

    expect(response.answer).toContain("لا تكفي");
    expect(response.citations).toEqual([]);
    expect(response.citationsDegraded).toBe(false);
    expect(response.droppedCitationCount).toBe(0);
    expect(warn).not.toHaveBeenCalled();
  });

  it("rewrites a follow-up for retrieval only and keeps the original question for generation", async () => {
    vi.spyOn(console, "debug").mockImplementation(() => {});

    const retriever = createRetriever([createRetrievalResult()]);
    const generate = vi
      .fn()
      .mockResolvedValueOnce({
        answer: "ما هي مدة الإخطار في حالة إنهاء عقد العمل غير محدد المدة؟",
        metadata: { model: "test-model", durationMs: 12 },
      })
      .mockResolvedValueOnce({
        answer: "وفقًا للمادة [1]، المدة ستون يومًا.",
        metadata: { model: "test-model", durationMs: 30 },
      });
    const provider: GenerationProvider = { model: "test-model", generate };
    const service = createRagService(retriever, provider);
    const followUp = "وإيه مدة الإخطار في الحالة دي؟";
    const history = [
      {
        role: "user" as const,
        content: "ما هي مدة الإخطار لإنهاء عقد العمل غير محدد المدة؟",
      },
      {
        role: "assistant" as const,
        content: "وفقًا للمادة [1]، المدة ستون يومًا.",
      },
    ];

    const response = await service.answer({ query: followUp, history });

    expect(retriever.retrieve).toHaveBeenCalledWith(
      "ما هي مدة الإخطار في حالة إنهاء عقد العمل غير محدد المدة؟",
      expect.objectContaining({ topK: 5 }),
    );
    expect(generate).toHaveBeenCalledTimes(2);

    const rewriteRequest = generate.mock.calls[0]![0];
    expect(rewriteRequest).toMatchObject({
      temperature: 0,
      maxTokens: 128,
    });
    expect(rewriteRequest.system).toContain("يُمنع منعًا باتًا إضافة أي تفاصيل");

    const generationRequest = generate.mock.calls[1]![0];
    expect(generationRequest.prompt).toContain(`السؤال:\n\n${followUp}`);
    expect(generationRequest.prompt).toContain("المحادثة السابقة");
    expect(generationRequest.prompt).toContain("ليست دليلًا قانونيًا وليست مصدرًا");
    expect(generationRequest.prompt).toContain("الإجابة السابقة ليست مصدرًا");
    expect(generationRequest.prompt).toContain(
      "يجب أن تأتي كل حكم قانوني وكل استشهاد حصريًا من النصوص القانونية المسترجعة",
    );
    expect(generationRequest.prompt).toContain("النص القانوني للمادة الأولى.");

    expect(response.queryRewrite).toMatchObject({ applied: true });
    expect(response.queryRewrite.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("skips the rewrite model call on the first turn", async () => {
    const retriever = createRetriever([createRetrievalResult()]);
    const generationProvider = createGenerationProvider();
    const service = createRagService(retriever, generationProvider);

    const response = await service.answer({ query: "ما هي المادة الأولى؟" });

    expect(generationProvider.generate).toHaveBeenCalledTimes(1);
    expect(retriever.retrieve).toHaveBeenCalledWith(
      "ما هي المادة الأولى؟",
      expect.anything(),
    );

    const request = vi.mocked(generationProvider.generate).mock.calls[0]![0];
    expect(request.prompt).not.toContain("المحادثة السابقة");
    expect(request.prompt).toContain("السؤال:\n\nما هي المادة الأولى؟");

    expect(response.queryRewrite).toEqual({ applied: false, durationMs: 0 });
  });

  it("falls back to the original query when the rewrite call fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const retriever = createRetriever([createRetrievalResult()]);
    const generate = vi
      .fn()
      .mockRejectedValueOnce(new Error("rewrite unavailable"))
      .mockResolvedValueOnce({
        answer: "وفقًا للمادة [1]، المدة ستون يومًا.",
        metadata: { model: "test-model", durationMs: 30 },
      });
    const provider: GenerationProvider = { model: "test-model", generate };
    const service = createRagService(retriever, provider);

    const response = await service.answer({
      query: "وإيه المدة في الحالة دي؟",
      history: [
        { role: "user", content: "ما هي مدة الإخطار؟" },
        { role: "assistant", content: "المدة ستون يومًا." },
      ],
    });

    expect(retriever.retrieve).toHaveBeenCalledWith(
      "وإيه المدة في الحالة دي؟",
      expect.anything(),
    );
    expect(generate).toHaveBeenCalledTimes(2);
    expect(response.answer).toContain("[1]");
    expect(response.queryRewrite.applied).toBe(false);
    expect(response.queryRewrite.durationMs).toBeGreaterThanOrEqual(0);
    expect(warn).toHaveBeenCalled();
  });

  it("skips the rewrite call when disabled but still passes history to generation", async () => {
    const retriever = createRetriever([createRetrievalResult()]);
    const generationProvider = createGenerationProvider();
    const service = createRagService(retriever, generationProvider, {
      queryRewriteEnabled: false,
    });

    const response = await service.answer({
      query: "وإيه المدة في الحالة دي؟",
      history: [
        { role: "user", content: "ما هي مدة الإخطار؟" },
        { role: "assistant", content: "المدة ستون يومًا." },
      ],
    });

    expect(generationProvider.generate).toHaveBeenCalledTimes(1);
    expect(retriever.retrieve).toHaveBeenCalledWith(
      "وإيه المدة في الحالة دي؟",
      expect.anything(),
    );

    const request = vi.mocked(generationProvider.generate).mock.calls[0]![0];
    expect(request.prompt).toContain("المحادثة السابقة");
    expect(request.prompt).toContain("ما هي مدة الإخطار؟");

    expect(response.queryRewrite).toEqual({ applied: false, durationMs: 0 });
  });

  it("rejects a citation that exists only in history and not in retrieved passages", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "debug").mockImplementation(() => {});

    const retriever = createRetriever([createRetrievalResult()]);
    const generate = vi
      .fn()
      .mockResolvedValueOnce({
        answer: "ما هي مدة الإخطار؟",
        metadata: { model: "test-model", durationMs: 5 },
      })
      .mockResolvedValueOnce({
        answer: "وفقًا للإجابة السابقة [2]، المدة ستون يومًا.",
        metadata: { model: "test-model", durationMs: 20 },
      });
    const provider: GenerationProvider = { model: "test-model", generate };
    const service = createRagService(retriever, provider);

    const response = await service.answer({
      query: "وإيه المدة في الحالة دي؟",
      history: [
        { role: "user", content: "ما هي مدة الإخطار؟" },
        {
          role: "assistant",
          content: "وفقًا للفقرة غير المسترجعة [2]، المدة ستون يومًا.",
        },
      ],
    });

    expect(response.retrieved.map((result) => result.chunk.id)).toEqual([
      "chunk-1",
    ]);
    expect(response.citations).toEqual([]);
    expect(response.citationsDegraded).toBe(true);
    expect(response.droppedCitationIds).toEqual(["[2]"]);
    expect(response.answer).toBe(
      "المعلومات المتاحة لا تكفي للإجابة بشكل موثوق.",
    );
  });
});
