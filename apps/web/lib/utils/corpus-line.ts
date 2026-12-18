export interface CorpusFacts {
  indexedChunkCount: number;
  evaluationQuestionCount: number;
  verifiedCitationCount: number;
}

type NounForms = {
  one: string;
  two: string;
  few: string;
  many: string;
};

const CHUNK: NounForms = {
  one: "مادة مفهرسة",
  two: "مادتان مفهرستان",
  few: "مواد مفهرسة",
  many: "مادة مفهرسة",
};

const QUESTION: NounForms = {
  one: "سؤال",
  two: "سؤالان",
  few: "أسئلة",
  many: "سؤال",
};

const CITATION: NounForms = {
  one: "استشهاد موثّق",
  two: "استشهادان موثّقان",
  few: "استشهادات موثّقة",
  many: "استشهاد موثّق",
};

function nounFor(count: number, forms: NounForms): string {
  if (count === 1) return forms.one;
  if (count === 2) return forms.two;
  if (count >= 3 && count <= 10) return forms.few;
  return forms.many;
}

function counted(count: number, forms: NounForms): string {
  return `${count.toLocaleString("ar-EG")} ${nounFor(count, forms)}`;
}

/** Returns null when there is nothing worth showing, so no line is rendered. */
export function buildCorpusLine(facts: CorpusFacts): string | null {
  const corpus: string[] = [];
  const evaluation: string[] = [];

  if (facts.indexedChunkCount > 0) {
    // The corpus is three laws; law_documents rows are documents, not laws.
    corpus.push("ثلاثة قوانين (العمل، والمالية العامة، والأحوال الشخصية)");
    corpus.push(counted(facts.indexedChunkCount, CHUNK));
  }
  if (facts.evaluationQuestionCount > 0) {
    evaluation.push(counted(facts.evaluationQuestionCount, QUESTION));
  }
  if (facts.verifiedCitationCount > 0) {
    evaluation.push(counted(facts.verifiedCitationCount, CITATION));
  }

  const clauses: string[] = [];

  if (corpus.length > 0) {
    clauses.push(`تغطي قاعدة المعرفة ${corpus.join(" و")}.`);
  }
  if (evaluation.length > 0) {
    clauses.push(`ومجموعة التقييم ${evaluation.join(" و")}.`);
  }

  return clauses.length > 0 ? clauses.join(" ") : null;
}
