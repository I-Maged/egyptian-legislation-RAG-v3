import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

import Navbar, { NavbarProvider } from "./navbar";
import Sidebar from "./sidebar";
import { UserProvider } from "./user-provider";
import type { SessionUser } from "@/lib/auth/types";

vi.mock("@/app/actions/auth", () => ({
  signOut: vi.fn(),
}));

vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/navigation")>();

  return {
    ...actual,
    useRouter: () => ({ push: vi.fn() }),
  };
});

const sampleUser: SessionUser = {
  id: "user-1",
  email: "ali@example.com",
  name: "علي",
  role: "ADMIN",
};

function renderApp(user: SessionUser | null = null) {
  return render(
    <UserProvider initialUser={user}>
      <NavbarProvider>
        <Navbar />
        <Sidebar />
      </NavbarProvider>
    </UserProvider>,
  );
}

async function openSidebar() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "القائمة" }));
  return user;
}

describe("Navbar and sidebar", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve(null),
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("opens and closes the drawer from the menu button", async () => {
    renderApp(sampleUser);

    const menu = screen.getByRole("button", { name: "القائمة" });
    const drawer = document.getElementById("app-sidebar");

    expect(menu).toHaveAttribute("aria-expanded", "false");
    expect(drawer).toHaveClass("app-sidebar");
    expect(drawer).not.toHaveClass("app-sidebar--open");

    const user = userEvent.setup();
    await user.click(menu);

    expect(menu).toHaveAttribute("aria-expanded", "true");
    expect(drawer).toHaveClass("app-sidebar--open");

    await user.click(screen.getByRole("button", { name: "إغلاق القائمة" }));

    expect(menu).toHaveAttribute("aria-expanded", "false");
    expect(drawer).not.toHaveClass("app-sidebar--open");
  });

  it("closes the drawer with Escape and with the backdrop", async () => {
    renderApp(sampleUser);
    let user = await openSidebar();

    await user.keyboard("{Escape}");

    expect(screen.getByRole("button", { name: "القائمة" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    user = await openSidebar();

    await user.click(document.querySelector(".sidebar-backdrop") as Element);

    expect(screen.getByRole("button", { name: "القائمة" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("shows a sign-in link in the sidebar when logged out", async () => {
    renderApp();
    await openSidebar();

    const link = await screen.findByRole("link", { name: "تسجيل الدخول" });

    expect(link).toHaveAttribute("href", "/sign-in");
    expect(screen.queryByRole("button", { name: "تسجيل الخروج" })).not
      .toBeInTheDocument();
  });

  it("shows the user, role links and sign-out when logged in as admin", async () => {
    renderApp(sampleUser);
    await openSidebar();

    expect(screen.getByText("علي")).toBeInTheDocument();
    expect(screen.getByText("مسؤول")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "تسجيل الخروج" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "مراجعة الاقتراحات" }),
    ).toHaveAttribute("href", "/admin/suggestions");
    expect(screen.getByRole("link", { name: "احصاءات" })).toHaveAttribute(
      "href",
      "/admin",
    );
    expect(
      screen.queryByRole("link", { name: "تسجيل الدخول" }),
    ).not.toBeInTheDocument();
  });

  it("shows the suggestion link to regular users", async () => {
    renderApp({ ...sampleUser, role: "USER" });
    await openSidebar();

    expect(screen.getByRole("link", { name: "اقتراح تعديل" })).toHaveAttribute(
      "href",
      "/suggestions",
    );
    expect(
      screen.queryByRole("link", { name: "احصاءات" }),
    ).not.toBeInTheDocument();
  });

  it("does not re-fetch the session when an initial user is provided", () => {
    renderApp(sampleUser);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
