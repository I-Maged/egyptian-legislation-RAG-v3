import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

import { redirect } from "next/navigation";

import SignUpPage from "./page";

const mockedRedirect = vi.mocked(redirect);

describe("/sign-up page", () => {
  it("redirects to the sign-in form", () => {
    expect(SignUpPage).toThrow("NEXT_REDIRECT");

    expect(mockedRedirect).toHaveBeenCalledWith("/sign-in");
  });
});
