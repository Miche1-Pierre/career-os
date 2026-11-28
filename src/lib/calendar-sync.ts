/**
 * Other calendars shown in Career OS (read-only): addresses, refresh rule, colors and the calm messages shown when a
 * calendar cannot be read. Pure and client-safe.
 *
 * A calendar address is a secret (whoever has it reads the calendar): it is never logged, never sent back to the
 * browser once saved (only its site is shown) and never put in a URL query string.
 */

export type CalendarSourceKind = "URL" | "FILE";

/** A subscribed calendar is downloaded again when its copy is older than this, the next time the calendar is opened. */
export const CALENDAR_REFRESH_AFTER_MS = 30 * 60_000;
export const CALENDAR_MAX_BYTES = 5 * 1024 * 1024;
export const CALENDAR_FETCH_TIMEOUT_MS = 15_000;

export type CalendarErrorCode = "INVALID_URL" | "BLOCKED" | "UNREACHABLE" | "TIMEOUT" | "NOT_FOUND" | "FORBIDDEN" | "NOT_CALENDAR" | "TOO_LARGE";

export const CALENDAR_ERRORS: readonly CalendarErrorCode[] = ["INVALID_URL", "BLOCKED", "UNREACHABLE", "TIMEOUT", "NOT_FOUND", "FORBIDDEN", "NOT_CALENDAR", "TOO_LARGE"];

export const CALENDAR_ERROR_MESSAGE: Record<CalendarErrorCode, string> = {
  INVALID_URL: "Ce n’est pas une adresse d’agenda. Elle commence par https:// ou webcal://.",
  BLOCKED: "Career OS ne lit que les agendas publiés sur internet.",
  UNREACHABLE: "Le site de l’agenda ne répond pas pour l’instant.",
  TIMEOUT: "L’agenda a mis trop de temps à répondre.",
  NOT_FOUND: "Ce lien ne mène plus à un agenda. Si tu as changé l’adresse secrète, colle la nouvelle.",
  FORBIDDEN: "L’accès à cet agenda est refusé. Vérifie que tu as copié l’adresse secrète ou le lien public.",
  NOT_CALENDAR: "Ce lien n’ouvre pas un agenda. Copie l’adresse au format iCal (elle finit souvent par .ics).",
  TOO_LARGE: "Cet agenda est trop gros pour être affiché ici.",
};

export const FILE_NOT_CALENDAR_MESSAGE = "Ce fichier n’est pas un agenda. Choisis un fichier qui finit par .ics.";

export function isCalendarErrorCode(value: unknown): value is CalendarErrorCode {
  return typeof value === "string" && (CALENDAR_ERRORS as readonly string[]).includes(value);
}

/**
 * Turns what the user pasted into an http(s) address: `webcal://` (Apple, Outlook) becomes `https://`, an address
 * without its scheme gets `https://`. Anything else (mailto:, file:, a sentence…) is refused.
 */
export function normalizeCalendarUrl(input: string): { ok: true; url: string } | { ok: false; error: "INVALID_URL" } {
  let raw = input.trim().replace(/^[<"'«\s]+|[>"'»\s]+$/g, "");
  if (!raw || /\s/.test(raw)) return { ok: false, error: "INVALID_URL" };
  if (/^webcals?:\/\//i.test(raw)) raw = raw.replace(/^webcals?:\/\//i, "https://");
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = `https://${raw.replace(/^\/+/, "")}`;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: "INVALID_URL" };
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname || (!url.hostname.includes(".") && url.hostname !== "localhost")) return { ok: false, error: "INVALID_URL" };
  if (url.username || url.password) return { ok: false, error: "INVALID_URL" };
  url.hash = "";
  return { ok: true, url: url.toString() };
}

/** What is shown of a saved address: its site only (e.g. « calendar.google.com »). */
export function calendarUrlLabel(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** A default name from the address when the calendar has none (« Agenda Google »…). */
export function defaultCalendarName(url: string | null, fileName?: string | null): string {
  const host = calendarUrlLabel(url) ?? "";
  if (/google\./.test(host)) return "Agenda Google";
  if (/outlook\.|office365\.|live\.com|hotmail\./.test(host)) return "Agenda Outlook";
  if (/icloud\.com$/.test(host)) return "Agenda Apple";
  if (fileName) return fileName.replace(/\.(ics|ical|ifb|icalendar)$/i, "").trim().slice(0, 80) || "Agenda importé";
  return host ? `Agenda ${host}` : "Agenda importé";
}

/**
 * A subscribed calendar is refreshed when the last attempt (successful or not) is older than 30 minutes: a calendar
 * that cannot be read is not retried on every page view. Without any copy (just restored from a backup), it is
 * refreshed right away, unless its last attempt failed less than a minute ago. Imported files never change.
 */
export function needsRefresh(
  source: { kind: CalendarSourceKind; lastAttemptAt: Date | string | null; lastSuccessAt?: Date | string | null },
  hasCopy: boolean,
  now: Date = new Date(),
): boolean {
  if (source.kind !== "URL") return false;
  if (!source.lastAttemptAt) return true;
  const last = new Date(source.lastAttemptAt).getTime();
  if (Number.isNaN(last)) return true;
  const age = now.getTime() - last;
  if (!hasCopy) {
    const success = source.lastSuccessAt ? new Date(source.lastSuccessAt).getTime() : Number.NaN;
    const lastFailed = Number.isNaN(success) || success < last;
    return !lastFailed || age >= 60_000;
  }
  return age >= CALENDAR_REFRESH_AFTER_MS;
}

/** Colors offered for other calendars (readable on light and dark backgrounds). */
export const CALENDAR_COLORS = [
  { value: "#2563eb", label: "Bleu" },
  { value: "#16a34a", label: "Vert" },
  { value: "#dc2626", label: "Rouge" },
  { value: "#d97706", label: "Orange" },
  { value: "#7c3aed", label: "Violet" },
  { value: "#db2777", label: "Rose" },
  { value: "#0891b2", label: "Turquoise" },
  { value: "#78716c", label: "Gris" },
] as const;

export function isCalendarColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

/** First color not used yet by another calendar (cycles when all are taken). */
export function nextCalendarColor(used: string[]): string {
  const taken = new Set(used.map((c) => c.toLowerCase()));
  return (CALENDAR_COLORS.find((c) => !taken.has(c.value)) ?? CALENDAR_COLORS[used.length % CALENDAR_COLORS.length]).value;
}
