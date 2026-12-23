import type { LawChunk } from "@egyptian-law/core";

export interface RagRetrievalResult {
  chunk: LawChunk;

  vectorScore: number;
  rerankScore: number;
  retrievalScore: number;

  matchedTerms: number;
  termCoverage: number;
  exactPhraseMatch: boolean;
}

export interface RagRetriever {
  retrieve(
    query: string,
    options?: RagRetrievalOptions,
  ): Promise<RagRetrievalResult[]>;
}

export interface RagRetrievalOptions {
  topK?: number;
  candidateTopK?: number;
  lawDocumentId?: string;
}

export interface RagContextDocument {
  citationId: string;

  chunkId: string;

  lawName: string;
  lawNumber: string | null;
  year: string | null;

  articleNumber: string;
  articleTitle: string | null;

  hierarchy: string[];

  text: string;

  sourceFile: string;

  pageStart: number | null;
  pageEnd: number | null;

  vectorScore: number;
  rerankScore: number;
}

export interface RagContext {
  documents: RagContextDocument[];
  text: string;
}

export interface RagCitation {
  id: string;

  /** 1-based index in `retrieved` — the same number shown in the prompt context. */
  rank: number;

  chunkId: string;

  lawName: string;
  lawNumber: string | null;
  year: string | null;

  articleNumber: string;
  articleTitle: string | null;

  text: string;

  sourceFile: string;

  pageStart: number | null;
  pageEnd: number | null;
}

export interface RagHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export interface RagQueryRewrite {
  /** True only when a non-empty standalone query replaced the original. */
  applied: boolean;
  /** Wall time spent in the rewrite model call; 0 when it was skipped. */
  durationMs: number;
}

export interface RagRequest {
  query: string;

  retrieval?: RagRetrievalOptions;

  systemInstruction?: string;

  /** Recent completed turns, loaded server-side from the owned conversation. */
  history?: RagHistoryMessage[];
}

export interface RagResponse {
  answer: string;

  citations: RagCitation[];

  /** True when at least one emitted marker could not be tied to a source. */
  citationsDegraded: boolean;

  droppedCitationCount: number;

  /** The exact markers that were dropped, e.g. `["[9]"]`. */
  droppedCitationIds: string[];

  retrieved: RagRetrievalResult[];

  context: RagContext;

  queryRewrite: RagQueryRewrite;

  retrieval: {
    durationMs: number;
  };

  generation: {
    model: string;
    durationMs: number;
  };
}
