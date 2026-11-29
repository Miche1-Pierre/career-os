"use client";

import { createContext, useContext, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import { APPEARANCE_ATTRIBUTES, APPEARANCE_STORAGE_KEY, DEFAULT_APPEARANCE, appearanceAttributes, parseAppearance, type AppearancePrefs } from "@/lib/appearance";

export function ThemeProvider(props: React.ComponentProps<typeof NextThemesProvider>) {
  return <NextThemesProvider {...props} />;
}

/** Renders an inline script run while the HTML is parsed (before the first paint), never re-run by React. */
export function InlineScript({ html }: { html: string }) {
  return <script type={typeof window === "undefined" ? "text/javascript" : "text/plain"} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: html }} />;
}

// ── Store: the preferences saved in this browser ─────────────────────────────────────────────────────────────────

const CONTRAST_QUERY = "(prefers-contrast: more)";
const MOTION_QUERY = "(prefers-reduced-motion: reduce)";
let cached: AppearancePrefs | null = null;
const listeners = new Set<() => void>();

function readPrefs(): AppearancePrefs {
  if (cached) return cached;
  try {
    cached = parseAppearance(window.localStorage.getItem(APPEARANCE_STORAGE_KEY));
  } catch {
    cached = DEFAULT_APPEARANCE;
  }
  return cached;
}

function writePrefs(next: AppearancePrefs) {
  cached = next;
  try {
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private mode or storage blocked: the choice still applies until the tab is closed.
  }
  listeners.forEach((l) => l());
}

function subscribePrefs(onChange: () => void) {
  listeners.add(onChange);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== APPEARANCE_STORAGE_KEY) return;
    cached = parseAppearance(e.newValue);
    onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

const matches = (query: string) => typeof window.matchMedia === "function" && window.matchMedia(query).matches;

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window.matchMedia !== "function") return () => {};
      const mq = window.matchMedia(query);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => matches(query),
    () => false,
  );
}

/** Puts the attributes on <html>, always from the live values (not from a render that may still be hydrating). */
function applyToDocument() {
  const root = document.documentElement;
  const attrs = appearanceAttributes(readPrefs(), { prefersMoreContrast: matches(CONTRAST_QUERY) });
  for (const name of APPEARANCE_ATTRIBUTES) {
    if (attrs[name]) root.setAttribute(name, attrs[name]);
    else root.removeAttribute(name);
  }
}

interface AppearanceContextValue {
  prefs: AppearancePrefs;
  update: (patch: Partial<AppearancePrefs>) => void;
  reset: () => void;
  /** System settings, to explain what already applies. */
  system: { prefersMoreContrast: boolean; prefersReducedMotion: boolean };
}

const AppearanceContext = createContext<AppearanceContextValue | null>(null);

/**
 * Display preferences of this browser (accent, font, text size, contrast, motion). The inline script of the root
 * layout applies them before the first paint; this keeps them applied (React's development remount resets <html>
 * attributes), follows system changes and other tabs, and lets the settings change them live.
 */
export function AppearanceProvider({ children }: { children: React.ReactNode }) {
  const prefs = useSyncExternalStore(subscribePrefs, readPrefs, () => DEFAULT_APPEARANCE);
  const prefersMoreContrast = useMedia(CONTRAST_QUERY);
  const prefersReducedMotion = useMedia(MOTION_QUERY);

  useLayoutEffect(() => {
    applyToDocument();
  }, [prefs, prefersMoreContrast]);

  const value = useMemo<AppearanceContextValue>(
    () => ({
      prefs,
      update: (patch) => writePrefs({ ...readPrefs(), ...patch }),
      reset: () => writePrefs(DEFAULT_APPEARANCE),
      system: { prefersMoreContrast, prefersReducedMotion },
    }),
    [prefs, prefersMoreContrast, prefersReducedMotion],
  );
  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function useAppearance(): AppearanceContextValue {
  const ctx = useContext(AppearanceContext);
  if (!ctx) throw new Error("useAppearance must be used inside <AppearanceProvider>");
  return ctx;
}
