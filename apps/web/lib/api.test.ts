import { afterEach, describe, expect, it, vi } from "vitest";

import { ChatRequestError, deriveChatTitle, sendChatMessage } from "./api";

afterEach(() => {
  vi.unstubAllGlobals();
});

function mockResponse(status: number, body: unknown, empty = false): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: empty
      ? vi.fn().mockRejectedValue(new SyntaxError("Unexpected end of JSON input"))
      : vi.fn().mockResolvedValue(body),
  } as unknown as Response;
}

describe("sendChatMessage", () => {
  it("throws a ChatRequestError instead of a JSON parse error on an empty 504", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(mockResponse(504, null, true)),
    );

    const error = await sendChatMessage("سؤال").catch((caught) => caught);

    expect(error).toBeInstanceOf(ChatRequestError);
    expect(error).toMatchObject({ status: 504 });
    expect(error.message).toBe("Failed to get an answer.");
  });

  it("returns the parsed payload on success", async () => {
    const payload = {
      answer: "إجابة [1].",
      citations: [],
      generation: { model: "test", durationMs: 1 },
    };

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(mockResponse(200, payload)));

    await expect(sendChatMessage("سؤال")).resolves.toEqual(payload);
  });

  it("uses the server's error message when one is available", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(mockResponse(500, { error: "تعذر الإجابة" })),
    );

    await expect(sendChatMessage("سؤال")).rejects.toMatchObject({
      status: 500,
      message: "تعذر الإجابة",
    });
  });
});

describe("deriveChatTitle", () => {
  it("matches the chat route title, including truncation", () => {
    expect(deriveChatTitle("سؤال قصير")).toBe("سؤال قصير");

    const long = "س".repeat(100);

    expect(deriveChatTitle(long)).toBe(`${"س".repeat(60)}…`);
  });
});
