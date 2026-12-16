import { getCorpusAnalytics } from "@egyptian-law/db";
import { corpusFacts } from "@egyptian-law/evaluation";

import Chat from "./components/chat";

// The headline numbers come from the live database, so the home page must not
// be prerendered at `next build` time (the builder has no database).
export const dynamic = "force-dynamic";

export default async function HomePage() {
  const analytics = await getCorpusAnalytics();

  return (
    <Chat
      corpusFacts={{
        lawCount: analytics.lawCount,
        indexedChunkCount: analytics.embeddingCount,
        evaluationQuestionCount: corpusFacts.evaluationQuestionCount,
        verifiedCitationCount: corpusFacts.verifiedCitationCount,
      }}
    />
  );
}
