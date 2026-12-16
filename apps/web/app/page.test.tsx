import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@egyptian-law/db", () => ({ getCorpusAnalytics: vi.fn() }));
vi.mock("./components/chat", () => ({
  default: ({ corpusFacts }: { corpusFacts: Record<string, number> }) => (
    <pre data-testid="chat-props">{JSON.stringify(corpusFacts)}</pre>
  ),
}));

import { getCorpusAnalytics } from "@egyptian-law/db";

import HomePage from "./page";

const mockedGetCorpusAnalytics = vi.mocked(getCorpusAnalytics);

describe("home page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedGetCorpusAnalytics.mockResolvedValue({
      lawCount: 16,
      chunkCount: 3028,
      embeddingCount: 3028,
      unembeddedChunks: 0,
      laws: [],
    });
  });

  it("passes DB counts and computed gold-dataset counts to the chat", async () => {
    render(await HomePage());

    expect(mockedGetCorpusAnalytics).toHaveBeenCalledTimes(1);

    const props = JSON.parse(
      screen.getByTestId("chat-props").textContent ?? "{}",
    ) as Record<string, number>;

    expect(props).toEqual({
      lawCount: 16,
      indexedChunkCount: 3028,
      evaluationQuestionCount: 200,
      verifiedCitationCount: 200,
    });
  });
});
