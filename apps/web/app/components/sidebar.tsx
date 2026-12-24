"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { signOut } from "@/app/actions/auth";

import ConversationsSidebar from "./conversations-sidebar";
import { focusEntryIndex } from "./focus-entry";
import {
  useNavbarActionValue,
  useSidebarControls,
  useSidebarHistoryValue,
} from "./navbar";
import {
  useHydrated,
  useIsomorphicLayoutEffect,
} from "./sidebar-viewport";
import { useUser } from "./user-provider";
import { announceDrawerOpened } from "./ui-events";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button",
  "input",
  "select",
  "textarea",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

/** Inert every page-level sibling of the drawer; restore prior state on close. */
function makePageInert(drawer: HTMLElement, backdrop: HTMLElement | null) {
  const undo: Array<() => void> = [];
  let ancestor: Element | null = drawer;

  while (ancestor && ancestor !== document.body) {
    const parent: HTMLElement | null = ancestor.parentElement;
    if (!parent) break;

    for (
      let sibling: Element | null = parent.firstElementChild;
      sibling;
      sibling = sibling.nextElementSibling
    ) {
      if (sibling === ancestor || sibling === backdrop) continue;
      if (ancestor.contains(sibling) || sibling.contains(ancestor)) continue;
      if (!(sibling instanceof HTMLElement)) continue;

      const hadInert = sibling.hasAttribute("inert");
      sibling.setAttribute("inert", "");
      undo.push(() => {
        if (!hadInert) sibling.removeAttribute("inert");
      });
    }

    ancestor = parent;
  }

  return () => undo.forEach((restore) => restore());
}

/**
 * Single navigation sidebar for the whole app: links first, chat history
 * second. CSS presents it as a persistent column on desktop and a modal
 * drawer on smaller screens. Rendered once in the root layout.
 */
