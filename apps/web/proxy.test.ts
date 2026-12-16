// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createSessionToken } from "./lib/auth/session-token";
import { config, proxy } from "./proxy";

function request(pathname: string, cookie?: string) {
  return new NextRequest(`http://localhost${pathname}`, {
    headers: cookie ? { cookie } : {},
  });
}

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "test-session-secret");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("proxy matcher", () => {
  it("only runs on admin routes, never on /sign-in", () => {
    expect(config.matcher).toEqual(["/admin", "/admin/:path*"]);
  });
});

describe("proxy sign-in handling", () => {
  it("does not redirect a decoded session away from /sign-in", () => {
    for (const role of ["USER", "ADMIN"] as const) {
      const token = createSessionToken("user-1", role);
      const response = proxy(request("/sign-in", `law_session=${token}`));

      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
    }
  });
});

describe("proxy admin handling (unchanged)", () => {
  it("redirects anonymous visitors to sign-in", () => {
    const response = proxy(request("/admin"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost/sign-in");
  });

  it("bounces non-admin users home", () => {
    const token = createSessionToken("user-1", "USER");
    const response = proxy(request("/admin/laws", `law_session=${token}`));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost/");
  });

  it("lets admins through", () => {
    const token = createSessionToken("admin-1", "ADMIN");
    const response = proxy(request("/admin", `law_session=${token}`));

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });
});
