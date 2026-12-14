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
  getClientIp,
} from "./rate-limit";

const mockedHeaders = vi.mocked(headers);
const mockedConsume = vi.mocked(consume);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("TRUST_PROXY_HEADERS", "");
  mockedHeaders.mockResolvedValue(new Headers() as never);
  mockedConsume.mockResolvedValue(true);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getClientIp", () => {
  it("trusts the Vercel header, not a caller-supplied forwarding chain", () => {
    const ip = getClientIp(
      new Headers({
        "x-vercel-forwarded-for": "203.0.113.10",
        "x-forwarded-for": "1.2.3.4, 5.6.7.8",
      }),
    );

    expect(ip).toBe("203.0.113.10");
  });

  it("takes the last hop of the platform header, never the first", () => {
    expect(
      getClientIp(
        new Headers({ "x-vercel-forwarded-for": "1.1.1.1, 203.0.113.10" }),
      ),
    ).toBe("203.0.113.10");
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

  it("rejects malformed values", () => {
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

  it("fails closed with a config error when production has no trusted IP", async () => {
    vi.stubEnv("NODE_ENV", "production");
    mockedHeaders.mockResolvedValue(
      new Headers({ "x-forwarded-for": "1.2.3.4" }) as never,
    );

    const result = await enforceRateLimit("signUp");

    expect(result).toEqual({
      ok: false,
      error: RATE_LIMIT_CONFIG_ERROR,
      status: 503,
    });
    expect(mockedConsume).not.toHaveBeenCalled();
  });

  it("fails closed when the limiter itself throws", async () => {
    mockedConsume.mockRejectedValue(new Error("database down"));

    expect(await enforceRateLimit("chatIp")).toEqual({
      ok: false,
      error: RATE_LIMIT_MESSAGE,
      status: 429,
    });
  });
});
