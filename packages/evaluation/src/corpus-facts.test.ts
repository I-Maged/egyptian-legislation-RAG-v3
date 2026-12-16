import { describe, expect, it } from "vitest";

import { corpusFacts } from "./corpus-facts";

describe("corpusFacts", () => {
  it("derives both headline numbers from the corrected gold drafts", () => {
    expect(corpusFacts.evaluationQuestionCount).toBe(200);
    expect(corpusFacts.verifiedCitationCount).toBe(200);
  });
});
