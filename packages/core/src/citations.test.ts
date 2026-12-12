import { describe, expect, it } from "vitest";

import {
  createCitationPattern,
  isArticleNumberBracket,
  matchCitations,
  normalizeCitationDigits,
} from "./citations";

describe("citations module", () => {
  it("returns a fresh RegExp so lastIndex is never shared", () => {
    const first = createCitationPattern();
    const second = createCitationPattern();

    first.lastIndex = 5;

    expect(first).not.toBe(second);
    expect(second.lastIndex).toBe(0);
    expect(first.flags).toContain("g");
  });

  it("does not truncate on repeated matching", () => {
    const answer = "[1] ثم [2] ثم [٣].";

    expect(matchCitations(answer)).toHaveLength(3);
    expect(matchCitations(answer)).toHaveLength(3);
  });

  it("normalizes Arabic-Indic digits in ids and ranks", () => {
    expect(normalizeCitationDigits("١٢٣")).toBe("123");

    expect(matchCitations("[١]")).toEqual([
      {
        index: 0,
        raw: "[١]",
        digits: "١",
        id: "[1]",
        rank: 1,
        annotation: "",
      },
    ]);
  });

  it("keeps the annotation separate from the normalized id", () => {
    expect(matchCitations("المادة [1، المادة 241]")[0]).toMatchObject({
      raw: "[1، المادة 241]",
      digits: "1",
      id: "[1]",
      rank: 1,
      annotation: "المادة 241",
    });
  });

  it("matches brackets with inner whitespace", () => {
    expect(matchCitations("الحكم في [ 1 ] ثم [ ١ ].").map((match) => match.id))
      .toEqual(["[1]", "[1]"]);
  });

  it("strips the leading separator from annotations", () => {
    expect(matchCitations("[ 1 ، المادة 241 ]")[0]?.annotation).toBe(
      "المادة 241",
    );
  });

  it("reads a bare bracket after المادة/مادة/رقم as an article number", () => {
    for (const sentence of [
      "وفقًا للمادة [97] تكون المدة ستين يومًا.",
      "مادة [12] تنص على الحكم.",
      "رقم [241] هو رقم القانون.",
    ]) {
      const match = matchCitations(sentence)[0]!;

      expect(isArticleNumberBracket(sentence, match)).toBe(true);
    }
  });

  it("lets the article reading win even when the number is a valid rank", () => {
    const sentence = "المادة [1] تنص على الحكم.";
    const match = matchCitations(sentence)[0]!;

    expect(match.rank).toBe(1);
    expect(isArticleNumberBracket(sentence, match)).toBe(true);
  });

  it("keeps an annotated bracket a citation even after المادة", () => {
    const sentence = "المادة [1، المادة 241] تنص على الحكم.";
    const match = matchCitations(sentence)[0]!;

    expect(isArticleNumberBracket(sentence, match)).toBe(false);
  });
});
