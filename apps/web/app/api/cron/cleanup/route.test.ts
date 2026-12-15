// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@egyptian-law/db", () => ({
  deleteStaleRateLimits: vi.fn(),
  deleteExpiredSessions: vi.fn(),
}));

import { deleteExpiredSessions, deleteStaleRateLimits } from "@egyptian-law/db";

import { POST } from "./route";

const mockedDeleteRateLimits = vi.mocked(deleteStaleRateLimits);
const mockedDeleteSessions = vi.mocked(deleteExpiredSessions);

function request(authorization?: string) {
  return new Request("http://localhost/api/cron/cleanup", {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedDeleteRateLimits.mockResolvedValue(2);
  mockedDeleteSessions.mockResolvedValue(3);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/cron/cleanup", () => {
  it("fails closed when CRON_SECRET is absent", async () => {
    vi.stubEnv("CRON_SECRET", undefined);

    const response = await POST(request("Bearer anything"));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
    expect(mockedDeleteRateLimits).not.toHaveBeenCalled();
    expect(mockedDeleteSessions).not.toHaveBeenCalled();
  });

  it("fails closed when CRON_SECRET is empty", async () => {
    vi.stubEnv("CRON_SECRET", "");

    const response = await POST(request("Bearer anything"));

    expect(response.status).toBe(403);
    expect(mockedDeleteSessions).not.toHaveBeenCalled();
  });

  it("rejects a wrong bearer secret", async () => {
    vi.stubEnv("CRON_SECRET", "expected-secret");

    const response = await POST(request("Bearer wrong-secret"));

    expect(response.status).toBe(403);
    expect(mockedDeleteRateLimits).not.toHaveBeenCalled();
    expect(mockedDeleteSessions).not.toHaveBeenCalled();
  });

  it("deletes both tables with the correct secret", async () => {
    vi.stubEnv("CRON_SECRET", "expected-secret");

    const response = await POST(request("Bearer expected-secret"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      rateLimitsDeleted: 2,
      sessionsDeleted: 3,
    });
    expect(mockedDeleteRateLimits).toHaveBeenCalledTimes(1);
    expect(mockedDeleteSessions).toHaveBeenCalledTimes(1);

    const rateLimitCutoff = mockedDeleteRateLimits.mock.calls[0]![0];
    const sessionCutoff = mockedDeleteSessions.mock.calls[0]![0];

    // Counters are kept well past their one-hour window; sessions are deleted
    // as soon as they expire.
    expect(rateLimitCutoff.getTime()).toBeLessThan(Date.now() - 23 * 60 * 60_000);
    expect(sessionCutoff.getTime()).toBeGreaterThan(Date.now() - 60_000);
  });
});
