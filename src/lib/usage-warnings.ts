/**
 * Claude subscription usage warnings: one toast per threshold and per usage window, whatever the number of pages
 * opened, reloads or app restarts in between. The reset time of a window drifts by a few seconds from one reading to
 * the next, so a window is recognized by its reset time within a tolerance, not by the exact value. Pure and
 * client-safe (the component keeps the list in localStorage).
 */

export type UsageWindowKey = "5h" | "7d";
export type UsageLevel = 80 | 95;

export interface WarnedEntry {
  window: UsageWindowKey;
  level: UsageLevel;
  /** Reset time of the window when it was warned (ms), or null when unknown. */
  resetsAt: number | null;
  /** When the toast was shown (ms). */
  at: number;
}

export const USAGE_WARNED_STORAGE_KEY = "careeros-usage-warned";

/** Same window when the reset times are within this tolerance (readings drift by seconds, windows last ≥ 5 h). */
const SAME_WINDOW_MS = 30 * 60_000;
const WINDOW_MS: Record<UsageWindowKey, number> = { "5h": 5 * 3_600_000, "7d": 7 * 86_400_000 };

export function usageLevel(utilization: number): UsageLevel | null {
  return utilization >= 95 ? 95 : utilization >= 80 ? 80 : null;
}

function sameWindow(entry: WarnedEntry, window: UsageWindowKey, resetsAt: number | null, now: number) {
  if (entry.window !== window) return false;
  if (entry.resetsAt !== null && resetsAt !== null) return Math.abs(entry.resetsAt - resetsAt) <= SAME_WINDOW_MS;
  // Without a reset time, the warning holds for the length of the window.
  return now - entry.at < WINDOW_MS[window];
}

/**
 * The level to warn about now, or null: nothing when below 80 %, and nothing when this level (or a higher one) was
 * already shown for the same window.
 */
export function levelToWarn(entries: WarnedEntry[], window: UsageWindowKey, utilization: number, resetsAt: number | null, now: number): UsageLevel | null {
  const level = usageLevel(utilization);
  if (!level) return null;
  const done = entries.some((e) => sameWindow(e, window, resetsAt, now) && e.level >= level);
  return done ? null : level;
}

/** Keeps the entries of windows still running (plus the new one). */
export function recordWarning(entries: WarnedEntry[], entry: WarnedEntry, now: number): WarnedEntry[] {
  const alive = entries.filter((e) => (e.resetsAt !== null ? e.resetsAt + SAME_WINDOW_MS > now : now - e.at < WINDOW_MS[e.window]));
  return [...alive, entry].slice(-20);
}

/** Whatever was stored (possibly garbage) → valid entries. */
export function parseWarned(raw: string | null): WarnedEntry[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter(
      (e): e is WarnedEntry =>
        !!e &&
        typeof e === "object" &&
        (e.window === "5h" || e.window === "7d") &&
        (e.level === 80 || e.level === 95) &&
        (e.resetsAt === null || typeof e.resetsAt === "number") &&
        typeof e.at === "number",
    );
  } catch {
    return [];
  }
}
