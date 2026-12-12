-- Persist citation-degradation state alongside the stored answer so a
-- recovered conversation renders the same notice as the fresh response.
ALTER TABLE "rag_runs"
  ADD COLUMN "citations_degraded" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "dropped_citation_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "dropped_citation_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
