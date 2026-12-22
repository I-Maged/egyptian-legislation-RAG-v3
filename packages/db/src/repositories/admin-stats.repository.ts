import type { Prisma } from "../../generated/prisma/client";
import { prisma } from "../client";

export interface TimingPercentiles {
  count: number;
  p50: number | null;
  p95: number | null;
}

export interface WorstRun {
  id: string;
  createdAt: Date;
  model: string;
  totalTimeMs: number | null;
  droppedCitationCount: number;
  citationsDegraded: boolean;
  conversationId: string;
}

export interface RagPerformanceStats {
  totalRuns: number;
  retrievalTime: TimingPercentiles;
  generationTime: TimingPercentiles;
  totalTime: TimingPercentiles;
  timingsApproximate: boolean;
  retrievalCoveragePercent: number | null;
  models: {
    model: string;
    runs: number;
    totalTimeP50: number | null;
    totalTimeP95: number | null;
  }[];
  slowestRuns: WorstRun[];
  mostDegradedRuns: WorstRun[];
}

export interface RetrievalQualityStats {
  totalCitations: number;
  avgCitationsPerAnswer: number | null;
  avgRank: number | null;
  avgScore: number | null;
  // All-time corpus coverage: chunks never cited since the corpus was indexed,
  // intentionally independent of the dashboard time window.
  neverCitedChunks: number;
  totalRuns: number;
  runsWithCitations: number;
  runsWithoutCitations: number;
  citationCoveragePercent: number | null;
  topLaws: {
    lawName: string;
    lawNumber: string | null;
    year: string | null;
    citations: number;
  }[];
}

export interface UsageStats {
  userCount: number;
  conversationCount: number;
  messageCount: number;
  assistantMessageCount: number;
  userMessageCount: number;
  avgMessagesPerConversation: number | null;
}

export interface NegativeFeedbackItem {
  id: string;
  comment: string;
  createdAt: Date;

  userName: string | null;
  userEmail: string;

  messageExcerpt: string;
}

export interface FeedbackEngagementStats {
  coverageRatePercent: number | null;
  positiveRatePercent: number | null;
  assistantMessageCount: number;
  negativeWithComments: number;
  recentNegativeComments: NegativeFeedbackItem[];
}

export interface SuggestionsStats {
  pendingCount: number;
}

export interface AdminDashboardStats {
  ragPerformance: RagPerformanceStats;
  retrievalQuality: RetrievalQualityStats;
  usage: UsageStats;
  feedback: FeedbackEngagementStats;
  suggestions: SuggestionsStats;
}

const TOP_LAWS_LIMIT = 10;
const RECENT_COMMENTS_LIMIT = 10;
const MESSAGE_EXCERPT_LENGTH = 80;
const WORST_RUNS_LIMIT = 10;

// Prisma cannot compute percentiles in SQL. We sample the newest rows in the
// window; when a window exceeds this cap the percentiles are approximate and
// the dashboard tells the admin so.
export const PERCENTILE_SAMPLE_LIMIT = 2000;

export function percent(part: number, whole: number): number | null {
  if (whole <= 0) return null;

  return Math.round((part / whole) * 1000) / 10;
}

/**
 * Linear-interpolated percentile (same definition as numpy's default).
 * Returns null for an empty sample.
 */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;

  const sorted = [...values].sort((a, b) => a - b);

  if (sorted.length === 1) return sorted[0]!;

  const clamped = Math.min(100, Math.max(0, p));
  const index = ((sorted.length - 1) * clamped) / 100;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;

  return sorted[lower]! + (sorted[upper]! - sorted[lower]!) * weight;
}

export function summarizeTimings(
  values: Array<number | null>,
): TimingPercentiles {
  const present = values.filter((value): value is number => value !== null);

  return {
    count: present.length,
    p50: percentile(present, 50),
    p95: percentile(present, 95),
  };
}

export function ragRunWindowWhere(
  since: Date | null,
): Prisma.RagRunWhereInput {
  return since ? { createdAt: { gte: since } } : {};
}

export function citationWindowWhere(
  since: Date | null,
): Prisma.RagCitationWhereInput {
  return since ? { ragRun: { createdAt: { gte: since } } } : {};
}

