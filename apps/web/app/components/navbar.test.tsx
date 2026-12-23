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

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));

vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/navigation")>();

  return {
    ...actual,
    useRouter: () => ({ push: pushMock }),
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
        <button type="button" className="auth-tab">
          صفحة خلفية
        </button>
      </NavbarProvider>
    </UserProvider>,
  );
}

async function openSidebar() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "القائمة" }));
  return user;
}

function mockDesktopViewport() {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query === "(min-width: 1024px)",
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    })),
  );
}

describe("Navbar and sidebar", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    pushMock.mockClear();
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

  it("moves focus into the drawer on open and back to the toggle on close", async () => {
    renderApp(sampleUser);
    const menu = screen.getByRole("button", { name: "القائمة" });
    const user = userEvent.setup();

    await user.click(menu);
    expect(screen.getByRole("button", { name: "إغلاق القائمة" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(menu).toHaveFocus();

    await user.click(menu);
    await user.click(screen.getByRole("button", { name: "إغلاق القائمة" }));
    expect(menu).toHaveFocus();

    await user.click(menu);
    await user.click(document.querySelector(".sidebar-backdrop") as Element);
    expect(menu).toHaveFocus();
  });

  it("locks body scroll while the drawer is open and restores it on close", async () => {
    document.body.style.overflow = "auto";

    try {
      renderApp(sampleUser);
      const user = await openSidebar();

      expect(document.body.style.overflow).toBe("hidden");

      await user.keyboard("{Escape}");

      expect(document.body.style.overflow).toBe("auto");
    } finally {
      document.body.style.overflow = "";
    }
  });

  it("keeps Tab focus inside the drawer", async () => {
    renderApp();
    const user = await openSidebar();
    const last = screen.getByRole("link", { name: "تسجيل الدخول" });
    const close = screen.getByRole("button", { name: "إغلاق القائمة" });

    last.focus();
    expect(last).toHaveFocus();

    await user.tab();
    expect(close).toHaveFocus();

    await user.tab({ shift: true });
    expect(last).toHaveFocus();
  });

  it("pulls focus back into the drawer when Tab arrives from outside", async () => {
    renderApp(sampleUser);
    const user = await openSidebar();
    const close = screen.getByRole("button", { name: "إغلاق القائمة" });

    expect(close).toHaveFocus();

    close.blur();
    expect(document.activeElement).toBe(document.body);

    await user.tab();
    expect(close).toHaveFocus();
  });

  it("renders a normal, scrollable column at desktop width", async () => {
    mockDesktopViewport();
    document.body.style.overflow = "auto";

    try {
      renderApp(sampleUser);
      const column = document.getElementById("app-sidebar");
      const user = userEvent.setup();

      expect(column).not.toHaveAttribute("inert");
      expect(column).not.toHaveAttribute("aria-hidden");
      expect(column).not.toHaveAttribute("role");
      expect(column).not.toHaveAttribute("aria-modal");
      expect(document.querySelector(".sidebar-backdrop")).not.toHaveClass(
        "sidebar-backdrop--open",
      );

      await user.keyboard("{Escape}");

      expect(column).not.toHaveAttribute("inert");
      expect(column).not.toHaveAttribute("aria-hidden");
      expect(document.body.style.overflow).toBe("auto");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    } finally {
      document.body.style.overflow = "";
    }
  });

  it("marks the drawer as a modal dialog and makes the page inert only while open", async () => {
    renderApp(sampleUser);
    const background = screen.getByRole("button", { name: "صفحة خلفية" });
    const drawer = document.getElementById("app-sidebar");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(background).not.toHaveAttribute("inert");

    const user = await openSidebar();

    expect(screen.getByRole("dialog", { name: "القائمة الرئيسية" })).toBe(
      drawer,
    );
    expect(drawer).toHaveAttribute("aria-modal", "true");
    expect(background).toHaveAttribute("inert");

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(background).not.toHaveAttribute("inert");
  });
});
