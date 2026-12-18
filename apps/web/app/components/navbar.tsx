"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type NavbarAction = {
  onClick: () => void;
  disabled?: boolean;
} | null;

/** Chat-owned state the global sidebar needs to render the history section. */
export type SidebarHistory = {
  activeId: string | null;
  refreshKey: number;
  onDeleted?: (id: string) => void;
} | null;

type SidebarControls = {
  open: boolean;
  toggle: () => void;
  close: () => void;
};

type PendingConversation = {
  id: string | null;
  request: (id: string) => void;
  consume: () => void;
};

const NavbarActionContext = createContext<NavbarAction>(null);

const NavbarSetterContext = createContext<(action: NavbarAction) => void>(
  () => {},
);

const SidebarControlsContext = createContext<SidebarControls>({
  open: false,
  toggle: () => {},
  close: () => {},
});

const SidebarHistoryContext = createContext<SidebarHistory>(null);

const SidebarHistorySetterContext = createContext<
  (history: SidebarHistory) => void
>(() => {});

const PendingConversationContext = createContext<PendingConversation>({
  id: null,
  request: () => {},
  consume: () => {},
});

/**
 * Holds the shared navigation state: the drawer, the page-owned "new chat"
 * action, chat history registration, and a hand-off for selecting a
 * conversation from a page where Chat is not mounted.
 */
export function NavbarProvider({ children }: { children: ReactNode }) {
  const [action, setAction] = useState<NavbarAction>(null);
  const [history, setHistory] = useState<SidebarHistory>(null);
  const [open, setOpen] = useState(false);
  const [pendingConversationId, setPendingConversationId] = useState<
    string | null
  >(null);

  const toggle = useCallback(() => setOpen((value) => !value), []);
  const close = useCallback(() => setOpen(false), []);

  const requestConversation = useCallback((id: string) => {
    setPendingConversationId(id);
    setOpen(false);
  }, []);

  const consumePendingConversation = useCallback(
    () => setPendingConversationId(null),
    [],
  );

  const controls = useMemo(
    () => ({ open, toggle, close }),
    [open, toggle, close],
  );

  const pending = useMemo(
    () => ({
      id: pendingConversationId,
      request: requestConversation,
      consume: consumePendingConversation,
    }),
    [pendingConversationId, requestConversation, consumePendingConversation],
  );

  return (
    <NavbarActionContext.Provider value={action}>
      <NavbarSetterContext.Provider value={setAction}>
        <SidebarControlsContext.Provider value={controls}>
          <SidebarHistoryContext.Provider value={history}>
            <SidebarHistorySetterContext.Provider value={setHistory}>
              <PendingConversationContext.Provider value={pending}>
                {children}
              </PendingConversationContext.Provider>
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

  useEffect(() => {
    if (!hasHistory) return;

    setHistory({ activeId, refreshKey, onDeleted });
  }, [setHistory, hasHistory, activeId, refreshKey, onDeleted]);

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

export function usePendingConversation() {
  return useContext(PendingConversationContext);
}

/** Slim app bar: the only control is the button that opens the sidebar. */
export default function Navbar() {
  const { open, toggle } = useSidebarControls();

  return (
    <header className="topbar">
      <button
        type="button"
        className="menu-toggle"
        aria-label="القائمة"
        aria-expanded={open}
        aria-controls="app-sidebar"
        onClick={toggle}
      >
        <span className="menu-toggle-bars" aria-hidden="true">
          <span />
          <span />
          <span />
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
