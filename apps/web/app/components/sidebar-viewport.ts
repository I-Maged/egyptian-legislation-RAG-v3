"use client";

import {
  useEffect,
  useLayoutEffect,
  useSyncExternalStore,
} from "react";

export const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)";

function subscribeToViewport(onStoreChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};

  const query = window.matchMedia(DESKTOP_MEDIA_QUERY);
  query.addEventListener("change", onStoreChange);

  return () => query.removeEventListener("change", onStoreChange);
}

function getViewportSnapshot() {
  if (typeof window.matchMedia !== "function") return false;

  return window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
}

function getServerViewportSnapshot() {
  return false;
}

export function useIsDesktop() {
  return useSyncExternalStore(
    subscribeToViewport,
    getViewportSnapshot,
    getServerViewportSnapshot,
  );
}

function subscribeToHydration() {
  return () => {};
}

export function useHydrated() {
  return useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  );
}

export const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;
