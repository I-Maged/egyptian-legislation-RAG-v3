import { describe, expect, it } from "vitest";

import { buildCorpusLine, type CorpusFacts } from "./corpus-line";

const facts = (overrides: Partial<CorpusFacts> = {}): CorpusFacts => ({
  indexedChunkCount: 802,
  evaluationQuestionCount: 200,
  verifiedCitationCount: 200,
  ...overrides,
});

const n = (value: number) => value.toLocaleString("ar-EG");

const THREE_LAWS = "ثلاثة قوانين (العمل، والمالية العامة، والأحوال الشخصية)";

describe("buildCorpusLine", () => {
  it("uses dual, plural and counted-noun forms correctly", () => {
    expect(
      buildCorpusLine(
        facts({
          indexedChunkCount: 2,
          evaluationQuestionCount: 3,
          verifiedCitationCount: 4,
        }),
      ),
    ).toBe(
      `تغطي قاعدة المعرفة ${THREE_LAWS} و${n(2)} مادتان مفهرستان. ` +
        `ومجموعة التقييم ${n(3)} أسئلة و${n(4)} استشهادات موثّقة.`,
    );
  });

  it("names the three laws and keeps the chunk figure live", () => {
    const line = buildCorpusLine(facts());

    expect(line).toBe(
      `تغطي قاعدة المعرفة ${THREE_LAWS} و${n(802)} مادة مفهرسة. ` +
        `ومجموعة التقييم ${n(200)} سؤال و${n(200)} استشهاد موثّق.`,
    );
    expect(line).not.toContain(`${n(16)} قانونًا`);
    expect(line).not.toContain("قانونًا");
  });

  it("drops the corpus clause when there are no indexed chunks", () => {
    const line = buildCorpusLine(facts({ indexedChunkCount: 0 }));

    expect(line).toBe(`ومجموعة التقييم ${n(200)} سؤال و${n(200)} استشهاد موثّق.`);
    expect(line).not.toContain(THREE_LAWS);
  });

  it("drops the evaluation clause when both evaluation counts are zero", () => {
    const line = buildCorpusLine(
      facts({ evaluationQuestionCount: 0, verifiedCitationCount: 0 }),
    );

    expect(line).toBe(
      `تغطي قاعدة المعرفة ${THREE_LAWS} و${n(802)} مادة مفهرسة.`,
    );
  });

  it("never prints a zero value and returns null when both clauses are empty", () => {
    const partial = buildCorpusLine(facts({ verifiedCitationCount: 0 }));

    expect(partial).toContain(`${n(802)} مادة مفهرسة`);
    expect(partial).toContain(`${n(200)} سؤال`);
    expect(partial).not.toContain("قانونًا");
    expect(partial).not.toContain("استشهاد");

    expect(
      buildCorpusLine(
        facts({
          indexedChunkCount: 0,
          evaluationQuestionCount: 0,
          verifiedCitationCount: 0,
        }),
      ),
    ).toBeNull();
  });
});
