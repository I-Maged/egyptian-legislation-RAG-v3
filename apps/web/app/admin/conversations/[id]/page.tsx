import Link from "next/link";
import { notFound } from "next/navigation";
import { getConversationForAdmin } from "@egyptian-law/db";

import { requireAdmin } from "@/lib/auth/require-admin";

// Render per request against the live database (none at build time).
export const dynamic = "force-dynamic";

function formatMs(value: number | null): string {
  return value === null ? "-" : `${Math.round(value)} ms`;
}

function formatPage(start: number | null, end: number | null): string {
  if (start === null && end === null) return "-";
  if (start === null) return `p. ${end}`;
  if (end === null || end === start) return `p. ${start}`;

  return `pp. ${start}–${end}`;
}

function formatDate(value: Date): string {
  return new Date(value).toLocaleString();
}

export default async function AdminConversationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();

  const { id } = await params;
  const conversation = await getConversationForAdmin(id);

  if (!conversation) {
    notFound();
  }

  return (
    <main dir="ltr" className="admin-main">
      <p>
        <Link href="/admin">← Back to admin</Link>
      </p>

      <h1>{conversation.title ?? "Conversation without title"}</h1>

      <p className="admin-conversation-meta">
        <span>Owner: {conversation.user.name ?? conversation.user.email}</span>
        <span>Conversation: {conversation.id}</span>
        <span>Created: {formatDate(conversation.createdAt)}</span>
        <span>Updated: {formatDate(conversation.updatedAt)}</span>
      </p>

      <p>
        <em>Read-only admin view.</em>
      </p>

      {conversation.messages.length === 0 && (
        <p>No messages recorded in this conversation.</p>
      )}

      {conversation.messages.map((message) => (
        <section key={message.id} className="admin-conversation-message">
          <div className="admin-conversation-meta">
            <strong>{message.role}</strong>
            <span>{formatDate(message.createdAt)}</span>
            <span>Message: {message.id}</span>
          </div>

          <div className="admin-conversation-content">{message.content}</div>

          {message.ragRun && (
            <div className="admin-conversation-run">
              <div className="admin-conversation-meta">
                <span>Model: {message.ragRun.model}</span>
                <span>
                  Retrieval: {formatMs(message.ragRun.retrievalTimeMs)}
                </span>
                <span>
                  Generation: {formatMs(message.ragRun.generationTimeMs)}
                </span>
                <span>Total: {formatMs(message.ragRun.totalTimeMs)}</span>
                <span>
                  Citations degraded:{" "}
                  {message.ragRun.citationsDegraded ? "yes" : "no"}
                </span>
                <span>
                  Dropped citations: {message.ragRun.droppedCitationCount}
                </span>
              </div>

              {message.ragRun.droppedCitationIds.length > 0 && (
                <p className="admin-conversation-meta">
                  Dropped citation ids:{" "}
                  {message.ragRun.droppedCitationIds.join(", ")}
                </p>
              )}

              {message.ragRun.citations.length === 0 ? (
                <p>No citations persisted for this answer.</p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th align="right">Rank</th>
                        <th align="right">Score</th>
                        <th align="left">Law</th>
                        <th align="left">Article</th>
                        <th align="left">Pages</th>
                        <th align="left">Citation text</th>
                      </tr>
                    </thead>

                    <tbody>
                      {message.ragRun.citations.map((citation) => (
                        <tr key={citation.id}>
                          <td data-label="Rank" align="right">
                            {citation.rank ?? "-"}
                          </td>
                          <td data-label="Score" align="right">
                            {citation.score ?? "-"}
                          </td>
                          <td data-label="Law">
                            {citation.chunk.document.lawName}
                            {citation.chunk.document.lawNumber
                              ? ` (${citation.chunk.document.lawNumber}${
                                  citation.chunk.document.year
                                    ? `/${citation.chunk.document.year}`
                                    : ""
                                })`
                              : citation.chunk.document.year
                                ? ` (${citation.chunk.document.year})`
                                : ""}
                          </td>
                          <td data-label="Article">
                            {citation.chunk.articleNumber}
                            {citation.chunk.articleTitle
                              ? ` — ${citation.chunk.articleTitle}`
                              : ""}
                          </td>
                          <td data-label="Pages">
                            {formatPage(
                              citation.chunk.sourcePageStart,
                              citation.chunk.sourcePageEnd,
                            )}
                          </td>
                          <td data-label="Citation text">
                            {citation.chunk.text}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
      ))}
    </main>
  );
}
