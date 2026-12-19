import { ModelConfigError } from "../packages/core/src/errors";
import { CloudflareEmbeddingProvider } from "../packages/ingestion/src/embeddings/cloudflare-provider";
import { OllamaEmbeddingProvider } from "../packages/ingestion/src/embeddings/ollama-provider";
import { resolveModelConfig } from "../packages/rag/src/model-config";

/**
 * Diagnostic only: does not re-embed the corpus and is never wired into CI.
 * Same model name and dimensions do not prove the two implementations produce
 * interchangeable vectors, so this prints the per-item cosine similarity and
 * its mean/minimum for a fixed sample.
 */

// 10 fixed short Arabic legal questions.
const QUESTIONS = [
  "ما هي شروط إنهاء عقد العمل؟",
  "هل يجوز تشغيل العامل سخرة؟",
  "ما هو الحد الأدنى للأجر؟",
  "متى يستحق العامل إجازة سنوية؟",
  "ما حكم التحرش في مكان العمل؟",
  "كيف تحسب مكافأة نهاية الخدمة؟",
  "ما هي حالات الطوارئ العامة؟",
  "هل يجوز فصل العامل دون إشعار؟",
  "ما هي موارد صندوق الطوارئ؟",
  "ما حقوق العامل في الإجازة المرضية؟",
];

// 3 fixed article snippets copied from the canonical corpus.
// Source chunk ids: lawchunk_9828139c368aee38 (labour law art. 4),
// lawchunk_e63de0005257f78c (art. 21), lawchunk_309e80665fc2f2d4 (art. 81).
const SNIPPETS = [
  `مادة (4) :
يحظر تشغيل العامل سخرة او جبرا ، كما يحظر التحرش او التنمر او ممارسة
اي عنف لفظي او جسدي او نفسي علي العامل، وتحدد لايحة تنظيم العمل والجزاءات
بالمنشاة الجزاءات التاديبية المقررة لها .`,
  `مادة (21) :
تكون موارد الصندوق المشار اليه في المادة 20 من هذا القانون من :
1- نسبة 0,25٪ (ربع في الماية) من الحد الادني للاجر التاميني بمنشات القطاع العام ، وقطاع الاعمال العام ، والقطاع الخاص ، والتي يعمل بها ثلاثون عاملا فاكثر ، بحد ادني عشرة جنيهات ، وبحد اقصي ثلاثون جنيها عن كل عامل ، تتحملها وتلتزم المنشاة بسدادها سنويا مقابل الخدمات المنصوص عليها في المادة (20) من هذا القانون .
ويحدد بقرار من الوزير المختص قواعد وشروط الاعفاء الكلي من النسبة المشار اليها ، وذلك في حالة قيام تلك المنشات بتدريب العاملين لديها وفقا لمقتضياتها ، او اللوايح المعتمدة بتلك المنشات .
2- الاعانات والتبرعات والهبات التي يقبلها مجلس ادارة الصندوق طبقا للقواعد التي تحددها لايحة النظام الاساسي وفقا للقوانين المعمول بها في هذا الشان .
3- عايد استثمار اموال الصندوق.
ويكون للصندوق حساب خاص لدي احد البنوك التجارية المعتمدة لدي البنك المركزي ، ويعد الصندوق سنويا القوايم الدالة علي المركز المالي ، وتخضع امواله لرقابة الجهاز المركزي للمحاسبات ويرحل فايض امواله من سنة الي اخري .
الجريدة الرسمية - العدد 18 (تابع) في 3 مايو سنة 2025 19`,
  `مادة (81) :
يجوز بقرار من رييس الجمهورية في حالات الطواري العامة صرف اعانات طواري عاجلة لعلاج الحالات العمالة غير المنتظمة او بعضها ، او لاسرهم ، وذلك في الحالات والاحوال التي يحددها القرار .`,
];

const ITEMS = [...QUESTIONS, ...SNIPPETS];

function cosineSimilarity(left: number[], right: number[]): number {
  const length = Math.min(left.length, right.length);

  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;

  for (let index = 0; index < length; index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;

    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }

  if (leftNorm === 0 || rightNorm === 0) {
    return Number.NaN;
  }

  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

function label(item: string): string {
  return item.replace(/\s+/g, " ").trim().slice(0, 64);
}

async function main(): Promise<void> {
  let cloudflareConfig;
  try {
    cloudflareConfig = resolveModelConfig({
      ...process.env,
      EMBEDDING_PROVIDER: "cloudflare",
    });
  } catch (error) {
    if (error instanceof ModelConfigError) {
      console.error(
        "Cloudflare embedding config is incomplete; set CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, EMBEDDING_MODEL=@cf/baai/bge-m3 and re-run:",
      );
      console.error(error.message);
      return;
    }

    throw error;
  }

  if (cloudflareConfig.embedding.provider !== "cloudflare") {
    return;
  }

  const ollama = new OllamaEmbeddingProvider({
    model: "bge-m3",
    dimensions: 1024,
  });

  const cloudflare = new CloudflareEmbeddingProvider({
    accountId: cloudflareConfig.embedding.accountId,
    apiToken: cloudflareConfig.embedding.apiToken,
    model: cloudflareConfig.embedding.model,
    dimensions: cloudflareConfig.embedding.dimensions,
    baseUrl: cloudflareConfig.embedding.baseUrl,
    timeoutMs: cloudflareConfig.embedding.timeoutMs,
  });

  let ollamaVectors: number[][];
  try {
    ollamaVectors = await ollama.embed(ITEMS);
  } catch (error) {
    console.error(
      `Ollama is not reachable (model bge-m3, ${process.env.OLLAMA_HOST ?? "http://localhost:11434"}); start Ollama and pull bge-m3, then re-run.`,
    );
    console.error(error instanceof Error ? error.message : String(error));
    return;
  }

  let cloudflareVectors: number[][];
  try {
    cloudflareVectors = await cloudflare.embed(ITEMS);
  } catch (error) {
    console.error("Cloudflare embedding request failed; parity was not measured.");
    console.error(error instanceof Error ? error.message : String(error));
    return;
  }

  console.log(
    `Ollama: ${ollama.model} (${ollama.dimensions}) | Cloudflare: ${cloudflare.model} (${cloudflare.dimensions})`,
  );
  console.log(`items: ${ITEMS.length} (${QUESTIONS.length} questions, ${SNIPPETS.length} snippets)`);

  const similarities: number[] = [];

  for (let index = 0; index < ITEMS.length; index += 1) {
    const left = ollamaVectors[index];
    const right = cloudflareVectors[index];

    if (!left || !right) {
      console.log(`[${index + 1}] missing vector for ${label(ITEMS[index] ?? "")}`);
      continue;
    }

    const similarity = cosineSimilarity(left, right);

    similarities.push(similarity);

    console.log(
      `[${index + 1}] cosine=${similarity.toFixed(6)}  ${label(ITEMS[index] ?? "")}`,
    );
  }

  const finite = similarities.filter((value) => Number.isFinite(value));
  const mean =
    finite.length > 0
      ? finite.reduce((sum, value) => sum + value, 0) / finite.length
      : Number.NaN;
  const minimum = finite.length > 0 ? Math.min(...finite) : Number.NaN;

  console.log(`mean cosine: ${mean.toFixed(6)}`);
  console.log(`minimum cosine: ${minimum.toFixed(6)}`);
}

main().catch((error) => {
  // Diagnostic: always exit 0, even on an unexpected failure.
  console.error(
    "embedding parity diagnostic failed:",
    error instanceof Error ? error.message : String(error),
  );
});
