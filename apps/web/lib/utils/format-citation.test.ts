import { describe, expect, it } from "vitest";

import type { Citation } from "@/app/types/types";

import { formatCitation, formatLawName } from "./format-citation";

const citation = (overrides: Partial<Citation> = {}): Citation => ({
  id: "citation-1",
  chunkId: "chunk-1",
  lawName: "labour_law",
  lawNumber: "14",
  year: "2025",
  articleNumber: "156",
  articleTitle: null,
  text: "",
  sourceFile: "labour_law.pdf",
  pageStart: 67,
  pageEnd: 67,
  ...overrides,
});

describe("formatCitation", () => {
  it("renders a mapped Arabic law title with its number, year, article and page", () => {
    expect(formatCitation(citation())).toBe(
      "قانون العمل رقم 14 لسنة 2025 · المادة 156 · صفحة 67",
    );
  });

  it("renders a page range", () => {
    expect(formatCitation(citation({ pageStart: 10, pageEnd: 12 }))).toBe(
      "قانون العمل رقم 14 لسنة 2025 · المادة 156 · الصفحات 10-12",
    );
  });

  it("renders the Arabic title alone when lawNumber and year are null", () => {
    const withoutNumberOrYear = citation({
      lawName: "قانون العمل",
      lawNumber: null,
      year: null,
      pageStart: null,
    });

    expect(formatCitation(withoutNumberOrYear)).toBe("قانون العمل · المادة 156");
    expect(formatLawName(withoutNumberOrYear)).toBe("قانون العمل");
  });

  it("passes an unmapped lawName through unchanged", () => {
    expect(
      formatCitation(
        citation({
          lawName: "unmapped_law",
          lawNumber: null,
          year: null,
          pageStart: null,
        }),
      ),
    ).toBe("unmapped_law · المادة 156");
  });
});
