"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { signOut } from "@/app/actions/auth";

import ConversationsSidebar from "./conversations-sidebar";
import {
  useNavbarActionValue,
  useSidebarControls,
  useSidebarHistoryValue,
} from "./navbar";
import { useUser } from "./user-provider";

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
 * Single navigation drawer for the whole app: links first, chat history
 * second. Rendered once in the root layout so every page shares it.
 */
export default function Sidebar() {
  const { open, close, menuButtonRef } = useSidebarControls();
  const action = useNavbarActionValue();
  const history = useSidebarHistoryValue();
  const { user } = useUser();
  const pathname = usePathname();
  const drawerRef = useRef<HTMLElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  // Following a link changes the route; the drawer must not stay open.
  useEffect(() => {
    close();
  }, [pathname, close]);

  useEffect(() => {
    if (open) {
      wasOpen.current = true;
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
        const first = focusables[0];
        if (!first || !drawer) return;

        const active = document.activeElement;

        // Focus can arrive from the page behind the drawer (e.g. the toggle).
        // Take it back to the top rather than letting the browser wander off.
        if (!active || !drawer.contains(active)) {
          event.preventDefault();
          first.focus();
          return;
        }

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
    }

    if (wasOpen.current) {
      wasOpen.current = false;
      menuButtonRef.current?.focus();
    }
  }, [open, close, menuButtonRef]);

  function handleSelectConversation(id: string) {
    history?.onSelect(id);
    close();
  }

  function closeAfterAction(onClick?: () => void) {
    onClick?.();
    close();
  }

  return (
    <>
      <div
        ref={backdropRef}
        className={`sidebar-backdrop${open ? " sidebar-backdrop--open" : ""}`}
        aria-hidden="true"
        onClick={close}
      />
      <aside
        ref={drawerRef}
        id="app-sidebar"
        className={`app-sidebar${open ? " app-sidebar--open" : ""}`}
        aria-label="القائمة الرئيسية"
        role={open ? "dialog" : undefined}
        aria-modal={open ? true : undefined}
        aria-hidden={!open}
        inert={!open}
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
            onClick={close}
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
                  onClick={close}
                >
                  محادثة جديدة
                </Link>
              )}
              {user?.role === "ADMIN" && (
                <Link
                  href="/admin/suggestions"
                  className="sidebar-link"
                  onClick={close}
                >
                  مراجعة الاقتراحات
                </Link>
              )}
              {user?.role === "ADMIN" && (
                <Link href="/admin" className="sidebar-link" onClick={close}>
                  احصاءات
                </Link>
              )}
              {user?.role === "USER" && (
                <Link
                  href="/suggestions"
                  className="sidebar-link"
                  onClick={close}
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
                <Link href="/sign-in" className="sidebar-link" onClick={close}>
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
