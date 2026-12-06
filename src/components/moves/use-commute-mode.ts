"use client";

import { useCallback, useSyncExternalStore } from "react";
import { COMMUTE_MODES, type CommuteMode } from "@/lib/relocation";

const KEY = "careeros.housing.commuteMode";
const DEFAULT: CommuteMode = "WALK";
const listeners = new Set<() => void>();

function read(): CommuteMode {
  try {
    const v = window.localStorage.getItem(KEY);
    return (COMMUTE_MODES as readonly string[]).includes(v ?? "") ? (v as CommuteMode) : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** The way to work the housing list sorts and filters by (on foot by default), remembered by this browser. */
export function useCommuteMode(): [CommuteMode, (mode: CommuteMode) => void] {
  const mode = useSyncExternalStore(subscribe, read, () => DEFAULT);
  const set = useCallback((next: CommuteMode) => {
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      // Private browsing: the choice lasts until the page is closed.
    }
    for (const l of listeners) l();
  }, []);
  return [mode, set];
}
