import type { Citation } from "@/app/types/types";

import { lawDisplayName } from "./law-display-name";

export function formatLawName(citation: Pick<Citation, "lawName" | "lawNumber" | "year">) {
  const law = lawDisplayName(citation);

  return citation.lawNumber && citation.year
    ? `${law} رقم ${citation.lawNumber} لسنة ${citation.year}`
    : law;
}

export function formatCitation(citation: Citation) {
  const law = formatLawName(citation);
  const article = `المادة ${citation.articleNumber}`;
  const pages =
    citation.pageStart === null
      ? ""
      : citation.pageEnd === null || citation.pageEnd === citation.pageStart
        ? ` · صفحة ${citation.pageStart}`
        : ` · الصفحات ${citation.pageStart}-${citation.pageEnd}`;

  return `${law} · ${article}${pages}`;
}
