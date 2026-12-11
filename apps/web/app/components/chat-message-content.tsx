"use client";

import { matchCitations } from "@egyptian-law/core/citations";

import type { ReactNode } from "react";

import { formatCitation } from "@/lib/utils/format-citation";
import { textDirection } from "@/lib/utils/text-direction";

export function MessageContent({
  content,
  citations,
  onCitationClick,
}: {
  content: string;
  citations?: Citation[];
  onCitationClick: (citation: Citation) => void;
}) {
  const direction = textDirection(content);

  const citationMap = new Map(
    (citations ?? []).map((citation) => [citation.id, citation]),
  );

  const parts: ReactNode[] = [];
  let cursor = 0;

  for (const match of matchCitations(content)) {
    const start = match.index;

    if (start > cursor) {
      parts.push(content.slice(cursor, start));
    }

    // Only the digits become a badge; any annotation stays plain text, so the
    // badge can never claim metadata that came from the model's wording.
    const id = match.id;
    const annotation = match.annotation;
    const citation = citationMap.get(id);

    if (citation) {
      parts.push(
        <button
          type="button"
          key={parts.length}
          className="citation-badge"
          title={formatCitation(citation)}
          onClick={() => onCitationClick(citation)}
        >
          {id}
        </button>,
      );

      if (annotation) {
        parts.push(annotation);
      }
    } else {
      parts.push(match.raw);
    }

    cursor = start + match.raw.length;
  }

  if (cursor < content.length) {
    parts.push(content.slice(cursor));
  }

  return (
    <div
      className="message-content"
      dir={direction}
      style={{ direction }}
    >
      {parts}
    </div>
  );
}
