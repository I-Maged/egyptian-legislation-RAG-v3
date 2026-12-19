import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ModelConfigError,
  ProviderRateLimitError,
  ProviderRequestError,
} from "@egyptian-law/core/errors";

import { CloudflareEmbeddingProvider } from "./cloudflare-provider";

describe("CloudflareEmbeddingProvider", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("uses the Workers AI bge-m3 model and 1024 dimensions by default", () => {
    const provider = new CloudflareEmbeddingProvider({
      accountId: "acct-123",
      apiToken: "cf-token",
    });

    expect(provider.model).toBe("@cf/baai/bge-m3");
    expect(provider.dimensions).toBe(1024);
  });

  it("posts the input array to the account-scoped endpoint with the bearer token", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [
              { embedding: [0.1, 0.2], index: 0 },
              { embedding: [0.5, 0.6], index: 1 },
            ],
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

    const provider = new CloudflareEmbeddingProvider({
      accountId: "acct-123",
      apiToken: "cf-token",
      dimensions: 2,
    });

    const result = await provider.embed(["النص الأول", "النص الثاني"]);

    expect(result).toEqual([
      [0.1, 0.2],
      [0.5, 0.6],
    ]);

    expect(fetch).toHaveBeenCalledTimes(1);

    const [url, init] = vi.mocked(fetch).mock.calls[0]!;

    expect(url).toBe(
      "https://api.cloudflare.com/client/v4/accounts/acct-123/ai/v1/embeddings",
    );
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({
      Authorization: "Bearer cf-token",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      model: "@cf/baai/bge-m3",
      input: ["النص الأول", "النص الثاني"],
    });
  });

  it("orders embeddings by index when present", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [
              { embedding: [0.5, 0.6], index: 1 },
              { embedding: [0.1, 0.2], index: 0 },
            ],
          }),
          { status: 200 },
        ),
      ),
    );

    const provider = new CloudflareEmbeddingProvider({
      accountId: "acct-123",
      apiToken: "cf-token",
      dimensions: 2,
    });

    const result = await provider.embed(["النص الأول", "النص الثاني"]);

    expect(result).toEqual([
      [0.1, 0.2],
      [0.5, 0.6],
    ]);
  });

  it("rejects a response with the wrong number of embeddings", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [{ embedding: [0.1, 0.2], index: 0 }],
          }),
          { status: 200 },
        ),
      ),
    );

    const provider = new CloudflareEmbeddingProvider({
      accountId: "acct-123",
      apiToken: "cf-token",
      dimensions: 2,
    });

    await expect(
      provider.embed(["النص الأول", "النص الثاني"]),
    ).rejects.toThrow(/2 inputs/);
  });

  it("rejects an embedding with the wrong dimensions", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [{ embedding: [0.1, 0.2], index: 0 }],
          }),
          { status: 200 },
        ),
      ),
    );

    const provider = new CloudflareEmbeddingProvider({
      accountId: "acct-123",
      apiToken: "cf-token",
    });

    await expect(provider.embed(["النص الأول"])).rejects.toThrow(
      /expected 1024/,
    );
  });

  it("rejects non-finite values through the shared validator", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [{ embedding: [0.1, null, 0.3, 0.4], index: 0 }],
          }),
          { status: 200 },
        ),
      ),
    );

    const provider = new CloudflareEmbeddingProvider({
      accountId: "acct-123",
      apiToken: "cf-token",
      dimensions: 4,
    });

    await expect(provider.embed(["النص"])).rejects.toThrow(/non-finite/);
  });

  it("maps 429 to a ProviderRateLimitError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("rate limited", {
          status: 429,
        }),
      ),
    );

    const provider = new CloudflareEmbeddingProvider({
      accountId: "acct-123",
      apiToken: "cf-token",
    });

    const error = await provider
      .embed(["النص"])
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ProviderRateLimitError);
    expect((error as ProviderRateLimitError).provider).toBe("cloudflare");
    expect((error as Error).message).not.toContain("rate limited");
  });

  it("keeps a non-2xx response body on cause, never in the message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("upstream secret detail", {
          status: 500,
        }),
      ),
    );

    const provider = new CloudflareEmbeddingProvider({
      accountId: "acct-123",
      apiToken: "cf-token",
    });

    const error = await provider
      .embed(["النص"])
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ProviderRequestError);
    expect((error as ProviderRequestError).status).toBe(500);
    expect((error as Error).message).toContain("(500)");
    expect((error as Error).message).not.toContain("upstream secret detail");
    expect((error as Error).cause).toBe("upstream secret detail");
  });

  it("returns an empty array for empty input without calling fetch", async () => {
    const fetchMock = vi.fn();

    vi.stubGlobal("fetch", fetchMock);

    const provider = new CloudflareEmbeddingProvider({
      accountId: "acct-123",
      apiToken: "cf-token",
    });

    const result = await provider.embed([]);

    expect(result).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an empty account id or token in the constructor", () => {
    expect(
      () =>
        new CloudflareEmbeddingProvider({
          accountId: "  ",
          apiToken: "cf-token",
        }),
    ).toThrow(ModelConfigError);

    expect(
      () =>
        new CloudflareEmbeddingProvider({
          accountId: "acct-123",
          apiToken: "  ",
        }),
    ).toThrow(ModelConfigError);
  });
});
