import type { GenerationProvider } from "@egyptian-law/generation";

import { formatConversationHistory } from "./history";

import type { RagHistoryMessage } from "./types";

export const QUERY_REWRITE_MAX_TOKENS = 128;

export const QUERY_REWRITE_SYSTEM_PROMPT = `
أنت مساعد لإعادة صياغة أسئلة المتابعة في محادثة عن القانون المصري.

مهمتك الوحيدة هي تحويل سؤال المتابعة إلى سؤال مستقل يُستخدم للبحث عن النصوص القانونية.

القواعد الصارمة:
1. إذا كان السؤال مستقلًا وواضحًا بذاته، فأعده كما هو حرفيًا دون أي تعديل أو إضافة.
2. حل فقط الإشارات والضمائر التي تعود إلى المحادثة السابقة، مثل "الحالة دي"، "وده"، "نفس المادة".
3. يُمنع منعًا باتًا إضافة أي تفاصيل أو حقائق أو افتراضات أو قيود أو أسماء قوانين أو أرقام مواد أو تواريخ أو مبالغ أو استثناءات لم يذكرها المستخدم. اختراع قيد محدد يؤدي إلى استرجاع نصوص خاطئة، وهو أسوأ من ترك الإشارة غير محلولة.
4. إذا لم يكن بالإمكان حل الإشارة من المحادثة السابقة، فأبقها كما هي ولا تخترع لها تفصيلًا.
5. لا تجب عن السؤال ولا تشرح خطواتك ولا تضف أي تعليق.
6. أعد السؤال المستقل فقط، بنفس لغة سؤال المستخدم.
`.trim();

export function buildQueryRewritePrompt(
  query: string,
  history: RagHistoryMessage[],
): string {
  const historyText = formatConversationHistory(history);

  return `
المحادثة السابقة (لحل الإشارات فقط):
${historyText || "لا توجد محادثة سابقة."}

السؤال الحالي:
${query}

أعد الآن السؤال المستقل فقط.
`.trim();
}

export interface QueryRewriteResult {
  /** The query to use for retrieval (the original when `applied` is false). */
  query: string;
  applied: boolean;
  durationMs: number;
}

/**
 * Resolve references in a follow-up question so retrieval can run on a
 * standalone query. Never throws: a failed or empty rewrite falls back to the
 * original question.
 */
export async function rewriteFollowUpQuery(
  generator: GenerationProvider,
  query: string,
  history: RagHistoryMessage[],
): Promise<QueryRewriteResult> {
  const startedAt = performance.now();

  try {
    const response = await generator.generate({
      system: QUERY_REWRITE_SYSTEM_PROMPT,
      prompt: buildQueryRewritePrompt(query, history),
      temperature: 0,
      maxTokens: QUERY_REWRITE_MAX_TOKENS,
    });

    const rewritten = response.answer.trim();
    const durationMs = performance.now() - startedAt;

    if (rewritten.length === 0) {
      console.warn("[rag] query rewrite returned an empty question", {
        durationMs,
      });

      return { query, applied: false, durationMs };
    }

    return { query: rewritten, applied: true, durationMs };
  } catch (error) {
    const durationMs = performance.now() - startedAt;

    console.warn("[rag] query rewrite failed; using the original query", {
      durationMs,
      name: error instanceof Error ? error.name : typeof error,
    });

    return { query, applied: false, durationMs };
  }
}

/**
 * Query rewriting is on by default and cannot be disabled through the
 * environment in production. Local development can set
 * `RAG_QUERY_REWRITE_ENABLED=false` (or `0`) to skip the extra model call.
 */
export function isQueryRewriteEnabled(
  env: Record<string, string | undefined>,
  override?: boolean,
): boolean {
  if (env.NODE_ENV === "production" || env.VERCEL === "1") {
    return true;
  }

  if (override !== undefined) {
    return override;
  }

  const raw = env.RAG_QUERY_REWRITE_ENABLED?.trim().toLowerCase();

  return raw !== "false" && raw !== "0";
}
