import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  ragRun: {
    aggregate: vi.fn(),
    count: vi.fn(),
    groupBy: vi.fn(),
    findMany: vi.fn(),
  },
  ragCitation: {
    aggregate: vi.fn(),
    groupBy: vi.fn(),
  },
  lawChunk: {
    count: vi.fn(),
    findMany: vi.fn(),
  },
  message: {
    groupBy: vi.fn(),
  },
  conversation: {
    count: vi.fn(),
  },
  user: {
    count: vi.fn(),
  },
  feedback: {
    groupBy: vi.fn(),
    count: vi.fn(),
    findMany: vi.fn(),
  },
}));

vi.mock("../client", () => ({ prisma: prismaMock }));

import {
  getFeedbackEngagement,
  getRagPerformance,
  getRetrievalQuality,
  getUsageStats,
} from "./admin-stats.repository";

const since = new Date("2026-01-01T00:00:00.000Z");

beforeEach(() => {
  vi.clearAllMocks();

  prismaMock.ragRun.aggregate.mockResolvedValue({ _count: { _all: 0 } });
  prismaMock.ragRun.count.mockResolvedValue(0);
  prismaMock.ragRun.groupBy.mockResolvedValue([]);
  prismaMock.ragRun.findMany.mockResolvedValue([]);

  prismaMock.ragCitation.aggregate.mockResolvedValue({
    _count: { _all: 0 },
    _avg: { rank: null, score: null },
  });
  prismaMock.ragCitation.groupBy.mockResolvedValue([]);

  prismaMock.lawChunk.count.mockResolvedValue(0);
  prismaMock.lawChunk.findMany.mockResolvedValue([]);

  prismaMock.message.groupBy.mockResolvedValue([]);
  prismaMock.conversation.count.mockResolvedValue(0);
  prismaMock.user.count.mockResolvedValue(0);

  prismaMock.feedback.groupBy.mockResolvedValue([]);
  prismaMock.feedback.count.mockResolvedValue(0);
  prismaMock.feedback.findMany.mockResolvedValue([]);
});

describe("admin stats window filters", () => {
  it("applies the since boundary to rag runs, citations, usage and feedback", async () => {
    await getRagPerformance(since);

    expect(prismaMock.ragRun.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { createdAt: { gte: since } } }),
    );
    expect(prismaMock.ragRun.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { createdAt: { gte: since } },
        orderBy: { createdAt: "desc" },
        take: 2000,
      }),
    );
    expect(prismaMock.ragRun.count).toHaveBeenCalledWith({
      where: { createdAt: { gte: since }, retrievalTimeMs: { not: null } },
    });

    await getRetrievalQuality(since);

    expect(prismaMock.ragCitation.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ragRun: { createdAt: { gte: since } } },
      }),
    );
    expect(prismaMock.ragRun.count).toHaveBeenCalledWith({
      where: { createdAt: { gte: since } },
    });
    // Never-cited articles stays all-time even when the window is set.
    expect(prismaMock.ragCitation.groupBy).toHaveBeenCalledWith({
      by: ["chunkId"],
      _count: { _all: true },
    });

    await getUsageStats(since);

    expect(prismaMock.user.count).toHaveBeenCalledWith({
      where: {
        conversations: {
          some: {
            messages: {
              some: { ragRun: { createdAt: { gte: since } } },
            },
          },
        },
      },
    });
    expect(prismaMock.conversation.count).toHaveBeenCalledWith({
      where: {
        messages: {
          some: { ragRun: { createdAt: { gte: since } } },
        },
      },
    });
    expect(prismaMock.message.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          conversation: {
            messages: {
              some: { ragRun: { createdAt: { gte: since } } },
            },
          },
        },
      }),
    );

    await getFeedbackEngagement(since);

    expect(prismaMock.feedback.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { message: { ragRun: { createdAt: { gte: since } } } },
      }),
    );
    expect(prismaMock.feedback.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          message: { ragRun: { createdAt: { gte: since } } },
          type: "NEGATIVE",
          comment: { not: null },
        },
      }),
    );
  });

  it("omits the time filter when since is null", async () => {
    await getRagPerformance(null);

    expect(prismaMock.ragRun.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({ where: {} }),
    );
  });
});
