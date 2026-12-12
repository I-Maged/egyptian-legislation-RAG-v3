/**
 * Citation syntax shared by the server-side extractor and the client renderer.
 *
 * The annotation suffix (e.g. `[1، المادة 241]`) is tolerated only so the badge
 * can be recovered; it is never used as citation metadata, and the model is
 * not chased any further to correct it.
 *
 * Article-number rule: a *bare* bracketed number (no annotation suffix)
 * immediately following `المادة`, `مادة`, or `رقم` (with optional whitespace)
 * is an article number, not a citation marker. It is never emitted, never
 * resolved, never removed from the answer, and never counted as a drop. The
 * article reading wins even when the number also happens to be a valid
 * retrieval rank in the context. An annotated bracket such as
 * `[1، المادة 241]` remains a citation marker: the annotation is evidence of
 * an attempted source citation, not a bare article reference.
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
/**
 * Apply the article-number rule above: the label immediately before the
 * bracket decides the reading, regardless of the number's value.
 */
export function isArticleNumberBracket(
  text: string,
  match: CitationMatch,
): boolean {
  if (match.annotation) {
    return false;
  }

  const before = text.slice(0, match.index);

  return /(?:ال)?مادة\s*$|رقم\s*$/u.test(before);
}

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