export function feedbackWindowWhere(
  since: Date | null,
): Prisma.FeedbackWhereInput {
  return since ? { message: { ragRun: { createdAt: { gte: since } } } } : {};
}

export function buildTopLaws(
  citationsByChunkId: Map<string, number>,
  chunksById: Map<
    string,
    {
      lawName: string;
      lawNumber: string | null;
      year: string | null;
    }
  >,
): RetrievalQualityStats["topLaws"] {
  const citationsByLaw = new Map<
    string,
    RetrievalQualityStats["topLaws"][number]
  >();

  for (const [chunkId, count] of citationsByChunkId) {
    const chunk = chunksById.get(chunkId);

    if (!chunk) continue;

    const key = `${chunk.lawName}#${chunk.lawNumber ?? ""}#${chunk.year ?? ""}`;
    const existing = citationsByLaw.get(key);

    if (existing) {
      existing.citations += count;
    } else {
      citationsByLaw.set(key, {
        lawName: chunk.lawName,
        lawNumber: chunk.lawNumber,
        year: chunk.year,
        citations: count,
      });
    }
  }

  return [...citationsByLaw.values()]
    .sort((a, b) => b.citations - a.citations)
    .slice(0, TOP_LAWS_LIMIT);
}

const WORST_RUN_SELECT = {
  id: true,
  createdAt: true,
  model: true,
  totalTimeMs: true,
  droppedCitationCount: true,
  citationsDegraded: true,
  message: { select: { conversationId: true } },
} satisfies Prisma.RagRunSelect;

type WorstRunRow = Prisma.RagRunGetPayload<{ select: typeof WORST_RUN_SELECT }>;

function toWorstRun(row: WorstRunRow): WorstRun {
  return {
    id: row.id,
    createdAt: row.createdAt,
    model: row.model,
    totalTimeMs: row.totalTimeMs,
    droppedCitationCount: row.droppedCitationCount,
    citationsDegraded: row.citationsDegraded,
    conversationId: row.message.conversationId,
  };
}

export async function getRagPerformance(
  since: Date | null,
): Promise<RagPerformanceStats> {
  const where = ragRunWindowWhere(since);

  const [
    aggregate,
    retrievalCount,
    generationCount,
    totalCount,
    models,
    sampleRows,
    slowestRows,
    degradedRows,
  ] = await Promise.all([
    prisma.ragRun.aggregate({
      where,
      _count: { _all: true },
    }),

    prisma.ragRun.count({
      where: { ...where, retrievalTimeMs: { not: null } },
    }),

    prisma.ragRun.count({
      where: { ...where, generationTimeMs: { not: null } },
    }),

    prisma.ragRun.count({
      where: { ...where, totalTimeMs: { not: null } },
    }),

    prisma.ragRun.groupBy({
      by: ["model"],
      where,
      _count: { _all: true },
      orderBy: { _count: { model: "desc" } },
    }),

    prisma.ragRun.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: PERCENTILE_SAMPLE_LIMIT,
      select: {
        model: true,
        retrievalTimeMs: true,
        generationTimeMs: true,
        totalTimeMs: true,
      },
    }),

    prisma.ragRun.findMany({
      where: { ...where, totalTimeMs: { not: null } },
      orderBy: [{ totalTimeMs: "desc" }, { createdAt: "desc" }],
      take: WORST_RUNS_LIMIT,
      select: WORST_RUN_SELECT,
    }),

    prisma.ragRun.findMany({
      where: {
        ...where,
        OR: [{ droppedCitationCount: { gt: 0 } }, { citationsDegraded: true }],
      },
      orderBy: [
        { droppedCitationCount: "desc" },
        { citationsDegraded: "desc" },
        { createdAt: "desc" },
      ],
      take: WORST_RUNS_LIMIT,
      select: WORST_RUN_SELECT,
    }),
  ]);

  const totalRuns = aggregate._count._all;
  const retrievalSample = summarizeTimings(
    sampleRows.map((row) => row.retrievalTimeMs),
  );
  const generationSample = summarizeTimings(
    sampleRows.map((row) => row.generationTimeMs),
  );
  const totalSample = summarizeTimings(
    sampleRows.map((row) => row.totalTimeMs),
  );

  const modelTimings = new Map<string, Array<number | null>>();

  for (const row of sampleRows) {
    const list = modelTimings.get(row.model) ?? [];
    list.push(row.totalTimeMs);
    modelTimings.set(row.model, list);
  }

  return {
    totalRuns,
    retrievalTime: {
      count: retrievalCount,
      p50: retrievalSample.p50,
      p95: retrievalSample.p95,
    },
    generationTime: {
      count: generationCount,
      p50: generationSample.p50,
      p95: generationSample.p95,
    },
    totalTime: {
      count: totalCount,
      p50: totalSample.p50,
      p95: totalSample.p95,
    },
    timingsApproximate: totalRuns > PERCENTILE_SAMPLE_LIMIT,
    retrievalCoveragePercent: percent(retrievalCount, totalRuns),
    models: models.map((entry) => {
      const summary = summarizeTimings(modelTimings.get(entry.model) ?? []);

      return {
        model: entry.model,
        runs: entry._count._all,
        totalTimeP50: summary.p50,
        totalTimeP95: summary.p95,
      };
    }),
    slowestRuns: slowestRows.map(toWorstRun),
    mostDegradedRuns: degradedRows.map(toWorstRun),
  };
}

