import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ModelConfigError,
  ProviderRateLimitError,
  ProviderRequestError,
} from "@egyptian-law/core/errors";

import { GeminiGenerationProvider } from "./gemini-provider";

describe("GeminiGenerationProvider", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("sends the OpenAI-compatible chat completion request", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "  الإجابة القانونية [1]  " } }],
          }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
            },
          },
        ),
      ),
    );

    const provider = new GeminiGenerationProvider({
      apiKey: "test-key",
      model: "gemini-2.5-flash",
      baseUrl: "https://example.test/v1beta/openai/",
    });

    const result = await provider.generate({
      system: "أنت مساعد قانوني.",
      prompt: "ما هو قانون العمل؟",
      temperature: 0.2,
      maxTokens: 400,
      think: "high",
    });

    expect(result.answer).toBe("الإجابة القانونية [1]");
    expect(result.metadata.model).toBe("gemini-2.5-flash");
    expect(result.metadata.durationMs).toBeGreaterThanOrEqual(0);

    expect(fetch).toHaveBeenCalledTimes(1);

    const [url, init] = vi.mocked(fetch).mock.calls[0]!;

    expect(url).toBe("https://example.test/v1beta/openai/chat/completions");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({
      Authorization: "Bearer test-key",
      "Content-Type": "application/json",
    });

    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;

    expect(body).toEqual({
      model: "gemini-2.5-flash",
      messages: [
        {
          role: "system",
          content: "أنت مساعد قانوني.",
        },
        {
          role: "user",
          content: "ما هو قانون العمل؟",
        },
      ],
      stream: false,
      temperature: 0.2,
      max_tokens: 400,
    });
    expect(body).not.toHaveProperty("think");
    expect(body).not.toHaveProperty("options");
  });

  it("omits temperature and max_tokens when they are undefined", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "الإجابة" } }],
          }),
          { status: 200 },
        ),
      ),
    );

    const provider = new GeminiGenerationProvider({
      apiKey: "test-key",
      model: "gemini-2.5-flash",
    });

    await provider.generate({ prompt: "سؤال" });

    const [, init] = vi.mocked(fetch).mock.calls[0]!;
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;

    expect(body.model).toBe("gemini-2.5-flash");
    expect(body.messages).toEqual([{ role: "user", content: "سؤال" }]);
    expect(body).not.toHaveProperty("temperature");
    expect(body).not.toHaveProperty("max_tokens");
  });

  it("rejects an empty response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "   " } }],
          }),
          { status: 200 },
        ),
      ),
    );

    const provider = new GeminiGenerationProvider({
      apiKey: "test-key",
      model: "gemini-2.5-flash",
    });

    const error = await provider
      .generate({ prompt: "سؤال" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ProviderRequestError);
    expect((error as Error).message).toContain("empty response");
  });

  it("maps 429 to a ProviderRateLimitError with Retry-After seconds", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("quota exceeded", {
          status: 429,
          headers: {
            "Retry-After": "7",
          },
        }),
      ),
    );

    const provider = new GeminiGenerationProvider({
      apiKey: "test-key",
      model: "gemini-2.5-flash",
    });

    const error = await provider
      .generate({ prompt: "سؤال" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ProviderRateLimitError);
    expect((error as ProviderRateLimitError).provider).toBe("gemini");
    expect((error as ProviderRateLimitError).retryAfterSeconds).toBe(7);
    expect((error as Error).message).not.toContain("quota exceeded");
  });

  it("keeps a 500 response body on cause, never in the message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("upstream secret detail", {
          status: 500,
        }),
      ),
    );

    const provider = new GeminiGenerationProvider({
      apiKey: "test-key",
      model: "gemini-2.5-flash",
    });

    const error = await provider
      .generate({ prompt: "سؤال" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ProviderRequestError);
    expect((error as ProviderRequestError).status).toBe(500);
    expect((error as Error).message).toContain("(500)");
    expect((error as Error).message).not.toContain("upstream secret detail");
    expect((error as Error).cause).toBe("upstream secret detail");
  });

  it("rejects an empty key or model in the constructor", () => {
    expect(
      () =>
        new GeminiGenerationProvider({
          apiKey: "  ",
          model: "gemini-2.5-flash",
        }),
    ).toThrow(ModelConfigError);

    expect(
      () =>
        new GeminiGenerationProvider({
          apiKey: "test-key",
          model: "  ",
        }),
    ).toThrow(ModelConfigError);
  });
});
