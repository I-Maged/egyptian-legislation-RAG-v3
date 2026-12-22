// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@egyptian-law/db", () => ({ consume: vi.fn() }));

import { headers } from "next/headers";

import { consume } from "@egyptian-law/db";

import {
  RATE_LIMIT_CONFIG_ERROR,
  RATE_LIMIT_MESSAGE,
  RATE_LIMITS,
  enforceRateLimit,
  enforceSignIn,
  getClientIp,
} from "./rate-limit";

const mockedHeaders = vi.mocked(headers);
const mockedConsume = vi.mocked(consume);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("TRUST_PROXY_HEADERS", "");
  mockedHeaders.mockResolvedValue(new Headers() as never);
  mockedConsume.mockResolvedValue(true);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("getClientIp", () => {
  it("trusts the Vercel header, not a caller-supplied forwarding chain", () => {
    vi.stubEnv("VERCEL", "1");

    const ip = getClientIp(
      new Headers({
        "x-vercel-forwarded-for": "203.0.113.10",
        "x-forwarded-for": "1.2.3.4, 5.6.7.8",
      }),
    );

    expect(ip).toBe("203.0.113.10");
  });

  it("takes the last hop of the platform header, never the first", () => {
    vi.stubEnv("VERCEL", "1");

    expect(
      getClientIp(
        new Headers({ "x-vercel-forwarded-for": "1.1.1.1, 203.0.113.10" }),
      ),
    ).toBe("203.0.113.10");
  });

  it("ignores the Vercel header unless actually running on Vercel", () => {
    const requestHeaders = new Headers({
      "x-vercel-forwarded-for": "203.0.113.10",
      "x-forwarded-for": "198.51.100.7",
    });

    expect(getClientIp(requestHeaders)).toBeNull();

    vi.stubEnv("TRUST_PROXY_HEADERS", "true");
    expect(getClientIp(requestHeaders)).toBe("198.51.100.7");

    vi.stubEnv("VERCEL", "1");
    expect(getClientIp(requestHeaders)).toBe("203.0.113.10");
  });

  it("ignores x-forwarded-for unless proxy trust is explicitly enabled", () => {
    expect(getClientIp(new Headers({ "x-forwarded-for": "1.2.3.4" }))).toBeNull();

    vi.stubEnv("TRUST_PROXY_HEADERS", "true");

    expect(
      getClientIp(
        new Headers({ "x-forwarded-for": "1.2.3.4, 203.0.113.10" }),
      ),
    ).toBe("203.0.113.10");
  });

  it.each([
    ["abcdef", null],
    ["1:2", null],
    ["[::1]:3000", "::1"],
    ["203.0.113.10:5000", "203.0.113.10"],
    ["2001:db8::1", "2001:db8::1"],
  ] as const)("normalizes and validates %s", (raw, expected) => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "true");

    expect(getClientIp(new Headers({ "x-forwarded-for": raw }))).toBe(expected);
  });

  it("rejects malformed platform values", () => {
    vi.stubEnv("VERCEL", "1");

    expect(
      getClientIp(new Headers({ "x-vercel-forwarded-for": "not-an-ip; drop" })),
    ).toBeNull();
  });
});

