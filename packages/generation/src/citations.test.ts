import { describe, expect, it } from "vitest";

import type { LawChunk } from "@egyptian-law/core";

import { buildCitations, extractCitationIds } from "./citations";

function createChunk(id: string, article: string): LawChunk {
  return {
    id,
    document_id: "doc-1",
    law_name: "قانون العمل",
    law_number: "148",
    year: "2019",
    article_number: article,
    article_title: null,
    source_order: null,
    hierarchy: [],
    text: "نص قانوني.",
    text_for_embedding: "نص قانوني.",
    provenance: {
      source_file: "labour-law.pdf",
      page_start: 5,
      page_end: 6,
    },
    metadata: {
      parser_version: "test",
      normalization_version: "test",
      ocr_confidence: 1,
    },
  };
}

describe("citations", () => {
  it("extracts unique citation IDs", () => {
    expect(extractCitationIds("النص [1] والتفصيل [2] ثم [1].")).toEqual([
      "[1]",
      "[2]",
    ]);
  });

  it("ignores malformed citation numbers", () => {
    expect(extractCitationIds("اختبار [0] [-1] [ABC] [C2] [2].")).toEqual([
      "[2]",
    ]);
  });

  it("resolves citations to supplied chunks", () => {
    const chunks = [createChunk("chunk-1", "1"), createChunk("chunk-2", "2")];

    const result = buildCitations(
      "وفقًا للمادة [1]، كما توضح المادة [2].",
      chunks,
    );

    expect(result).toEqual([
      {
        citationId: "[1]",
        chunkId: "chunk-1",
        lawName: "قانون العمل",
        lawNumber: "148",
        year: "2019",
        articleNumber: "1",
        articleTitle: null,
        sourceFile: "labour-law.pdf",
        pageStart: 5,
        pageEnd: 6,
      },
      {
        citationId: "[2]",
        chunkId: "chunk-2",
        lawName: "قانون العمل",
        lawNumber: "148",
        year: "2019",
        articleNumber: "2",
        articleTitle: null,
        sourceFile: "labour-law.pdf",
        pageStart: 5,
        pageEnd: 6,
      },
    ]);
  });

  it("does not create citations for unavailable context", () => {
    const result = buildCitations("هذه المعلومة [1] وهذه [99].", [
      createChunk("chunk-1", "1"),
    ]);

    expect(result).toHaveLength(1);
    expect(result[0]?.citationId).toBe("[1]");
  });

  it("extracts annotated and Arabic-Indic citations as bare ASCII ids", () => {
    expect(
      extractCitationIds("وفقًا لـ [1، المادة 241] ثم [٢] و[2, article 5]."),
    ).toEqual(["[1]", "[2]"]);
  });

  it("resolves an annotated bracket to the chunk, never to the annotation", () => {
    const result = buildCitations("المادة [1، المادة 999] تنص على ما يلي.", [
      createChunk("chunk-1", "241"),
    ]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      citationId: "[1]",
      chunkId: "chunk-1",
      articleNumber: "241",
    });
    expect(JSON.stringify(result)).not.toContain("999");
  });

  it("resolves the exact live annotated marker [2، المادة 97] to source 2", () => {
    const answer = "تسري أحكام القانون على هذا النمط [2، المادة 97].";
    const chunks = [
      createChunk("chunk-1", "96"),
      createChunk("chunk-2", "97"),
    ];

    expect(extractCitationIds(answer)).toEqual(["[2]"]);

    const result = buildCitations(answer, chunks);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      citationId: "[2]",
      chunkId: "chunk-2",
      articleNumber: "97",
    });
    expect(JSON.stringify(result)).not.toContain("chunk-1");
  });

  it("resolves Arabic-Indic digits", () => {
    const result = buildCitations("الحكم في المادة [١].", [
      createChunk("chunk-1", "54"),
    ]);

    expect(result.map((citation) => citation.citationId)).toEqual(["[1]"]);
    expect(result[0]?.articleNumber).toBe("54");
  });

  it("skips an out-of-range index", () => {
    expect(buildCitations("هذه المعلومة [9].", [createChunk("chunk-1", "1")])).toEqual(
      [],
    );
  });
});
