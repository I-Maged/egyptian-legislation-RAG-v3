import {
  ModelConfigError,
  ProviderRateLimitError,
  ProviderRequestError,
} from "@egyptian-law/core/errors";

import type {
  GenerationProvider,
  GenerationProviderRequest,
  GenerationProviderResponse,
} from "./provider";

const DEFAULT_BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai";

const DEFAULT_TIMEOUT_MS = 120_000;

export interface GeminiProviderOptions {
  apiKey: string;
  model: string;
  /** OpenAI-compatible Gemini base URL. */
  baseUrl?: string;
  /** Fail a generation after this many milliseconds instead of waiting forever. */
  timeoutMs?: number;
}

interface GeminiChatResponse {
  choices?: Array<{
    message?: {
      content?: unknown;
    };
  }>;
}

/**
 * Gemini through its OpenAI-compatible endpoint.
 *
 * `GenerationProviderRequest.think` is deliberately ignored: there is no
 * `reasoning_effort` mapping in this order, so it is never sent to Gemini.
 */
export class GeminiGenerationProvider implements GenerationProvider {
  readonly model: string;

  private readonly apiKey: string;

  private readonly baseUrl: string;

  private readonly timeoutMs: number;

  constructor(options: GeminiProviderOptions) {
    const apiKey = options.apiKey.trim();
    const model = options.model.trim();

    if (!apiKey) {
      throw new ModelConfigError(
        "GEMINI_API_KEY must not be empty when GENERATION_PROVIDER=gemini.",
      );
    }

    if (!model) {
      throw new ModelConfigError(
        "GENERATION_MODEL must not be empty when GENERATION_PROVIDER=gemini.",
      );
    }

    this.apiKey = apiKey;
    this.model = model;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");

    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    this.timeoutMs =
      Number.isFinite(timeoutMs) && timeoutMs > 0
        ? timeoutMs
        : DEFAULT_TIMEOUT_MS;
  }

  async generate(
    request: GenerationProviderRequest,
  ): Promise<GenerationProviderResponse> {
    const startedAt = Date.now();

    const controller = new AbortController();

    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;

    try {
      response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            ...(request.system
              ? [
                  {
                    role: "system" as const,
                    content: request.system,
                  },
                ]
              : []),
            {
              role: "user" as const,
              content: request.prompt,
            },
          ],
          stream: false,
          ...(request.temperature !== undefined
            ? { temperature: request.temperature }
            : {}),
          ...(request.maxTokens !== undefined
            ? { max_tokens: request.maxTokens }
            : {}),
        }),
        cache: "no-store",
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new ProviderRequestError(
          "gemini",
          `Gemini generation timed out after ${this.timeoutMs}ms.`,
        );
      }

      throw new ProviderRequestError("gemini", "Gemini request failed.", {
        cause: error,
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 429) {
      throw new ProviderRateLimitError(
        "gemini",
        parseRetryAfter(response.headers.get("retry-after")),
      );
    }

    if (!response.ok) {
      const body = await response.text();

      throw new ProviderRequestError(
        "gemini",
        `Gemini request failed (${response.status}).`,
        { status: response.status, cause: body },
      );
    }

    const json = (await response.json()) as GeminiChatResponse;

    const content = json.choices?.[0]?.message?.content;

    const answer = typeof content === "string" ? content.trim() : "";

    if (!answer) {
      throw new ProviderRequestError(
        "gemini",
        "Gemini returned an empty response.",
      );
    }

    return {
      answer,
      metadata: {
        model: this.model,
        durationMs: Date.now() - startedAt,
      },
    };
  }
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) {
    return undefined;
  }

  const trimmed = value.trim();

  if (!/^\d+$/.test(trimmed)) {
    return undefined;
  }

  const seconds = Number.parseInt(trimmed, 10);

  return Number.isInteger(seconds) ? seconds : undefined;
}
