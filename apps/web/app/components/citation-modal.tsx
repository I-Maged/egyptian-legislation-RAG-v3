"use client";

import type { Citation } from "@/app/types/types";
import { formatCitation, formatLawName } from "@/lib/utils/format-citation";

export function CitationModal({
  citation,
  onClose,
}: {
  citation: Citation | null;
  onClose: () => void;
}) {
  if (!citation) return null;

  return (
    <div className="citation-overlay" onClick={onClose}>
      <div
        className="citation-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`المصدر ${citation.id}`}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="citation-modal-header">
          <div className="citation-modal-title">
            <span className="source-id">{citation.id}</span>
            <span>{formatCitation(citation)}</span>
          </div>
          <button
            type="button"
            className="citation-modal-close"
            onClick={onClose}
            aria-label="إغلاق"
          >
            ×
          </button>
        </header>
        <dl className="citation-meta">
          <div>
            <dt>القانون</dt>
            <dd>{formatLawName(citation)}</dd>
          </div>
          {citation.articleTitle && (
            <div>
              <dt>عنوان المادة</dt>
              <dd>{citation.articleTitle}</dd>
            </div>
          )}
          {(citation.pageStart !== null || citation.pageEnd !== null) && (
            <div>
              <dt>الصفحات</dt>
              <dd>
                {citation.pageEnd === null ||
                citation.pageEnd === citation.pageStart
                  ? `${citation.pageStart}`
                  : `${citation.pageStart}-${citation.pageEnd}`}
              </dd>
            </div>
          )}
          <div>
            <dt>الملف المصدر</dt>
            <dd>{citation.sourceFile}</dd>
          </div>
        </dl>
        <div className="citation-text-title">النص القانوني</div>
        <blockquote
          className="citation-text"
          dir="rtl"
          style={{ direction: "rtl" }}
        >
          {citation.text}
        </blockquote>
      </div>
    </div>
  );
}
