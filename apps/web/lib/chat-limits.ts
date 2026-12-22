/** Shared server/client ceiling for a chat question. */
export const MAX_CHAT_QUERY_LENGTH = 1000;

/** Show the character counter once the question reaches roughly 80% of the limit. */
export const CHAT_QUERY_COUNTER_THRESHOLD = Math.ceil(
  MAX_CHAT_QUERY_LENGTH * 0.8,
);

export const CHAT_QUERY_TOO_LONG_MESSAGE = `السؤال طويل جدًا. الحد الأقصى ${MAX_CHAT_QUERY_LENGTH} حرف.`;
