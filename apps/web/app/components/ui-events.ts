export const DRAWER_OPENED_EVENT = "app:drawer-opened";

export function announceDrawerOpened(): void {
  window.dispatchEvent(new Event(DRAWER_OPENED_EVENT));
}

export function onDrawerOpened(handler: () => void): () => void {
  window.addEventListener(DRAWER_OPENED_EVENT, handler);

  return () => window.removeEventListener(DRAWER_OPENED_EVENT, handler);
}