export async function getRetrievalQuality(
  since: Date | null,
): Promise<RetrievalQualityStats> {
  const citationWhere = citationWindowWhere(since);
  const runWhere = ragRunWindowWhere(since);

  const [
    citationsAggregate,
    runCount,
    citedChunkGroups,
    chunkCount,
    citedRunGroups,
    allTimeCitedChunkGroups,
  ] = await Promise.all([
    prisma.ragCitation.aggregate({
      where: citationWhere,
      _count: { _all: true },
      _avg: { rank: true, score: true },
    }),

    prisma.ragRun.count({ where: runWhere }),

    prisma.ragCitation.groupBy({
      by: ["chunkId"],
      where: citationWhere,
      _count: { _all: true },
    }),

    prisma.lawChunk.count(),

    prisma.ragCitation.groupBy({
      by: ["ragRunId"],
      where: citationWhere,
      _count: { _all: true },
    }),

    // Never-cited articles is corpus coverage, not activity: keep it all-time
    // even when the rest of the dashboard is filtered to a window.
    prisma.ragCitation.groupBy({
      by: ["chunkId"],
      _count: { _all: true },
    }),
  ]);

  const citationsByChunkId = new Map(
    citedChunkGroups.map((group) => [group.chunkId, group._count._all]),
  );

  const runsWithCitations = citedRunGroups.length;

  const citedChunks = await prisma.lawChunk.findMany({
    where: { id: { in: [...citationsByChunkId.keys()] } },
    select: {
      id: true,
      document: {
        select: {
          lawName: true,
          lawNumber: true,
          year: true,
        },
      },
    },
  });

  const chunksById = new Map(
    citedChunks.map((chunk) => [
      chunk.id,
      {
        lawName: chunk.document.lawName,
        lawNumber: chunk.document.lawNumber,
        year: chunk.document.year,
      },
    ]),
  );

  return {
    totalCitations: citationsAggregate._count._all,
    avgCitationsPerAnswer:
      runCount > 0
        ? Math.round((citationsAggregate._count._all / runCount) * 100) / 100
        : null,
    avgRank: citationsAggregate._avg.rank,
    avgScore: citationsAggregate._avg.score,
    neverCitedChunks: Math.max(
      0,
      chunkCount - allTimeCitedChunkGroups.length,
    ),
    totalRuns: runCount,
    runsWithCitations: runsWithCitations,
    runsWithoutCitations: Math.max(0, runCount - runsWithCitations),
    citationCoveragePercent: percent(runsWithCitations, runCount),
    topLaws: buildTopLaws(citationsByChunkId, chunksById),
  };
}