describe("enforceRateLimit", () => {
  it("passes under the limit and returns a bare 429 over it", async () => {
    mockedConsume.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    expect(await enforceRateLimit("signUp")).toEqual({ ok: true });

    const result = await enforceRateLimit("signUp");

    expect(result).toEqual({
      ok: false,
      error: RATE_LIMIT_MESSAGE,
      status: 429,
    });
  });

  it("keys by a hashed, namespaced identity with the configured budget", async () => {
    vi.stubEnv("VERCEL", "1");
    mockedHeaders.mockResolvedValue(
      new Headers({ "x-vercel-forwarded-for": "203.0.113.10" }) as never,
    );

    expect(await enforceRateLimit("signIn")).toEqual({ ok: true });

    const [key, limit, windowMs] = mockedConsume.mock.calls[0]!;

    expect(key).toMatch(/^signIn:[0-9a-f]{24}$/);
    expect(key).not.toContain("203.0.113.10");
    expect(limit).toBe(RATE_LIMITS.signIn.limit);
    expect(windowMs).toBe(RATE_LIMITS.signIn.windowMs);
  });

  it("uses a user key for signed-in chat without needing an IP", async () => {
    vi.stubEnv("NODE_ENV", "production");

    expect(await enforceRateLimit("chatUser", "user-1")).toEqual({ ok: true });
    expect(mockedConsume.mock.calls[0]![0]).toMatch(/^chatUser:[0-9a-f]{24}$/);
  });

  it("uses a separate per-user bucket for conversation reads", async () => {
    vi.stubEnv("NODE_ENV", "production");

    expect(await enforceRateLimit("conversationRead", "user-1")).toEqual({
      ok: true,
    });
    expect(mockedConsume.mock.calls[0]![0]).toMatch(
      /^conversationRead:[0-9a-f]{24}$/,
    );
    expect(mockedConsume.mock.calls[0]![1]).toBe(
      RATE_LIMITS.conversationRead.limit,
    );
    expect(mockedConsume.mock.calls[0]![2]).toBe(
      RATE_LIMITS.conversationRead.windowMs,
    );
    expect(mockedConsume.mock.calls[0]![0]).not.toContain("user-1");
  });

  it("requires a user id for conversation reads", async () => {
    await expect(enforceRateLimit("conversationRead")).rejects.toThrow(
      "conversationRead requires a user id",
    );
    expect(mockedConsume).not.toHaveBeenCalled();
  });

  it.each(["signUp", "signIn", "chatIp"] as const)(
    "fails closed for %s when production has no trusted IP",
    async (scope) => {
      vi.stubEnv("NODE_ENV", "production");
      mockedHeaders.mockResolvedValue(
        new Headers({ "x-vercel-forwarded-for": "203.0.113.10" }) as never,
      );

      const result = await enforceRateLimit(scope);

      expect(result).toEqual({
        ok: false,
        error: RATE_LIMIT_CONFIG_ERROR,
        status: 503,
      });
      expect(mockedConsume).not.toHaveBeenCalled();
    },
  );

  it("fails closed when the limiter itself throws", async () => {
    mockedConsume.mockRejectedValue(new Error("database down"));

    expect(await enforceRateLimit("chatIp")).toEqual({
      ok: false,
      error: RATE_LIMIT_MESSAGE,
      status: 429,
    });
  });
});

describe("enforceSignIn", () => {
  beforeEach(() => {
    vi.stubEnv("VERCEL", "1");
    mockedHeaders.mockResolvedValue(
      new Headers({ "x-vercel-forwarded-for": "203.0.113.10" }) as never,
    );
  });

  it("enforces an IP+email key and a looser IP-only ceiling", async () => {
    expect(await enforceSignIn("Maged@Example.com")).toEqual({ ok: true });

    const calls = mockedConsume.mock.calls;

    expect(calls).toHaveLength(2);
    expect(calls[0]![0]).toMatch(/^signIn:[0-9a-f]{24}$/);
    expect(calls[0]![1]).toBe(RATE_LIMITS.signIn.limit);
    expect(calls[0]![2]).toBe(RATE_LIMITS.signIn.windowMs);
    expect(calls[1]![0]).toMatch(/^signInIp:[0-9a-f]{24}$/);
    expect(calls[1]![1]).toBe(RATE_LIMITS.signInIp.limit);
    expect(calls[1]![2]).toBe(RATE_LIMITS.signInIp.windowMs);
    expect(calls.every(([key]) => !String(key).toLowerCase().includes("maged"))).toBe(true);
  });

  it("normalizes email before hashing so case/space variants share a key", async () => {
    await enforceSignIn("  Maged@Example.COM  ");
    const firstKey = mockedConsume.mock.calls[0]![0];

    vi.clearAllMocks();
    mockedConsume.mockResolvedValue(true);

    await enforceSignIn("maged@example.com");
    const secondKey = mockedConsume.mock.calls[0]![0];

    expect(secondKey).toBe(firstKey);
  });

  it("returns 429 when the IP+email key trips but the ceiling allows", async () => {
    mockedConsume.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    expect(await enforceSignIn("user@example.com")).toEqual({
      ok: false,
      error: RATE_LIMIT_MESSAGE,
      status: 429,
    });
    expect(mockedConsume).toHaveBeenCalledTimes(2);
  });

  it("returns 429 when the ceiling trips but the IP+email key allows", async () => {
    mockedConsume.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    expect(await enforceSignIn("user@example.com")).toEqual({
      ok: false,
      error: RATE_LIMIT_MESSAGE,
      status: 429,
    });
    expect(mockedConsume).toHaveBeenCalledTimes(2);
  });

  it("never logs the email", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mockedConsume.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    await enforceSignIn("Secret.User@Example.com");

    const logged = JSON.stringify([...warn.mock.calls, ...error.mock.calls]);

    expect(logged).not.toMatch(/secret/i);
  });
});
