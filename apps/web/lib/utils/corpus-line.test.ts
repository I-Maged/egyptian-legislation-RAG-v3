import { describe, expect, it } from "vitest";

import { buildCorpusLine, type CorpusFacts } from "./corpus-line";

const facts = (overrides: Partial<CorpusFacts> = {}): CorpusFacts => ({
  lawCount: 16,
  indexedChunkCount: 3028,
  evaluationQuestionCount: 200,
  verifiedCitationCount: 200,
  ...overrides,
});

const n = (value: number) => value.toLocaleString("ar-EG");

describe("buildCorpusLine", () => {
  it("uses singular, dual, plural and counted-noun forms correctly", () => {
    expect(
      buildCorpusLine(
        facts({
          lawCount: 1,
          indexedChunkCount: 2,
          evaluationQuestionCount: 3,
          verifiedCitationCount: 4,
        }),
      ),
    ).toBe(
      `تغطي قاعدة المعرفة ${n(1)} قانون و${n(2)} مادتان مفهرستان. ` +
        `ومجموعة التقييم ${n(3)} أسئلة و${n(4)} استشهادات موثّقة.`,
    );

    const large = buildCorpusLine(facts());

    expect(large).toContain(`${n(16)} قانونًا`);
    expect(large).toContain(`${n(3028)} مادة مفهرسة`);
    expect(large).toContain(`${n(200)} سؤال`);
    expect(large).toContain(`${n(200)} استشهاد موثّق`);
  });

  it("drops the corpus clause when laws and chunks are both zero", () => {
    const line = buildCorpusLine(facts({ lawCount: 0, indexedChunkCount: 0 }));

    expect(line).toBe(`ومجموعة التقييم ${n(200)} سؤال و${n(200)} استشهاد موثّق.`);
  });

  it("drops the evaluation clause when both evaluation counts are zero", () => {
    const line = buildCorpusLine(
      facts({ evaluationQuestionCount: 0, verifiedCitationCount: 0 }),
    );

    expect(line).toBe(
      `تغطي قاعدة المعرفة ${n(16)} قانونًا و${n(3028)} مادة مفهرسة.`,
    );
  });

  it("never prints a zero value and returns null when both clauses are empty", () => {
    const partial = buildCorpusLine(facts({ lawCount: 0, verifiedCitationCount: 0 }));

    expect(partial).toContain(`${n(3028)} مادة مفهرسة`);
    expect(partial).toContain(`${n(200)} سؤال`);
    expect(partial).not.toContain(`${n(0)} قانون`);
    expect(partial).not.toContain(`${n(0)} استشهاد`);

    expect(
      buildCorpusLine(
        facts({
          lawCount: 0,
          indexedChunkCount: 0,
          evaluationQuestionCount: 0,
          verifiedCitationCount: 0,
        }),
      ),
    ).toBeNull();
  });
});
