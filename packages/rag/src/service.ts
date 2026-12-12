import { matchCitations } from "@egyptian-law/core/citations";
import type { GenerationProvider } from "@egyptian-law/generation";
import { sanitizeGeneratedAnswer } from "@egyptian-law/generation";

import { CITATION_FORMAT_RULE } from "./citation-rule";

import type {
  RagCitation,
  RagContextDocument,
  RagRequest,
  RagResponse,
  RagRetrievalResult,
  RagRetriever,
} from "./types";

export interface RagServiceOptions {
  topK?: number;
  candidateTopK?: number;

  systemPrompt?: string;

  temperature?: number;

  maxTokens?: number;
}

const DEFAULT_SYSTEM_PROMPT = `
أنت مساعد قانوني متخصص في التشريعات المصرية.

أجب عن سؤال المستخدم اعتمادًا فقط على النصوص القانونية الموجودة في السياق المقدم لك.

القواعد:

1. لا تخترع أي نص قانوني أو معلومة غير موجودة في السياق.
2. إذا لم يكن السياق كافيًا للإجابة، صرّح بذلك بوضوح.
3. ميّز بين النص القانوني وبين تفسيرك له.
4. عند الاستناد إلى مادة قانونية، اذكر رقم المادة.
5. لا تستخدم معلومات من خارج السياق.
6. أجب باللغة العربية ما لم يطلب المستخدم لغة أخرى.
7. لا تضف أي تنويه أو إخلاء مسؤولية أو عبارة تفيد بأن الإجابة ليست استشارة قانونية.
8. لا تضف عبارات ميتا مثل "هذه الإجابة مستمدة من النصوص المقدمة" أو "بناءً على النصوص القانونية المقدمة".
9. ${CITATION_FORMAT_RULE} مثال خاطئ: [1، المادة 241].
10. لا تغيّر نفي الحكم أو شروطه أو استثناءاته أو نطاق تطبيقه عند إعادة الصياغة. إذا ورد في النص "لا يجوز ... إلا ..."، فحافظ على المنع والاستثناء معًا.

السياق القانوني سيظهر على النحو التالي:

[1]
...

[2]
...
`.trim();

export function serializeRagContextDocument(
  document: RagResponse["context"]["documents"][number],
): string {
  const hierarchy =
    document.hierarchy.length > 0
      ? `التصنيف: ${document.hierarchy.join(" > ")}`
      : null;

  const articleTitle = document.articleTitle
    ? `عنوان المادة: ${document.articleTitle}`
    : null;

  return [
    document.citationId,
    `القانون: ${document.lawName}`,
    `رقم القانون: ${document.lawNumber ?? "غير محدد"}`,
    `السنة: ${document.year ?? "غير محددة"}`,
    `المادة: ${document.articleNumber}`,
    articleTitle,
    hierarchy,
    "النص:",
    document.text,
  ]
    .filter(Boolean)
    .join("\n");
}

function buildContext(retrieved: RagRetrievalResult[]): {
  documents: RagResponse["context"]["documents"];
  text: string;
} {
  const documents = retrieved.map((result, index) => {
    const { chunk } = result;

    return {
      citationId: `[${index + 1}]`,

      chunkId: chunk.id,

      lawName: chunk.law_name,
      lawNumber: chunk.law_number,
      year: chunk.year,

      articleNumber: chunk.article_number,
      articleTitle: chunk.article_title,

      hierarchy: chunk.hierarchy.map((node) => node.title ?? node.label),

      text: chunk.text,

      sourceFile: chunk.provenance.source_file,

      pageStart: chunk.provenance.page_start,
      pageEnd: chunk.provenance.page_end,

      vectorScore: result.vectorScore,
      rerankScore: result.rerankScore,
    };
  });

  const text = documents
    .map(serializeRagContextDocument)
    .join("\n\n------------------------------\n\n");

  return {
    documents,
    text,
  };
}

