import {
  isArticleNumberBracket,
  matchCitations,
} from "@egyptian-law/core/citations";
import type { GenerationProvider } from "@egyptian-law/generation";
import { sanitizeGeneratedAnswer } from "@egyptian-law/generation";

import { CITATION_FORMAT_RULE } from "./citation-rule";
import { formatConversationHistory } from "./history";
import { rewriteFollowUpQuery } from "./query-rewrite";

import type {
  RagCitation,
  RagContextDocument,
  RagHistoryMessage,
  RagQueryRewrite,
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

  /**
   * Rewrite follow-up questions for retrieval only. Defaults to true; the
   * factory resolves `RAG_QUERY_REWRITE_ENABLED` and keeps it always on in
   * production.
   */
  queryRewriteEnabled?: boolean;
}

export const CROSS_REFERENCE_RULE = `إذا كان السؤال يستلزم حكمًا من قانون ليس ضمن النصوص المسترجعة، ولم يرد ذكره فيها إلا كإحالة داخل مادة من قانون آخر، فلا تعتبر الإحالة سياقًا كافيًا للإجابة، ولا تجب عن السؤال ولا تستخدم معرفتك بذلك القانون. صرّح بأن القانون المُحال إليه - باسمه، وبرقمه إذا ورد في النص - غير متاح ضمن النصوص المقدمة، ثم اقتصر على بيان ما تنص عليه المادة المسترجعة نفسها وما ورد فيها من إحالة، دون نقل أو تلخيص أي حكم أو شرط أو إجراء من القانون المُحال إليه.`;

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
11. ${CROSS_REFERENCE_RULE}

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

function buildHistoryBlock(history: RagHistoryMessage[]): string {
  const historyText = formatConversationHistory(history);

  if (!historyText) {
    return "";
  }

  return `
المحادثة السابقة (لتوضيح الإشارات والضمائر فقط):
${historyText}

تنبيه إلزامي: المحادثة السابقة ليست دليلًا قانونيًا وليست مصدرًا، والإجابة السابقة ليست مصدرًا. استخدمها فقط لفهم ما يشير إليه السؤال الحالي. يجب أن تأتي كل حكم قانوني وكل استشهاد حصريًا من النصوص القانونية المسترجعة أدناه، ولا تستشهد بأي جزء من المحادثة السابقة.
`.trim();
}

function buildUserPrompt(query: string, context: string): string {
  return `
السؤال:

${query}

النصوص القانونية المسترجعة:

${context}

أجب عن السؤال اعتمادًا على النصوص أعلاه فقط.

إذا كانت النصوص غير كافية، وضّح أن المعلومات المتاحة لا تكفي للإجابة.

${CROSS_REFERENCE_RULE}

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
  /** Number of bracketed numbers suppressed as article references. */
  articleBracketCount: number;
  /** Suppressed article-bracket ids whose number falls within `1..retrieved.length`. */
  ambiguousArticleBrackets: string[];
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
  // Article numbers in brackets (after المادة/مادة/رقم) are not markers at
  // all: they are neither emitted nor dropped, and stay in the answer.
  const allMatches = matchCitations(answer);
  const articleBrackets = allMatches.filter((match) =>
    isArticleNumberBracket(answer, match),
  );
  const emittedIds = new Set(
    allMatches
      .filter((match) => !isArticleNumberBracket(answer, match))
      .map((match) => match.id),
  );
  const ambiguousArticleBrackets = [
    ...new Set(
      articleBrackets
        .filter(
          (match) =>
            Number.isInteger(match.rank) &&
            match.rank >= 1 &&
            match.rank <= retrieved.length,
        )
        .map((match) => match.id),
    ),
  ];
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

  return {
    citations,
    dropped,
    emitted: emittedIds.size,
    articleBracketCount: articleBrackets.length,
    ambiguousArticleBrackets,
  };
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

    const history = request.history ?? [];

    let queryRewrite: RagQueryRewrite = { applied: false, durationMs: 0 };
    let retrievalQuery = query;

    if (history.length > 0 && this.options.queryRewriteEnabled !== false) {
      const rewrite = await rewriteFollowUpQuery(
        this.generator,
        query,
        history,
      );

      queryRewrite = {
        applied: rewrite.applied,
        durationMs: rewrite.durationMs,
      };
      retrievalQuery = rewrite.query;

      if (rewrite.applied) {
        console.debug("[rag] query rewrite applied", {
          originalQuestion: query,
          rewrittenQuestion: rewrite.query,
          durationMs: rewrite.durationMs,
        });
      }
    }

    const retrievalStartedAt = performance.now();

    const retrieved = await this.retriever.retrieve(retrievalQuery, {
      topK,
      candidateTopK,
      ...request.retrieval,
    });

    const retrievalDurationMs = performance.now() - retrievalStartedAt;

    if (retrieved.length === 0) {
      return {
        answer: "المعلومات المتاحة لا تكفي للإجابة بشكل موثوق.",
        citations: [],
        citationsDegraded: false,
        droppedCitationCount: 0,
        droppedCitationIds: [],
        retrieved: [],
        context: {
          documents: [],
          text: "",
        },
        queryRewrite,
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

    const historyBlock = buildHistoryBlock(history);
    const baseUserPrompt = buildUserPrompt(query, context.text);
    const userPrompt = historyBlock
      ? `${historyBlock}\n\n${baseUserPrompt}`
      : baseUserPrompt;

    const startedAt = performance.now();

    const generationResponse = await this.generator.generate({
      system: systemPrompt,

      prompt: userPrompt,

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

    const droppedCount = resolution.dropped.length;

    // A confident answer with no verifiable sources is worse than a refusal.
    // Partial drops keep the sentence exactly as generated; the degraded flag
    // and dropped ids explain the unverified marker in the UI.
    const answer =
      droppedCount > 0 && resolution.citations.length === 0
        ? "المعلومات المتاحة لا تكفي للإجابة بشكل موثوق."
        : sanitized;

    if (resolution.ambiguousArticleBrackets.length > 0) {
      console.warn("[rag] ambiguous article bracket", {
        question: query,
        suppressed: resolution.ambiguousArticleBrackets,
        retrievedCount: retrieved.length,
        articleBracketCount: resolution.articleBracketCount,
      });
    }

    if (droppedCount > 0) {
      console.warn("[rag] unresolved citations", {
        question: query,
        emittedDistinctCount: resolution.emitted,
        resolvedCount: resolution.citations.length,
        droppedCount,
        dropped: resolution.dropped,
      });
    } else if (resolution.emitted === 0) {
      // An honest refusal (no markers at all) is not a citation failure.
      console.debug("[rag] no citation markers", {
        question: query,
        emittedDistinctCount: 0,
        resolvedCount: 0,
        droppedCount: 0,
        articleBracketCount: resolution.articleBracketCount,
      });
    }

    return {
      answer,

      citations: resolution.citations,

      citationsDegraded: droppedCount > 0,

      droppedCitationCount: droppedCount,

      droppedCitationIds: resolution.dropped.map((item) => item.id),

      retrieved,

      context,

      queryRewrite,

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
