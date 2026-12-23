"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { useIsDesktop, useIsomorphicLayoutEffect } from "./sidebar-viewport";

export type NavbarAction = {
  onClick: () => void;
  disabled?: boolean;
} | null;

/** Chat-owned state the global sidebar needs to render the history section. */
export type SidebarHistory = {
  activeId: string | null;
  refreshKey: number;
  onDeleted?: (id: string) => void;
  onSelect: (id: string) => void;
} | null;

type SidebarControls = {
  open: boolean;
  isDesktop: boolean;
  toggle: () => void;
  close: () => void;
  menuButtonRef: RefObject<HTMLButtonElement | null>;
};

const DEFAULT_MENU_BUTTON_REF: RefObject<HTMLButtonElement | null> = {
  current: null,
};

const NavbarActionContext = createContext<NavbarAction>(null);

const NavbarSetterContext = createContext<(action: NavbarAction) => void>(
  () => {},
);

const SidebarControlsContext = createContext<SidebarControls>({
  open: false,
  isDesktop: false,
  toggle: () => {},
  close: () => {},
  menuButtonRef: DEFAULT_MENU_BUTTON_REF,
});

const SidebarHistoryContext = createContext<SidebarHistory>(null);

const SidebarHistorySetterContext = createContext<
  (history: SidebarHistory) => void
>(() => {});

/**
 * Holds the shared navigation state: the drawer, the page-owned "new chat"
 * action and chat history registration.
 */
export function NavbarProvider({ children }: { children: ReactNode }) {
  const [action, setAction] = useState<NavbarAction>(null);
  const [history, setHistory] = useState<SidebarHistory>(null);
  const [open, setOpen] = useState(false);
  const isDesktop = useIsDesktop();
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  // Crossing into the persistent column discards drawer state before paint, so
  // shrinking back to mobile cannot resurrect a drawer the visitor never saw.
  useIsomorphicLayoutEffect(() => {
    if (isDesktop) setOpen(false);
  }, [isDesktop]);

  const toggle = useCallback(() => setOpen((value) => !value), []);
  const close = useCallback(() => setOpen(false), []);

  const controls = useMemo(
    () => ({ open, isDesktop, toggle, close, menuButtonRef }),
    [open, isDesktop, toggle, close],
  );

  return (
    <NavbarActionContext.Provider value={action}>
      <NavbarSetterContext.Provider value={setAction}>
        <SidebarControlsContext.Provider value={controls}>
          <SidebarHistoryContext.Provider value={history}>
            <SidebarHistorySetterContext.Provider value={setHistory}>
              {children}
            </SidebarHistorySetterContext.Provider>
          </SidebarHistoryContext.Provider>
        </SidebarControlsContext.Provider>
      </NavbarSetterContext.Provider>
    </NavbarActionContext.Provider>
  );
}

/**
 * Lets a page control the sidebar's "new chat" action.
 * Pass null to fall back to the default link behavior.
 */
export function useNavbarAction(action: NavbarAction) {
  const setAction = useContext(NavbarSetterContext);
  const onClick = action?.onClick;
  const disabled = action?.disabled;

  useEffect(() => {
    if (!onClick) return;

    setAction({ onClick, disabled });

    return () => setAction(null);
  }, [setAction, onClick, disabled]);
}

/**
 * Lets the chat page publish the state needed by the sidebar's history
 * section. Only the individual values are dependencies so an inline object
 * does not re-register on every render.
 */
export function useSidebarHistory(history: SidebarHistory) {
  const setHistory = useContext(SidebarHistorySetterContext);
  const hasHistory = history !== null;
  const activeId = history?.activeId ?? null;
  const refreshKey = history?.refreshKey ?? 0;
  const onDeleted = history?.onDeleted;
  const onSelect = history?.onSelect;

  useEffect(() => {
    if (!hasHistory || !onSelect) return;

    setHistory({ activeId, refreshKey, onDeleted, onSelect });
  }, [setHistory, hasHistory, activeId, refreshKey, onDeleted, onSelect]);

  // Clear only when the registering page unmounts, not on every value change,
  // so the history list is not torn down and refetched unnecessarily.
  useEffect(() => () => setHistory(null), [setHistory]);
}

export function useNavbarActionValue() {
  return useContext(NavbarActionContext);
}

export function useSidebarControls() {
  return useContext(SidebarControlsContext);
}

export function useSidebarHistoryValue() {
  return useContext(SidebarHistoryContext);
}

/** Slim app bar: the only control is the button that opens the sidebar. */
export default function Navbar() {
  const { open, toggle, menuButtonRef } = useSidebarControls();

  return (
    <header className="topbar">
      <button
        ref={menuButtonRef}
        type="button"
        className="menu-toggle"
        aria-label="القائمة"
        aria-expanded={open}
        aria-controls="app-sidebar"
        onClick={toggle}
      >
        <span className="menu-toggle-face" aria-hidden="true">
          <span className="menu-toggle-bars">
            <span />
            <span />
            <span />
          </span>
        </span>
      </button>
      <div className="brand">
        <div className="brand-mark">ق</div>
        <div className="brand-text">
          <div className="brand-title">المساعد القانوني المصري</div>
          <div className="brand-subtitle">
            محادثة تجريبية للتشريعات المصرية
          </div>
        </div>
      </div>
    </header>
  );
}