function buildUserPrompt(query: string, context: string): string {
  return `
السؤال:

${query}

النصوص القانونية المسترجعة:

${context}

أجب عن السؤال اعتمادًا على النصوص أعلاه فقط.

إذا كانت النصوص غير كافية، وضّح أن المعلومات المتاحة لا تكفي للإجابة.

${CITATION_FORMAT_RULE}
لا تضف في نهاية الإجابة أي تنويه أو إخلاء مسؤولية أو عبارة عن كونها ليست استشارة قانونية.
لا تضف تعليقاً ميتا عن مصدر الإجابة؛ أخرج الإجابة القانونية نفسها فقط مع الإحالات المناسبة.
لا تغيّر نفي الحكم أو شروطه أو استثناءاته أثناء التلخيص أو إعادة الصياغة.
`.trim();
}

export interface DroppedCitation {
  id: string;
  rank: number;
  reason: "out-of-range" | "context-mismatch";
  expectedId?: string;
}

export interface CitationResolution {
  citations: RagCitation[];
  /** Every marker that could not be tied to a source in the prompt context. */
  dropped: DroppedCitation[];
  /** Number of distinct markers the model wrote in the answer. */
  emitted: number;
}

/**
 * Resolve the markers in an answer against the numbered prompt context.
 * An unresolvable marker is dropped and reported by `RagService`; it never
 * aborts the whole response.
 */
export function resolveCitations(
  answer: string,
  retrieved: RagRetrievalResult[],
  contextDocuments: RagContextDocument[],
): CitationResolution {
  const emittedIds = new Set(matchCitations(answer).map((match) => match.id));
  const citations: RagCitation[] = [];
  const dropped: DroppedCitation[] = [];

  for (const citationId of emittedIds) {
    const match = /^\[(\d+)\]$/.exec(citationId);

    if (!match) {
      continue;
    }

    const rank = Number(match[1]);
    const index = rank - 1;
    const result = retrieved[index];

    if (!result) {
      dropped.push({ id: citationId, rank, reason: "out-of-range" });
      continue;
    }

    // The prompt numbering must agree with the citation rank. If it does not,
    // we cannot prove which source the marker refers to, so drop the badge.
    const expectedId = contextDocuments[index]?.citationId;

    if (citationId !== expectedId) {
      dropped.push(
        expectedId === undefined
          ? { id: citationId, rank, reason: "context-mismatch" }
          : {
              id: citationId,
              rank,
              reason: "context-mismatch",
              expectedId,
            },
      );
      continue;
    }

    const { chunk } = result;

    citations.push({
      id: citationId,
      rank,

      chunkId: chunk.id,

      lawName: chunk.law_name,
      lawNumber: chunk.law_number,
      year: chunk.year,

      articleNumber: chunk.article_number,
      articleTitle: chunk.article_title,

      text: chunk.text,

      sourceFile: chunk.provenance.source_file,

      pageStart: chunk.provenance.page_start,
      pageEnd: chunk.provenance.page_end,
    });
  }

  return { citations, dropped, emitted: emittedIds.size };
}

/**
 * Strip markers that did not resolve to a source. Leaving them in the answer
 * would give the reader a bracket with no badge and no source card beside it.
 */
export function stripUnresolvedCitations(
  answer: string,
  citations: RagCitation[],
): string {
  const resolvedIds = new Set(citations.map((citation) => citation.id));
  let kept = "";
  let cursor = 0;

  for (const match of matchCitations(answer)) {
    if (resolvedIds.has(match.id)) {
      continue;
    }

    kept += answer.slice(cursor, match.index);
    cursor = match.index + match.raw.length;
  }

  kept += answer.slice(cursor);

  return kept.replace(/[^\S\r\n]{2,}/g, " ").trim();
}

/** Convenience wrapper for callers that only need the resolved citations. */
export function buildCitations(
  answer: string,
  retrieved: RagRetrievalResult[],
  contextDocuments: RagContextDocument[],
): RagCitation[] {
  return resolveCitations(answer, retrieved, contextDocuments).citations;
}

