import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/app/components/auth-form", () => ({ default: () => null }));

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";

import SignInPage from "./page";

const mockedRedirect = vi.mocked(redirect);
const mockedGetCurrentUser = vi.mocked(getCurrentUser);

const user = {
  id: "user-1",
  email: "ali@example.com",
  name: null,
  role: "USER" as const,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("sign-in page", () => {
  it("sends a signed-in user home using the database-backed check", async () => {
    mockedGetCurrentUser.mockResolvedValue(user);

    await expect(SignInPage()).rejects.toThrow("NEXT_REDIRECT");

    expect(mockedRedirect).toHaveBeenCalledWith("/");
  });

  it("renders the form for visitors without a live session", async () => {
    mockedGetCurrentUser.mockResolvedValue(null);

    await SignInPage();

    expect(mockedRedirect).not.toHaveBeenCalled();
  });
});
