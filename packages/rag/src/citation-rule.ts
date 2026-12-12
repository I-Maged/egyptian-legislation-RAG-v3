/**
 * The single source of truth for citation formatting.
 *
 * Every prompt builder in this package interpolates this constant. Do not
 * restate the rule in a prompt template: a second copy drifted out of sync in
 * the past and made the server discard real citations.
 */
export const CITATION_FORMAT_RULE =
  "عند الاستناد إلى مصدر، اكتب داخل الأقواس المربعة رقم المصدر كما هو ظاهر في السياق المسترجع، مثل [1] أو [2]، بأرقام ASCII فقط. لا تكتب داخل الأقواس رقم مادة ولا رقم صفحة ولا أي معرّف آخر، حتى لو ظهر هذا الرقم في نص السياق؛ اكتب رقم المادة خارج الأقواس، مثل: «المادة 241 وفقًا لـ [1]». بيانات المصدر الأخرى تُعرض في بطاقة المصدر ولا تُكتب داخل القوسين.";
