import { beforeEach, describe, expect, it, vi } from "vitest";

const { redirectMock } = vi.hoisted(() => ({
  redirectMock: vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
}));

vi.mock("./session", () => ({
  getCurrentUser: vi.fn(),
}));

import { getCurrentUser } from "./session";
import { requireAdmin } from "./require-admin";

const mockedGetCurrentUser = vi.mocked(getCurrentUser);

describe("requireAdmin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects unauthenticated visitors to sign-in", async () => {
    mockedGetCurrentUser.mockResolvedValue(null);

    await expect(requireAdmin()).rejects.toThrow("NEXT_REDIRECT:/sign-in");
    expect(redirectMock).toHaveBeenCalledWith("/sign-in");
  });

  it("redirects signed-in non-admins home", async () => {
    mockedGetCurrentUser.mockResolvedValue({
      id: "user-1",
      email: "user@example.com",
      name: null,
      role: "USER",
    });

    await expect(requireAdmin()).rejects.toThrow("NEXT_REDIRECT:/");
    expect(redirectMock).toHaveBeenCalledWith("/");
  });

  it("returns the current admin", async () => {
    const admin = {
      id: "admin-1",
      email: "admin@example.com",
      name: "Admin",
      role: "ADMIN" as const,
    };
    mockedGetCurrentUser.mockResolvedValue(admin);

    await expect(requireAdmin()).resolves.toEqual(admin);
    expect(redirectMock).not.toHaveBeenCalled();
  });
});
