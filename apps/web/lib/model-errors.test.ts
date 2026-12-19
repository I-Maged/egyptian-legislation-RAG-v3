import { describe, expect, it } from "vitest";

import {
  ModelConfigError,
  ProviderRateLimitError,
} from "@egyptian-law/core/errors";

import {
  PROVIDER_BUSY_MESSAGE,
  SERVICE_UNAVAILABLE_MESSAGE,
  toModelErrorResponse,
} from "./model-errors";

describe("toModelErrorResponse", () => {
  it("maps a provider rate limit to 429 with the busy message", () => {
    expect(toModelErrorResponse(new ProviderRateLimitError("gemini"))).toEqual({
      status: 429,
      error: PROVIDER_BUSY_MESSAGE,
    });

    expect(
      toModelErrorResponse(new ProviderRateLimitError("cloudflare", 15)),
    ).toEqual({
      status: 429,
      error: PROVIDER_BUSY_MESSAGE,
    });
  });

  it("maps an invalid model config to 503 with the unavailable message", () => {
    const response = toModelErrorResponse(
      new ModelConfigError(["GENERATION_MODEL: must be set."]),
    );

    expect(response).toEqual({
      status: 503,
      error: SERVICE_UNAVAILABLE_MESSAGE,
    });
    expect(response?.error).not.toContain("GENERATION_MODEL");
  });

  it("returns null for an unrelated error", () => {
    expect(toModelErrorResponse(new Error("ollama down"))).toBeNull();
    expect(toModelErrorResponse("not an error")).toBeNull();
  });

  it("keeps the fixed client-facing messages", () => {
    expect(PROVIDER_BUSY_MESSAGE).toBe(
      "الخدمة مشغولة الآن بسبب ضغط على النموذج. حاول مرة أخرى بعد قليل.",
    );
    expect(SERVICE_UNAVAILABLE_MESSAGE).toBe("الخدمة غير متاحة حاليًا.");
  });
});
