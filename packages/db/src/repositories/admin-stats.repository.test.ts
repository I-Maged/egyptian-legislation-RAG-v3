import { describe, expect, it } from "vitest";

import {
  buildTopLaws,
  computeFeedbackEngagement,
  percent,
  percentile,
  summarizeTimings,
} from "./admin-stats.repository";

describe("percent", () => {
  it("returns null when the whole is zero", () => {
    expect(percent(5, 0)).toBeNull();
  });

  it("returns a rounded percentage", () => {
    expect(percent(40, 50)).toBe(80);
    expect(percent(1, 3)).toBe(33.3);
  });
});

describe("percentile", () => {
  it("returns null for an empty sample", () => {
    expect(percentile([], 50)).toBeNull();
    expect(summarizeTimings([])).toEqual({ count: 0, p50: null, p95: null });
  });

  it("returns the single value for p50 and p95 in a single-row window", () => {
    expect(percentile([120], 50)).toBe(120);
    expect(percentile([120], 95)).toBe(120);
    expect(summarizeTimings([120])).toEqual({
      count: 1,
      p50: 120,
      p95: 120,
    });
  });

  it("interpolates an even count", () => {
    expect(percentile([100, 200], 50)).toBe(150);
    expect(percentile([100, 200], 95)).toBe(195);
  });

  it("sorts values before computing percentiles", () => {
    expect(percentile([300, 100, 200], 50)).toBe(200);
    expect(percentile([300, 100, 200], 95)).toBe(290);
  });

  it("ignores null timing values in a summary", () => {
    expect(summarizeTimings([null, 100, null, 200])).toEqual({
      count: 2,
      p50: 150,
      p95: 195,
    });
  });
});

describe("buildTopLaws", () => {
  const chunksById = new Map([
    [
      "chunk-1",
      { lawName: "قانون العمل", lawNumber: "14", year: "2025" },
    ],
    [
      "chunk-2",
      { lawName: "قانون العمل", lawNumber: "14", year: "2025" },
    ],
    [
      "chunk-3",
      { lawName: "قانون الإيجارات", lawNumber: null, year: null },
    ],
  ]);

  it("aggregates citations per law and sorts descending", () => {
    const citationsByChunkId = new Map([
      ["chunk-1", 3],
      ["chunk-2", 4],
      ["chunk-3", 9],
    ]);

    const topLaws = buildTopLaws(citationsByChunkId, chunksById);

    expect(topLaws).toEqual([
      {
        lawName: "قانون الإيجارات",
        lawNumber: null,
        year: null,
        citations: 9,
      },
      {
        lawName: "قانون العمل",
        lawNumber: "14",
        year: "2025",
        citations: 7,
      },
    ]);
  });

  it("skips chunks missing from the corpus", () => {
    const citationsByChunkId = new Map([["chunk-orphan", 100]]);

    expect(buildTopLaws(citationsByChunkId, chunksById)).toEqual([]);
  });

  it("limits results to the top laws", () => {
    const citationsByChunkId = new Map(
      Array.from({ length: 15 }, (_, index) => [`chunk-${index}`, 1]),
    );

    const manyChunks = new Map(
      Array.from({ length: 15 }, (_, index) => [
        `chunk-${index}`,
        { lawName: `law-${index}`, lawNumber: null, year: null },
      ]),
    );

    expect(buildTopLaws(citationsByChunkId, manyChunks)).toHaveLength(10);
  });
});

describe("computeFeedbackEngagement", () => {
  it("computes coverage and positive rates", () => {
    const stats = computeFeedbackEngagement(50, 40, 5, 200, []);

    expect(stats.coverageRatePercent).toBe(25);
    expect(stats.positiveRatePercent).toBe(80);
    expect(stats.negativeWithComments).toBe(5);
    expect(stats.recentNegativeComments).toEqual([]);
  });

  it("returns null coverage when there are no assistant messages", () => {
    const stats = computeFeedbackEngagement(0, 0, 0, 0, []);

    expect(stats.coverageRatePercent).toBeNull();
    expect(stats.positiveRatePercent).toBeNull();
  });
});