export class RagService {
  constructor(
    private readonly retriever: RagRetriever,
    private readonly generator: GenerationProvider,
    private readonly options: RagServiceOptions = {},
  ) {}

  async answer(request: RagRequest): Promise<RagResponse> {
    const query = request.query.trim();

    if (query.length === 0) {
      throw new Error("RAG query must not be empty.");
    }

    const topK = this.options.topK ?? 5;

    if (!Number.isInteger(topK) || topK <= 0) {
      throw new Error(`Invalid topK: ${topK}`);
    }

    const candidateTopK =
      this.options.candidateTopK ?? Math.max(topK * 4, topK);

    if (!Number.isInteger(candidateTopK) || candidateTopK <= 0) {
      throw new Error(`Invalid candidateTopK: ${candidateTopK}`);
    }

    const retrievalStartedAt = performance.now();

    const retrieved = await this.retriever.retrieve(query, {
      topK,
      candidateTopK,
      ...request.retrieval,
    });

    const retrievalDurationMs = performance.now() - retrievalStartedAt;

    if (retrieved.length === 0) {
      return {
        answer: "المعلومات المتاحة لا تكفي للإجابة بشكل موثوق.",
        citations: [],
        retrieved: [],
        context: {
          documents: [],
          text: "",
        },
        retrieval: {
          durationMs: retrievalDurationMs,
        },
        generation: {
          model: this.generator.model,
          durationMs: 0,
        },
      };
    }

    const context = buildContext(retrieved);

    const systemParts = [
      this.options.systemPrompt ?? DEFAULT_SYSTEM_PROMPT,
      request.systemInstruction?.trim(),
    ].filter(Boolean) as string[];

    // Even a caller-supplied system prompt must carry the citation rule:
    // without it the model falls back to article numbers inside the brackets.
    if (!systemParts.some((part) => part.includes(CITATION_FORMAT_RULE))) {
      systemParts.push(CITATION_FORMAT_RULE);
    }

    const systemPrompt = systemParts.join("\n\n");

    const startedAt = performance.now();

    const generationResponse = await this.generator.generate({
      system: systemPrompt,

      prompt: buildUserPrompt(query, context.text),

      ...(this.options.temperature !== undefined
        ? {
            temperature: this.options.temperature,
          }
        : {}),

      ...(this.options.maxTokens !== undefined
        ? {
            maxTokens: this.options.maxTokens,
          }
        : {}),
    });

    const sanitized = sanitizeGeneratedAnswer(generationResponse.answer);

    if (sanitized.length === 0) {
      throw new Error("Generation provider returned an empty answer.");
    }

    const resolution = resolveCitations(sanitized, retrieved, context.documents);

    const answer =
      stripUnresolvedCitations(sanitized, resolution.citations) ||
      "المعلومات المتاحة لا تكفي للإجابة بشكل موثوق.";

    // Nothing about a dropped marker is silent any more: a partial drop and a
    // total drop are both reported with the question and the three counts.
    if (
      resolution.dropped.length > 0 ||
      (retrieved.length > 0 && resolution.citations.length === 0)
    ) {
      console.warn("[rag] unresolved citations", {
        question: query,
        emittedCount: resolution.emitted,
        resolvedCount: resolution.citations.length,
        droppedCount: resolution.dropped.length,
        dropped: resolution.dropped,
      });
    }

    return {
      answer,

      citations: resolution.citations,

      retrieved,

      context,

      retrieval: {
        durationMs: retrievalDurationMs,
      },

      generation: {
        model: generationResponse.metadata.model,
        durationMs:
          generationResponse.metadata.durationMs ||
          performance.now() - startedAt,
      },
    };
  }
}

export function createRagService(
  retriever: RagRetriever,
  generator: GenerationProvider,
  options: RagServiceOptions = {},
): RagService {
  return new RagService(retriever, generator, options);
}
