/**
 * Citation syntax shared by the server-side extractor and the client renderer.
 *
 * The annotation suffix (e.g. `[1، المادة 241]`) is tolerated only so the badge
 * can be recovered; it is never used as citation metadata.
 */
export interface CitationMatch {
  index: number;
  raw: string;
  digits: string;
  id: string;
  rank: number;
  annotation: string;
}

/** A fresh expression per call: no shared `lastIndex` to corrupt parsing. */
export function createCitationPattern(): RegExp {
  return /\[\s*([0-9٠-٩]+)\s*(?:\s*[،,]\s*[^\]\n]{0,80})?\]/g;
}

/** Convert Arabic-Indic digits (٠-٩) to ASCII digits before `Number()`. */
export function normalizeCitationDigits(value: string): string {
  return value.replace(/[٠-٩]/g, (digit) =>
    String.fromCharCode(digit.charCodeAt(0) - 0x0660 + 0x30),
  );
}

/** The single entry point for both the server extractor and the renderer. */
export function matchCitations(text: string): CitationMatch[] {
  const pattern = createCitationPattern();
  const matches: CitationMatch[] = [];

  for (const match of text.matchAll(pattern)) {
    const raw = match[0];
    const digits = match[1] ?? "";
    const id = `[${normalizeCitationDigits(digits)}]`;

    const afterDigits = raw.indexOf(digits) + digits.length;
    const annotation = raw
      .slice(afterDigits, -1)
      .replace(/^[\s،,]+/u, "")
      .trimEnd();

    matches.push({
      index: match.index ?? 0,
      raw,
      digits,
      id,
      rank: Number(id.slice(1, -1)),
      annotation,
    });
  }

  return matches;
}
