import Link from "next/link";
import {
  getAdminDashboardStats,
  getCorpusAnalytics,
  getFeedbackStats,
  PERCENTILE_SAMPLE_LIMIT,
  type WorstRun,
} from "@egyptian-law/db";

import { requireAdmin } from "@/lib/auth/require-admin";

import {
  formatGuardedRate,
  MIN_RATIO_DENOMINATOR,
} from "./format";
import { ADMIN_RANGES, adminRangeSince, parseAdminRange } from "./range";
import { shouldShowWorstRuns } from "./worst-runs";

// Always render on the server per request: the stats must reflect the live
// database, and there is no database available at `next build` time
// (Docker builder) to prerender against.
export const dynamic = "force-dynamic";

const suppressedRateCaption = `Percentage appears once the count reaches ${MIN_RATIO_DENOMINATOR}.`;

function formatMs(value: number | null): string {
  if (value === null) return "-";

  return `${Math.round(value)} ms`;
}

function formatAvg(value: number | null): string {
  if (value === null) return "-";

  return `${Math.round(value * 100) / 100}`;
}

function formatScore(value: number | null): string {
  if (value === null) return "-";

  return `${Math.round(value * 1000) / 1000}`;
}

function formatDate(value: Date): string {
  return new Date(value).toLocaleString();
}

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requireAdmin();

  const { range: rangeParam } = await searchParams;
  const range = parseAdminRange(rangeParam);
  const since = adminRangeSince(range);

  const [analytics, stats, feedbackTotals] = await Promise.all([
    getCorpusAnalytics(),
    getAdminDashboardStats(since),
    getFeedbackStats(since),
  ]);

  const { ragPerformance, usage, feedback, suggestions, retrievalQuality } =
    stats;

  const retrievalRate = formatGuardedRate(
    ragPerformance.retrievalTime.count,
    ragPerformance.totalRuns,
  );
  const citationRate = formatGuardedRate(
    retrievalQuality.runsWithCitations,
    retrievalQuality.totalRuns,
  );
  const feedbackCoverage = formatGuardedRate(
    feedbackTotals.total,
    feedback.assistantMessageCount,
  );
  const positiveRate = formatGuardedRate(
    feedbackTotals.positive,
    feedbackTotals.total,
  );

  return (
    <main dir="ltr" className="admin-main">
      <h1>Egyptian Law — Admin</h1>

      <p>Minimal HITL dashboard for corpus management.</p>

      <nav className="range-nav" aria-label="Time window">
        {ADMIN_RANGES.map((option) => (
          <Link
            key={option.value}
            href={`/admin?range=${option.value}`}
            aria-current={range === option.value ? "page" : undefined}
          >
            {option.label}
          </Link>
        ))}
      </nav>

      <h2>Corpus</h2>

      <div className="stats-grid">
        <Stat label="Documents" value={analytics.lawCount} />

        <Stat label="Articles" value={analytics.chunkCount} />

        <Stat label="Embeddings" value={analytics.embeddingCount} />

        <Stat label="Unembedded" value={analytics.unembeddedChunks} />
      </div>

      <h2>RAG Performance</h2>

      <div className="stats-grid">
        <Stat label="RAG runs" value={ragPerformance.totalRuns} />

        <Stat
          label="Retrieval time"
          value={`p50 ${formatMs(ragPerformance.retrievalTime.p50)}`}
          detail={`p95 ${formatMs(ragPerformance.retrievalTime.p95)} · ${ragPerformance.retrievalTime.count} timed runs`}
        />

        <Stat
          label="Generation time"
          value={`p50 ${formatMs(ragPerformance.generationTime.p50)}`}
          detail={`p95 ${formatMs(ragPerformance.generationTime.p95)} · ${ragPerformance.generationTime.count} timed runs`}
        />

        <Stat
          label="Total time"
          value={`p50 ${formatMs(ragPerformance.totalTime.p50)}`}
          detail={`p95 ${formatMs(ragPerformance.totalTime.p95)} · ${ragPerformance.totalTime.count} timed runs`}
        />

        <Stat
          label="Runs with retrieval results"
          value={retrievalRate.value}
          detail={retrievalRate.suppressed ? undefined : retrievalRate.detail}
          caption={retrievalRate.suppressed ? suppressedRateCaption : undefined}
        />
      </div>

      {ragPerformance.timingsApproximate && (
        <p>
          Percentiles are approximate: this window has{" "}
          {ragPerformance.totalRuns} runs; only the newest{" "}
          {PERCENTILE_SAMPLE_LIMIT} were sampled.
        </p>
      )}

      {ragPerformance.totalRuns > 0 &&
        ragPerformance.retrievalTime.count === 0 && (
          <p>
            No retrieval timings recorded yet. Retrieval time is saved for new
            answers — answers generated before retrieval timing was enabled
            show up here as untimed.
          </p>
        )}

      {ragPerformance.models.length > 0 && (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th align="left">Model</th>
                <th align="right">Runs</th>
                <th align="right">Total p50</th>
                <th align="right">Total p95</th>
              </tr>
            </thead>

            <tbody>
              {ragPerformance.models.map((model) => (
                <tr key={model.model}>
                  <td data-label="Model">{model.model}</td>
                  <td data-label="Runs" align="right">{model.runs}</td>
                  <td data-label="Total p50" align="right">
                    {formatMs(model.totalTimeP50)}
                  </td>
                  <td data-label="Total p95" align="right">
                    {formatMs(model.totalTimeP95)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Retrieval Quality</h2>

      <div className="stats-grid">
        <Stat label="Answers" value={retrievalQuality.totalRuns} />

        <Stat label="Citations" value={retrievalQuality.totalCitations} />

        <Stat
          label="Avg citations / answer"
          value={retrievalQuality.avgCitationsPerAnswer ?? "-"}
        />

        <Stat
          label="Answers with citations"
          value={citationRate.value}
          detail={citationRate.suppressed ? undefined : citationRate.detail}
          caption={citationRate.suppressed ? suppressedRateCaption : undefined}
        />

        <Stat
          label="Answers without citations"
          value={retrievalQuality.runsWithoutCitations}
          caption="Closest available proxy for a refusal — RagRun has no refused column."
        />

        <Stat label="Avg rank" value={formatAvg(retrievalQuality.avgRank)} />

        <Stat label="Avg score" value={formatScore(retrievalQuality.avgScore)} />
      </div>

      {retrievalQuality.totalRuns === 0 && (
        <p>No answers recorded yet. Ask a question in chat to populate retrieval stats.</p>
      )}

      {retrievalQuality.totalRuns > 0 &&
        retrievalQuality.totalCitations === 0 && (
          <p>
            No citations recorded yet. Citations are saved when the answer
            contains [1]-style references — answers without references, or
            answers generated before citation persistence was enabled, show up
            here as 0. Check “Answers without citations” above.
          </p>
        )}

      {retrievalQuality.topLaws.length > 0 && (
        <>
          <h3>Top cited laws</h3>

          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th align="left">Law</th>
                  <th align="left">Number</th>
                  <th align="left">Year</th>
                  <th align="right">Citations</th>
                </tr>
              </thead>

              <tbody>
                {retrievalQuality.topLaws.map((law) => (
                  <tr
                    key={`${law.lawName}-${law.lawNumber ?? ""}-${law.year ?? ""}`}
                  >
                    <td data-label="Law">{law.lawName}</td>
                    <td data-label="Number">{law.lawNumber ?? "-"}</td>
                    <td data-label="Year">{law.year ?? "-"}</td>
                    <td data-label="Citations" align="right">{law.citations}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2>Worst runs</h2>

      {shouldShowWorstRuns(ragPerformance.totalRuns) ? (
        <>
          <h3>Slowest by total time</h3>
          <WorstRunsTable
            runs={ragPerformance.slowestRuns}
            emptyMessage="No timed runs in this window."
          />

          <h3>Most degraded by dropped citations</h3>
          <WorstRunsTable
            runs={ragPerformance.mostDegradedRuns}
            emptyMessage="No degraded runs in this window."
          />
        </>
      ) : (
        <p>
          Not enough runs in this window to rank yet.{" "}
          {ragPerformance.totalRuns}{" "}
          {ragPerformance.totalRuns === 1 ? "run" : "runs"} in this window.
        </p>
      )}

      <h2>Usage</h2>

      <div className="stats-grid">
        <Stat label="Users" value={usage.userCount} />

        <Stat label="Conversations" value={usage.conversationCount} />

        <Stat label="Messages" value={usage.messageCount} />

        <Stat label="Answers generated" value={usage.assistantMessageCount} />

        <Stat
          label="Avg messages / conversation"
          value={usage.avgMessagesPerConversation ?? "-"}
        />
      </div>

      <h2>Feedback</h2>

      <div className="stats-grid">
        <Stat label="Total feedback" value={feedbackTotals.total} />

        <Stat label="Positive" value={feedbackTotals.positive} />

        <Stat label="Negative" value={feedbackTotals.negative} />
      </div>

      <details className="admin-details">
        <summary>Corpus and feedback detail</summary>

        <div className="stats-grid">
          <Stat
            label="Never-cited articles"
            value={retrievalQuality.neverCitedChunks}
            detail="All-time total, not limited to the selected range."
          />

          <Stat
            label="Feedback coverage"
            value={feedbackCoverage.value}
            detail={
              feedbackCoverage.suppressed ? undefined : feedbackCoverage.detail
            }
            caption={
              feedbackCoverage.suppressed ? suppressedRateCaption : undefined
            }
          />

          <Stat
            label="Positive rate"
            value={positiveRate.value}
            detail={positiveRate.suppressed ? undefined : positiveRate.detail}
            caption={
              positiveRate.suppressed ? suppressedRateCaption : undefined
            }
          />

          <Stat
            label="Negative with comments"
            value={feedback.negativeWithComments}
          />
        </div>
      </details>

      {feedback.recentNegativeComments.length > 0 && (
        <>
          <h3>Recent negative comments</h3>

          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th align="left">User</th>
                  <th align="left">Answer excerpt</th>
                  <th align="left">Comment</th>
                  <th align="left">Date</th>
                </tr>
              </thead>

              <tbody>
                {feedback.recentNegativeComments.map((item) => (
                  <tr key={item.id}>
                    <td data-label="User">{item.userName ?? item.userEmail}</td>
                    <td data-label="Answer excerpt">{item.messageExcerpt}</td>
                    <td data-label="Comment">{item.comment}</td>
                    <td data-label="Date">{new Date(item.createdAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2>Suggestions</h2>

      <div className="stats-grid">
        <Stat
          label="Pending suggestions"
          value={suggestions.pendingCount}
          detail="Current queue, not limited to the selected range."
        />
      </div>
    </main>
  );
}

function WorstRunsTable({
  runs,
  emptyMessage,
}: {
  runs: WorstRun[];
  emptyMessage: string;
}) {
  if (runs.length === 0) {
    return <p>{emptyMessage}</p>;
  }

  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th align="left">When</th>
            <th align="left">Model</th>
            <th align="right">Total ms</th>
            <th align="right">Dropped citations</th>
            <th align="left">Conversation</th>
          </tr>
        </thead>

        <tbody>
          {runs.map((run) => (
            <tr key={run.id}>
              <td data-label="When">{formatDate(run.createdAt)}</td>
              <td data-label="Model">{run.model}</td>
              <td data-label="Total ms" align="right">
                {formatMs(run.totalTimeMs)}
              </td>
              <td data-label="Dropped citations" align="right">
                {run.droppedCitationCount}
                {run.citationsDegraded ? " (degraded)" : ""}
              </td>
              <td data-label="Conversation">
                <Link href={`/admin/conversations/${run.conversationId}`}>
                  Open conversation
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Stat({
  label,
  value,
  detail,
  caption,
}: {
  label: string;
  value: number | string;
  detail?: string;
  caption?: string;
}) {
  return (
    <div className="stat-card">
      <div className="stat-label">{label}</div>

      <div className="stat-value">{value}</div>

      {detail && <div className="stat-detail">{detail}</div>}

      {caption && <p className="stat-caption">{caption}</p>}
    </div>
  );
}