export default function Sidebar() {
  const { open, isDesktop, close, menuButtonRef } = useSidebarControls();
  const hydrated = useHydrated();
  const action = useNavbarActionValue();
  const history = useSidebarHistoryValue();
  const { user } = useUser();
  const pathname = usePathname();
  const drawerRef = useRef<HTMLElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasModalOpen = useRef(false);
  const wasDesktop = useRef(isDesktop);
  const modalOpen = open && !isDesktop;
  const drawerHidden = hydrated && !isDesktop && !open;

  // Following a link changes the route; an open drawer must not stay open.
  useEffect(() => {
    if (!isDesktop) close();
  }, [pathname, close, isDesktop]);

  useIsomorphicLayoutEffect(() => {
    if (!modalOpen) {
      if (wasModalOpen.current) {
        wasModalOpen.current = false;
        if (!isDesktop) menuButtonRef.current?.focus();
      }
      return;
    }

    const wasOpen = wasModalOpen.current;
    wasModalOpen.current = true;
    if (!wasOpen) announceDrawerOpened();
    const drawer = drawerRef.current;

    closeButtonRef.current?.focus();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const restoreInert = drawer
      ? makePageInert(drawer, backdropRef.current)
      : () => {};

    function getFocusables(): HTMLElement[] {
      if (!drawer) return [];

      return Array.from(
        drawer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter(
        (element) =>
          !element.hasAttribute("disabled") &&
          !element.closest("[inert]") &&
          element.getAttribute("aria-hidden") !== "true",
      );
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        close();
        return;
      }

      if (event.key !== "Tab") return;

      const focusables = getFocusables();
      const entryIndex = focusEntryIndex({
        shiftKey: event.shiftKey,
        count: focusables.length,
      });
      if (entryIndex === null || !drawer) return;

      const active = document.activeElement;

      // Focus can arrive from the page behind the drawer (e.g. the toggle).
      // Enter from the matching end rather than letting the browser wander off.
      if (!active || !drawer.contains(active)) {
        event.preventDefault();
        focusables[entryIndex]!.focus();
        return;
      }

      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;

      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      restoreInert();
    };
  }, [modalOpen, isDesktop, close, menuButtonRef]);

  // When the column becomes a closed drawer, move focus to the control that
  // can reopen it instead of leaving it on an inert element.
  useIsomorphicLayoutEffect(() => {
    if (wasDesktop.current && !isDesktop) {
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        drawerRef.current?.contains(active)
      ) {
        menuButtonRef.current?.focus();
      }
    }
    wasDesktop.current = isDesktop;
  }, [isDesktop, menuButtonRef]);

  function closeDrawer() {
    if (!isDesktop) close();
  }

  function handleSelectConversation(id: string) {
    history?.onSelect(id);
    closeDrawer();
  }

  function closeAfterAction(onClick?: () => void) {
    onClick?.();
    closeDrawer();
  }

  return (
    <>
      <div
        ref={backdropRef}
        className={`sidebar-backdrop${modalOpen ? " sidebar-backdrop--open" : ""}`}
        aria-hidden="true"
        onClick={closeDrawer}
      />
      <aside
        ref={drawerRef}
        id="app-sidebar"
        className={`app-sidebar${modalOpen ? " app-sidebar--open" : ""}`}
        aria-label="القائمة الرئيسية"
        role={modalOpen ? "dialog" : undefined}
        aria-modal={modalOpen ? true : undefined}
        aria-hidden={drawerHidden ? true : undefined}
        inert={drawerHidden ? true : undefined}
      >
        <div className="sidebar-head">
          <div className="brand">
            <div className="brand-mark">ق</div>
            <div className="brand-text">
              <div className="brand-title">المساعد القانوني المصري</div>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="sidebar-close"
            aria-label="إغلاق القائمة"
            onClick={closeDrawer}
          >
            <span className="sidebar-close-face" aria-hidden="true">
              ×
            </span>
          </button>
        </div>

        <div className="sidebar-scroll">
          <nav className="sidebar-section" aria-label="روابط التنقل">
            <div className="sidebar-title">الروابط</div>
            <div className="sidebar-links">
              {action ? (
                <button
                  type="button"
                  className="sidebar-link sidebar-link--primary"
                  disabled={action.disabled}
                  onClick={() => closeAfterAction(action.onClick)}
                >
                  محادثة جديدة
                </button>
              ) : (
                <Link
                  href="/"
                  className="sidebar-link sidebar-link--primary"
                  onClick={closeDrawer}
                >
                  محادثة جديدة
                </Link>
              )}
              {user?.role === "ADMIN" && (
                <Link
                  href="/admin/suggestions"
                  className="sidebar-link"
                  onClick={closeDrawer}
                >
                  مراجعة الاقتراحات
                </Link>
              )}
              {user?.role === "ADMIN" && (
                <Link
                  href="/admin"
                  className="sidebar-link"
                  onClick={closeDrawer}
                >
                  احصاءات
                </Link>
              )}
              {user?.role === "USER" && (
                <Link
                  href="/suggestions"
                  className="sidebar-link"
                  onClick={closeDrawer}
                >
                  اقتراح تعديل
                </Link>
              )}
              {user ? (
                <>
                  <div className="sidebar-user" title={user.email}>
                    {user.name ?? user.email}
                    <span className="nav-user-role">
                      {user.role === "ADMIN" ? "مسؤول" : "مستخدم"}
                    </span>
                  </div>
                  <form action={signOut} className="sidebar-link-form">
                    <button type="submit" className="sidebar-link">
                      تسجيل الخروج
                    </button>
                  </form>
                </>
              ) : (
                <Link
                  href="/sign-in"
                  className="sidebar-link"
                  onClick={closeDrawer}
                >
                  تسجيل الدخول
                </Link>
              )}
            </div>
          </nav>

          {history && (
            <div className="sidebar-section sidebar-section--history">
              <ConversationsSidebar
                activeId={history.activeId}
                onSelect={handleSelectConversation}
                onDeleted={history.onDeleted}
                refreshKey={history.refreshKey}
              />
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
