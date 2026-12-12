import { describe, expect, it } from "vitest";

import { CITATION_FORMAT_RULE } from "./citation-rule";
import { buildRagPrompt } from "./prompt";
import type { RagContext } from "./types";

const context: RagContext = {
  documents: [],
  text: "[1]\nالقانون: قانون العمل\nالمادة: 1\nالنص: نص قانوني.",
};

describe("buildRagPrompt", () => {
  it("uses the shared citation rule in both the system and user prompt", () => {
    const prompt = buildRagPrompt("ما الحكم؟", context);

    expect(prompt.system).toContain(CITATION_FORMAT_RULE);
    expect(prompt.user).toContain(CITATION_FORMAT_RULE);
  });

  it("keeps a caller-supplied instruction alongside the shared rule", () => {
    const prompt = buildRagPrompt(
      "ما الحكم؟",
      context,
      "أجب في جملة واحدة.",
    );

    expect(prompt.system).toContain("أجب في جملة واحدة.");
    expect(prompt.system).toContain(CITATION_FORMAT_RULE);
  });
});
