import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/app/actions/suggestions", () => ({ getSuggestionPageData: vi.fn() }));
vi.mock("./suggestion-form", () => ({ default: () => null }));

import { redirect } from "next/navigation";
import { getSuggestionPageData } from "@/app/actions/suggestions";
import { getCurrentUser } from "@/lib/auth/session";

import SuggestionsPage from "./page";

const mockedRedirect = vi.mocked(redirect);
const mockedGetCurrentUser = vi.mocked(getCurrentUser);
const mockedGetSuggestionPageData = vi.mocked(getSuggestionPageData);

const user = {
  id: "user-1",
  email: "ali@example.com",
  name: null,
  role: "USER" as const,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("suggestions page", () => {
  it("redirects logged-out visitors before fetching page data", async () => {
    mockedGetCurrentUser.mockResolvedValue(null);

    await expect(SuggestionsPage()).rejects.toThrow("NEXT_REDIRECT");

    expect(mockedRedirect).toHaveBeenCalledWith("/sign-in");
    expect(mockedGetSuggestionPageData).not.toHaveBeenCalled();
  });

  it("renders suggestions for a signed-in user", async () => {
    mockedGetCurrentUser.mockResolvedValue(user);
    mockedGetSuggestionPageData.mockResolvedValue({
      user,
      laws: [],
      suggestions: [],
    });

    await SuggestionsPage();

    expect(mockedGetSuggestionPageData).toHaveBeenCalledTimes(1);
    expect(mockedRedirect).not.toHaveBeenCalled();
  });
});