export async function getUsageStats(since: Date | null): Promise<UsageStats> {
  const ragRunWhere = ragRunWindowWhere(since);
  const activeConversationWhere: Prisma.ConversationWhereInput = since
    ? {
        messages: {
          some: { ragRun: { createdAt: { gte: since } } },
        },
      }
    : {};
  const activeMessageWhere: Prisma.MessageWhereInput = since
    ? {
        conversation: {
          messages: {
            some: { ragRun: { createdAt: { gte: since } } },
          },
        },
      }
    : {};
  const activeUserWhere: Prisma.UserWhereInput = since
    ? {
        conversations: {
          some: {
            messages: {
              some: { ragRun: { createdAt: { gte: since } } },
            },
          },
        },
      }
    : {};

  const [userCount, conversationCount, roleGroups, assistantMessageCount] =
    await Promise.all([
      prisma.user.count({ where: activeUserWhere }),

      prisma.conversation.count({ where: activeConversationWhere }),

      prisma.message.groupBy({
        by: ["role"],
        where: activeMessageWhere,
        _count: { _all: true },
      }),

      prisma.ragRun.count({ where: ragRunWhere }),
    ]);

  const userMessageCount =
    roleGroups.find((group) => group.role === "USER")?._count._all ?? 0;
  const messageCount = userMessageCount + assistantMessageCount;

  return {
    userCount,
    conversationCount,
    messageCount,
    assistantMessageCount,
    userMessageCount,
    avgMessagesPerConversation:
      conversationCount > 0
        ? Math.round((messageCount / conversationCount) * 100) / 100
        : null,
  };
}

export function computeFeedbackEngagement(
  feedbackTotal: number,
  positiveCount: number,
  negativeWithComments: number,
  assistantMessageCount: number,
  recentNegativeComments: NegativeFeedbackItem[],
): FeedbackEngagementStats {
  return {
    coverageRatePercent: percent(feedbackTotal, assistantMessageCount),
    positiveRatePercent:
      feedbackTotal > 0
        ? percent(positiveCount, feedbackTotal)
        : null,
    assistantMessageCount,
    negativeWithComments,
    recentNegativeComments,
  };
}

export async function getSuggestionsStats(): Promise<SuggestionsStats> {
  const pendingCount = await prisma.lawSuggestion.count({
    where: { status: "PENDING" },
  });

  return { pendingCount };
}

export async function getFeedbackEngagement(
  since: Date | null,
): Promise<FeedbackEngagementStats> {
  const where = feedbackWindowWhere(since);

  const [typeGroups, negativeWithComments, assistantMessageCount, comments] =
    await Promise.all([
      prisma.feedback.groupBy({
        by: ["type"],
        where,
        _count: { _all: true },
      }),

      prisma.feedback.count({
        where: { ...where, type: "NEGATIVE", comment: { not: null } },
      }),

      prisma.ragRun.count({ where: ragRunWindowWhere(since) }),

      prisma.feedback.findMany({
        where: { ...where, type: "NEGATIVE", comment: { not: null } },
        orderBy: { createdAt: "desc" },
        take: RECENT_COMMENTS_LIMIT,
        select: {
          id: true,
          comment: true,
          createdAt: true,
          user: { select: { name: true, email: true } },
          message: { select: { content: true } },
        },
      }),
    ]);

  const positive =
    typeGroups.find((group) => group.type === "POSITIVE")?._count._all ?? 0;
  const negative =
    typeGroups.find((group) => group.type === "NEGATIVE")?._count._all ?? 0;

  const recentNegativeComments = comments.map((comment) => ({
    id: comment.id,
    comment: comment.comment as string,
    createdAt: comment.createdAt,
    userName: comment.user.name,
    userEmail: comment.user.email,
    messageExcerpt:
      comment.message.content.length > MESSAGE_EXCERPT_LENGTH
        ? `${comment.message.content.slice(0, MESSAGE_EXCERPT_LENGTH)}…`
        : comment.message.content,
  }));

  return computeFeedbackEngagement(
    positive + negative,
    positive,
    negativeWithComments,
    assistantMessageCount,
    recentNegativeComments,
  );
}

export async function getAdminDashboardStats(
  since: Date | null,
): Promise<AdminDashboardStats> {
  const [ragPerformance, retrievalQuality, usage, feedback, suggestions] =
    await Promise.all([
      getRagPerformance(since),
      getRetrievalQuality(since),
      getUsageStats(since),
      getFeedbackEngagement(since),
      getSuggestionsStats(),
    ]);

  return { ragPerformance, retrievalQuality, usage, feedback, suggestions };
}
