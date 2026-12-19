/**
 * Shared error vocabulary for model configuration and provider calls.
 *
 * Messages are short and safe to log: they never include API keys, request
 * bodies, or URLs with credentials. Raw provider response text belongs on
 * `cause`, not on `message`.
 */

export class ModelConfigError extends Error {
  constructor(problems: string | readonly string[]) {
    super(
      typeof problems === "string"
        ? problems
        : ["Invalid model configuration:", ...problems.map((problem) => `- ${problem}`)].join(
            "\n",
          ),
    );

    this.name = "ModelConfigError";
  }
}

export class ProviderRateLimitError extends Error {
  readonly provider: string;

  readonly retryAfterSeconds: number | undefined;

  constructor(provider: string, retryAfterSeconds?: number) {
    super(`${provider} rate limit exceeded.`);

    this.name = "ProviderRateLimitError";
    this.provider = provider;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface ProviderRequestErrorOptions {
  status?: number;
  cause?: unknown;
}

export class ProviderRequestError extends Error {
  readonly provider: string;

  readonly status: number | undefined;

  constructor(
    provider: string,
    message: string,
    options: ProviderRequestErrorOptions = {},
  ) {
    super(
      message,
      options.cause === undefined ? undefined : { cause: options.cause },
    );

    this.name = "ProviderRequestError";
    this.provider = provider;
    this.status = options.status;
  }
}
