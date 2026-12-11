/**
 * Ollama reasoning mode for generation-capable models.
 *
 * Thinking models (e.g. `gemma4:e2b`) otherwise spend their token budget on a
 * long internal reasoning trace before answering, which makes requests appear
 * to hang. `false` keeps them responsive; `low`/`medium`/`high` allow a bounded
 * amount of reasoning when more deliberate answers are wanted.
 */
export type GenerationThink = boolean | "high" | "medium" | "low";

export interface GenerationProviderRequest {
  prompt: string;
  system?: string;
  temperature?: number;
  maxTokens?: number;
  think?: GenerationThink;
}

export interface GenerationProviderMetadata {
  model: string;
  durationMs: number;
}

export interface GenerationProviderResponse {
  answer: string;
  metadata: GenerationProviderMetadata;
}

export interface GenerationProvider {
  readonly model: string;

  generate(
    request: GenerationProviderRequest,
  ): Promise<GenerationProviderResponse>;
}
