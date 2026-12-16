// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return { ...actual, getCurrentUser: vi.fn() };
});

import { getCurrentUser, SESSION_COOKIE_NAME } from "@/lib/auth/session";

import { GET } from "./route";

const mockedGetCurrentUser = vi.mocked(getCurrentUser);

const user = {
  id: "user-1",
  email: "ali@example.com",
  name: null,
  role: "USER" as const,
};

function request(withCookie = false) {
  return new NextRequest("http://localhost/api/auth/me", {
    headers: withCookie ? { cookie: `${SESSION_COOKIE_NAME}=stale` } : {},
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/auth/me", () => {
  it("returns the current user without touching cookies", async () => {
    mockedGetCurrentUser.mockResolvedValue(user);

    const response = await GET(request(true));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(user);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("returns null without setting a cookie when no session cookie is present", async () => {
    mockedGetCurrentUser.mockResolvedValue(null);

    const response = await GET(request(false));

    expect(await response.json()).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("deletes a stale session cookie when there is no live session", async () => {
    mockedGetCurrentUser.mockResolvedValue(null);

    const response = await GET(request(true));

    expect(await response.json()).toBeNull();
    expect(response.cookies.get(SESSION_COOKIE_NAME)?.expires).toEqual(
      new Date(0),
    );
    expect(response.headers.get("set-cookie")).toContain(
      "law_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    );
  });
});
