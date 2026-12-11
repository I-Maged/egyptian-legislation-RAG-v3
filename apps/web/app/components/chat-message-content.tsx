"use client";

import { CITATION_PATTERN, normalizeCitationDigits } from "@egyptian-law/core/citations";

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

  for (const match of content.matchAll(CITATION_PATTERN)) {
    const start = match.index ?? 0;

    if (start > cursor) {
      parts.push(content.slice(cursor, start));
    }

    // Only the digits become a badge; any annotation stays plain text, so the
    // badge can never claim metadata that came from the model's wording.
    const digits = match[1] ?? "";
    const id = `[${normalizeCitationDigits(digits)}]`;
    const annotation = match[0].slice(1 + digits.length, -1);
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
      parts.push(match[0]);
    }

    cursor = start + match[0].length;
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
