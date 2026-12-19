import {
  ModelConfigError,
  ProviderRateLimitError,
  ProviderRequestError,
} from "@egyptian-law/core/errors";

/** Shared client-facing message when a hosted model provider is over quota. */
export const PROVIDER_BUSY_MESSAGE =
  "الخدمة مشغولة الآن بسبب ضغط على النموذج. حاول مرة أخرى بعد قليل.";

/** Shared client-facing message for an invalid server model configuration. */
export const SERVICE_UNAVAILABLE_MESSAGE = "الخدمة غير متاحة حاليًا.";

/**
 * Map model/provider errors to a safe client response. Configuration details
 * stay on the server (the full error is logged by the caller); the body only
 * carries the fixed message.
 */
export function toModelErrorResponse(
  error: unknown,
): { status: 429 | 503; error: string; retryAfterSeconds?: number } | null {
  if (error instanceof ProviderRateLimitError) {
    return {
      status: 429,
      error: PROVIDER_BUSY_MESSAGE,
      ...(error.retryAfterSeconds !== undefined
        ? { retryAfterSeconds: error.retryAfterSeconds }
        : {}),
    };
  }

  if (
    error instanceof ModelConfigError ||
    error instanceof ProviderRequestError
  ) {
    return { status: 503, error: SERVICE_UNAVAILABLE_MESSAGE };
  }

  return null;
}
