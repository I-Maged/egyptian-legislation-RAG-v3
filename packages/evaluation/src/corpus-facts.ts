import { financialLawGoldCorrectedDraft } from "./datasets/financial-law-gold-corrections";
import { labourLawGoldCorrectedDraft } from "./datasets/labour-law-gold-corrections";
import { personalAffairsLawGoldCorrectedDraft } from "./datasets/personal-affairs-law-gold-corrections";

/**
 * Headline numbers for the public landing page, derived once when this module
 * loads from the corrected gold datasets. The app imports only this object, so
 * it never bundles the question text or the dataset shape.
 */
const goldDrafts = [
  ...labourLawGoldCorrectedDraft,
  ...financialLawGoldCorrectedDraft,
  ...personalAffairsLawGoldCorrectedDraft,
];

function hasVerifiedArticleReference(
  item: (typeof goldDrafts)[number],
): boolean {
  if ("relevantArticleNumbers" in item) {
    return Boolean(item.relevantArticleNumbers?.[0]?.trim());
  }

  return Boolean(item.relevantSources?.[0]?.articleNumber?.trim());
}

export const corpusFacts = {
  evaluationQuestionCount: goldDrafts.length,
  verifiedCitationCount: goldDrafts.filter(hasVerifiedArticleReference).length,
} as const;
