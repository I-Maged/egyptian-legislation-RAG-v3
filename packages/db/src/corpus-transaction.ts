export const DEFAULT_CORPUS_LOAD_TRANSACTION_TIMEOUT_MS = 60_000;
export const DEFAULT_CORPUS_LOAD_TRANSACTION_MAX_WAIT_MS = 10_000;

export type CorpusTransactionEnv = Record<string, string | undefined>;

export interface CorpusTransactionOptions {
  timeout: number;
  maxWait: number;
}

function positiveInteger(
  env: CorpusTransactionEnv,
  name: string,
  fallback: number,
): number {
  const raw = env[name]?.trim();

  if (!raw) {
    return fallback;
  }

  const parsed = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;

  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer, got "${raw}"`);
  }

  return parsed;
}

export function resolveCorpusTransactionOptions(
  env: CorpusTransactionEnv = process.env,
): CorpusTransactionOptions {
  return {
    timeout: positiveInteger(
      env,
      "CORPUS_LOAD_TRANSACTION_TIMEOUT_MS",
      DEFAULT_CORPUS_LOAD_TRANSACTION_TIMEOUT_MS,
    ),
    maxWait: positiveInteger(
      env,
      "CORPUS_LOAD_TRANSACTION_MAX_WAIT_MS",
      DEFAULT_CORPUS_LOAD_TRANSACTION_MAX_WAIT_MS,
    ),
  };
}
