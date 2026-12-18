import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@egyptian-law/db", () => ({ getCorpusAnalytics: vi.fn() }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();

  return {
    ...actual,
    fetchConversations: vi.fn().mockResolvedValue([]),
    fetchConversation: vi.fn(),
    sendChatMessage: vi.fn(),
  };
});

import { getCorpusAnalytics } from "@egyptian-law/db";

import HomePage from "./page";

const mockedGetCorpusAnalytics = vi.mocked(getCorpusAnalytics);
const n = (value: number) => value.toLocaleString("ar-EG");

const THREE_LAWS = "ثلاثة قوانين (العمل، والمالية العامة، والأحوال الشخصية)";

function analytics(overrides: Record<string, unknown> = {}) {
  return {
    lawCount: 16,
    chunkCount: 802,
    embeddingCount: 450,
    unembeddedChunks: 0,
    laws: [],
    ...overrides,
  };
}

describe("home page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedGetCorpusAnalytics.mockResolvedValue(analytics());
  });

  it("renders the corpus line from DB counts and computed evaluation counts", async () => {
    render(await HomePage());

    expect(mockedGetCorpusAnalytics).toHaveBeenCalledTimes(1);

    const line = screen.getByText(/تغطي قاعدة المعرفة/);

    expect(line).toHaveTextContent(
      `تغطي قاعدة المعرفة ${THREE_LAWS} و${n(450)} مادة مفهرسة. ` +
        `ومجموعة التقييم ${n(200)} سؤال و${n(200)} استشهاد موثّق.`,
    );
    expect(line).not.toHaveTextContent(n(802));
    expect(line).not.toHaveTextContent("قانونًا");
  });

  it("reads embeddingCount, not chunkCount, for the indexed material count", async () => {
    mockedGetCorpusAnalytics.mockResolvedValue(
      analytics({ chunkCount: 802, embeddingCount: 450 }),
    );

    render(await HomePage());

    const line = screen.getByText(/تغطي قاعدة المعرفة/);

    expect(line).toHaveTextContent(`${n(450)} مادة مفهرسة`);
    expect(line).not.toHaveTextContent(n(802));
  });

  it("drops the corpus clause when there are no indexed chunks", async () => {
    mockedGetCorpusAnalytics.mockResolvedValue(
      analytics({ chunkCount: 0, embeddingCount: 0 }),
    );

    render(await HomePage());

    expect(screen.queryByText(/تغطي قاعدة المعرفة/)).not.toBeInTheDocument();
    expect(screen.getByText(/ومجموعة التقييم/)).toBeInTheDocument();
  });

  it("still renders the chat without facts when analytics throws", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    mockedGetCorpusAnalytics.mockRejectedValue(new Error("db down"));

    render(await HomePage());

    expect(screen.getByText("كيف يمكنني مساعدتك؟")).toBeInTheDocument();
    expect(
      screen.queryByText(/تغطي قاعدة المعرفة|ومجموعة التقييم/),
    ).not.toBeInTheDocument();

    consoleError.mockRestore();
  });
});
