import ollama, { Ollama } from "ollama";

import type {
  GenerationProvider,
  GenerationProviderRequest,
  GenerationProviderResponse,
  GenerationThink,
} from "./provider";

export interface OllamaProviderOptions {
  model: string;
  /**
   * Ollama server base URL (e.g. http://ollama:11434).
   * Falls back to the `OLLAMA_HOST` env var, then to the `ollama`
   * package default (http://127.0.0.1:11434).
   * Must be configurable: inside Docker `localhost`/`127.0.0.1`
   * points at the web container, not the Ollama host.
   */
  host?: string;
  /**
   * Ollama reasoning mode. Defaults to `false` so thinking models (e.g.
   * `gemma4:e2b`) do not burn their token budget on a long internal trace.
   * Override with `true`, `"low"`, `"medium"`, or `"high"` when desired.
   */
  think?: GenerationThink;
  /** Fail a generation after this many milliseconds instead of waiting forever. */
  timeoutMs?: number;
}

function resolveHost(explicitHost?: string): string | undefined {
  const host = explicitHost ?? process.env.OLLAMA_HOST;

  return host?.trim() ? host.trim() : undefined;
}

const DEFAULT_TIMEOUT_MS = 120_000;

export class OllamaGenerationProvider implements GenerationProvider {
  readonly model: string;

  private readonly client: Pick<typeof ollama, "chat">;

  private readonly think: GenerationThink;

  private readonly timeoutMs: number;

  constructor(options: OllamaProviderOptions) {
    const model = options.model.trim();

    if (!model) {
      throw new Error("Ollama generation model cannot be empty.");
    }

    this.model = model;
    this.think = options.think ?? false;

    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    this.timeoutMs =
      Number.isFinite(timeoutMs) && timeoutMs > 0
        ? timeoutMs
        : DEFAULT_TIMEOUT_MS;

    const host = resolveHost(options.host);

    // Use the default singleton when no host is configured so existing
    // call sites and unit-test mocks keep working unchanged.
    this.client = host ? new Ollama({ host }) : ollama;
  }

  async generate(
    request: GenerationProviderRequest,
  ): Promise<GenerationProviderResponse> {
    const startedAt = Date.now();

    let timer: ReturnType<typeof setTimeout> | undefined;

    const response = await Promise.race([
      this.client.chat({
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

        // Thinking models (e.g. gemma4:e2b) otherwise spend most of their
        // token budget on an internal trace before producing any content.
        // Per-request overrides are still honored.
        think: request.think ?? this.think,

        options: {
          ...(request.temperature !== undefined
            ? {
                temperature: request.temperature,
              }
            : {}),

          ...(request.maxTokens !== undefined
            ? {
                num_predict: request.maxTokens,
              }
            : {}),
        },
      }),

      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                `Ollama generation timed out after ${this.timeoutMs}ms.`,
              ),
            ),
          this.timeoutMs,
        );
      }),
    ]).finally(() => {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    });

    const answer = response.message?.content?.trim();

    if (!answer) {
      throw new Error("Ollama generation returned an empty response.");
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
