"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { signOut } from "@/app/actions/auth";

import ConversationsSidebar from "./conversations-sidebar";
import {
  useNavbarActionValue,
  usePendingConversation,
  useSidebarControls,
  useSidebarHistoryValue,
} from "./navbar";
import { useUser } from "./user-provider";

/**
 * Single navigation drawer for the whole app: links first, chat history
 * second. Rendered once in the root layout so every page shares it.
 */
export default function Sidebar() {
  const { open, close } = useSidebarControls();
  const action = useNavbarActionValue();
  const history = useSidebarHistoryValue();
  const { request } = usePendingConversation();
  const { user } = useUser();
  const pathname = usePathname();
  const router = useRouter();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  // Following a link changes the route; the drawer must not stay open.
  useEffect(() => {
    close();
  }, [pathname, close]);

  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      closeButtonRef.current?.focus();

      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";

      function handleKeyDown(event: KeyboardEvent) {
        if (event.key === "Escape") close();
      }

      window.addEventListener("keydown", handleKeyDown);

      return () => {
        window.removeEventListener("keydown", handleKeyDown);
        document.body.style.overflow = previousOverflow;
      };
    }

    if (wasOpen.current) {
      wasOpen.current = false;
      document.querySelector<HTMLButtonElement>(".menu-toggle")?.focus();
    }
  }, [open, close]);

  function handleSelectConversation(id: string) {
    request(id);

    // Chat is not mounted outside the home page, so hand the selection over
    // and navigate; Chat consumes the pending id when it mounts.
    if (pathname !== "/") {
      router.push("/");
    }
  }

  function closeAfterAction(onClick?: () => void) {
    onClick?.();
    close();
  }

  return (
    <>
      <div
        className={`sidebar-backdrop${open ? " sidebar-backdrop--open" : ""}`}
        aria-hidden="true"
        onClick={close}
      />
      <aside
        id="app-sidebar"
        className={`app-sidebar${open ? " app-sidebar--open" : ""}`}
        aria-label="القائمة الرئيسية"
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
            ×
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
            <section
              className="sidebar-section sidebar-section--history"
              aria-label="سجل المحادثات"
            >
              <ConversationsSidebar
                activeId={history.activeId}
                onSelect={handleSelectConversation}
                onDeleted={history.onDeleted}
                refreshKey={history.refreshKey}
              />
            </section>
          )}
        </div>
      </aside>
    </>
  );
}
