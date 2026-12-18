"use client";

import {
  isArticleNumberBracket,
  matchCitations,
  normalizeCitationDigits,
} from "@egyptian-law/core/citations";

import type { ReactNode } from "react";

import type { Citation } from "@/app/types/types";

import { formatCitation } from "@/lib/utils/format-citation";
import { textDirection } from "@/lib/utils/text-direction";

function annotationArticleNumber(annotation: string): string | null {
  const match = /[0-9٠-٩]+/u.exec(annotation);

  return match ? normalizeCitationDigits(match[0]) : null;
}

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

    // Render only the badge. The model's annotation is its own guess about
    // the article number, so showing it would invite the reader to treat it
    // as metadata that can contradict the resolved source card.
    const id = match.id;
    const citation = citationMap.get(id);

    if (citation && !isArticleNumberBracket(content, match)) {
      if (process.env.NODE_ENV === "development") {
        const annotated = annotationArticleNumber(match.annotation);
        const actual = normalizeCitationDigits(citation.articleNumber);

        if (
          annotated !== null &&
          /^[0-9]+$/.test(actual) &&
          annotated !== actual
        ) {
          console.warn("[citation] annotation disagrees with resolved source", {
            id,
            annotation: match.annotation,
            articleNumber: citation.articleNumber,
          });
        }
      }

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
