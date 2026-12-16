import { getCorpusAnalytics } from "@egyptian-law/db";
import { corpusFacts } from "@egyptian-law/evaluation";

import Chat from "../components/chat";

// The headline numbers come from the live database, so the home page must not
// be prerendered at `next build` time (the builder has no database).
export const dynamic = "force-dynamic";

export default async function HomePage() {
  let analytics: Awaited<ReturnType<typeof getCorpusAnalytics>> | undefined;

  try {
    analytics = await getCorpusAnalytics();
  } catch (error) {
    // The chat is still useful without the headline line when Postgres is down.
    console.error("home: corpus analytics unavailable", error);
  }

  return (
    <Chat
      corpusFacts={
        analytics
          ? {
              lawCount: analytics.lawCount,
              indexedChunkCount: analytics.embeddingCount,
              evaluationQuestionCount: corpusFacts.evaluationQuestionCount,
              verifiedCitationCount: corpusFacts.verifiedCitationCount,
            }
          : undefined
      }
    />
  );
}
