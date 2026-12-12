import { matchCitations } from "@egyptian-law/core/citations";

import type { LawChunk } from "@egyptian-law/core";

import type { GenerationCitation } from "./types";

export function extractCitationIds(answer: string): string[] {
  const citationIds = new Set<string>();

  for (const match of matchCitations(answer)) {
    if (Number.isInteger(match.rank) && match.rank >= 1) {
      citationIds.add(match.id);
    }
  }

  return [...citationIds];
}

/**
 * The annotation suffix is tolerated for badge recovery only; it is never
 * trusted as metadata and the model is not chased any further to correct it.
 */
export function buildCitations(
  answer: string,
  chunks: LawChunk[],
): GenerationCitation[] {
  const referencedIndexes = new Set<number>();

  for (const match of matchCitations(answer)) {
    if (
      Number.isInteger(match.rank) &&
      match.rank >= 1 &&
      match.rank <= chunks.length
    ) {
      referencedIndexes.add(match.rank);
    }
  }

  return [...referencedIndexes]
    .sort((a, b) => a - b)
    .map((citationNumber) => {
      const chunk = chunks[citationNumber - 1];

      if (!chunk) {
        throw new Error(
          `Citation [${citationNumber}] references an unavailable chunk.`,
        );
      }

      return {
        citationId: `[${citationNumber}]`,

        chunkId: chunk.id,

        lawName: chunk.law_name,
        lawNumber: chunk.law_number,
        year: chunk.year,

        articleNumber: chunk.article_number,
        articleTitle: chunk.article_title,

        sourceFile: chunk.provenance.source_file,

        pageStart: chunk.provenance.page_start,
        pageEnd: chunk.provenance.page_end,
      };
    });
}
