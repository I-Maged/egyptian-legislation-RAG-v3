import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  cookies: vi.fn(),
}));

vi.mock("@egyptian-law/db", () => ({
  createSession: vi.fn(),
  deleteSessionByTokenHash: vi.fn(),
  findSessionByTokenHash: vi.fn(),
  findUserById: vi.fn(),
  touchSession: vi.fn(),
}));

import { cookies } from "next/headers";

import {
  findSessionByTokenHash,
  findUserById,
  touchSession,
} from "@egyptian-law/db";

import { getCurrentUser, getSessionPayload } from "./session";
import { createSessionToken, hashSessionToken } from "./session-token";

const mockedCookies = vi.mocked(cookies);
const mockedFindSessionByTokenHash = vi.mocked(findSessionByTokenHash);
const mockedFindUserById = vi.mocked(findUserById);
const mockedTouchSession = vi.mocked(touchSession);

function setSessionCookie(token: string) {
  mockedCookies.mockResolvedValue({
    get: () => ({ value: token }),
  } as never);
}

describe("database-backed session identity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("AUTH_SECRET", "test-session-secret");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns the session row's user and role, not the token claims", async () => {
    const token = createSessionToken("payload-user", "ADMIN");
    setSessionCookie(token);
    mockedFindSessionByTokenHash.mockResolvedValue({
      id: "session-1",
      userId: "row-user",
      tokenHash: hashSessionToken(token),
      expiresAt: new Date(Date.now() + 60_000),
      lastUsedAt: new Date(),
      user: { role: "USER" },
    });

    await expect(getSessionPayload()).resolves.toEqual({
      userId: "row-user",
      role: "USER",
      exp: expect.any(Number),
    });
    expect(mockedFindSessionByTokenHash).toHaveBeenCalledWith(
      hashSessionToken(token),
    );
    expect(mockedTouchSession).toHaveBeenCalledWith("session-1");
  });

  it("loads the current user from the session row's user id", async () => {
    const token = createSessionToken("payload-user", "ADMIN");
    setSessionCookie(token);
    mockedFindSessionByTokenHash.mockResolvedValue({
      id: "session-1",
      userId: "row-user",
      tokenHash: hashSessionToken(token),
      expiresAt: new Date(Date.now() + 60_000),
      lastUsedAt: new Date(),
      user: { role: "USER" },
    });
    mockedFindUserById.mockResolvedValue({
      id: "row-user",
      email: "row@example.com",
      name: "Row User",
      role: "USER",
    });

    await expect(getCurrentUser()).resolves.toMatchObject({
      id: "row-user",
      email: "row@example.com",
      role: "USER",
    });
    expect(mockedFindUserById).toHaveBeenCalledWith("row-user");
  });
});
