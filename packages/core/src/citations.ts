/**
 * Citation syntax shared by the server-side extractor and the client renderer.
 *
 * The annotation suffix (e.g. `[1، المادة 241]`) is tolerated only so the badge
 * can be recovered; it is never used as citation metadata.
 */
export const CITATION_PATTERN =
  /\[([0-9٠-٩]+)(?:\s*[،,]\s*[^\]\n]{0,80})?\]/g;

/** Convert Arabic-Indic digits (٠-٩) to ASCII digits before `Number()`. */
export function normalizeCitationDigits(value: string): string {
  return value.replace(/[٠-٩]/g, (digit) =>
    String.fromCharCode(digit.charCodeAt(0) - 0x0660 + 0x30),
  );
}
