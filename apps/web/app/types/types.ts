export type ChatBody = {
  query?: unknown;
  lawDocumentId?: unknown;
  conversationId?: unknown;
};

export type Citation = {
  id: string;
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
};

export type MessageFeedbackType = "POSITIVE" | "NEGATIVE";

export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  citationsDegraded?: boolean;
  droppedCitationCount?: number;
  droppedCitationIds?: string[];
  persistedId?: string;
  feedback?: MessageFeedbackType | null;
  guest?: boolean;
};
