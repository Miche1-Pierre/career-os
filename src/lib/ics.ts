/**
 * iCalendar (.ics) files written by Career OS: the whole agenda (Calendar page) or a single event (one interview).
 * Pure and client-safe: the browser builds the file of a single event itself.
 */
import type { Locale } from "@/i18n/locales";
import { addDays, type ISODate } from "./dates";

/** Name of the downloaded agenda file, and how it appears on Windows (extensions are hidden by default). */
/** Name of the downloaded calendar file, without its extension, in the user's language (cited in the export steps). */
export function icsFileLabel(locale: Locale): string {
  return locale === "en" ? "career-os-calendar" : "career-os-agenda";
}
export const icsFileName = (locale: Locale) => `${icsFileLabel(locale)}.ics`;
/** French names, kept for older callers. */
export const ICS_FILE_NAME = icsFileName("fr");
export const ICS_FILE_LABEL = icsFileLabel("fr");

export interface IcsEvent {
  uid: string;
  title: string;
  /** First day (all-day events). */
  date: ISODate;
  /** Last day, inclusive, of an all-day event spanning several days. */
  endDate?: ISODate | null;
  /** Timed events: start and end instants (a Date, or its ISO string once sent to the browser). */
  start?: Date | string | null;
  end?: Date | string | null;
  description?: string | null;
  location?: string | null;
  url?: string | null;
}

export function icsEscape(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

function icsDate(date: ISODate) {
  return date.replace(/-/g, "");
}

function icsInstant(date: Date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Lines longer than 75 characters are folded (RFC 5545 § 3.1), never inside a surrogate pair. */
function fold(line: string) {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    let cut = 74;
    const code = rest.charCodeAt(cut - 1);
    if (code >= 0xd800 && code <= 0xdbff) cut -= 1;
    out.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut)}`;
  }
  out.push(rest);
  return out.join("\r\n");
}

const asDate = (value: Date | string | null | undefined) => {
  if (!value) return null;
  const d = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(d.getTime()) ? null : d;
};

export function buildICS(events: IcsEvent[], options: { name?: string; now?: Date } = {}) {
  const now = icsInstant(options.now ?? new Date());
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Career OS//FR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", fold(`X-WR-CALNAME:${icsEscape(options.name ?? "Career OS")}`)];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", fold(`UID:${e.uid}`), `DTSTAMP:${now}`);
    const start = asDate(e.start);
    const end = asDate(e.end) ?? start;
    if (start && end) lines.push(`DTSTART:${icsInstant(start)}`, `DTEND:${icsInstant(end)}`);
    else lines.push(`DTSTART;VALUE=DATE:${icsDate(e.date)}`, `DTEND;VALUE=DATE:${icsDate(addDays(e.endDate && e.endDate > e.date ? e.endDate : e.date, 1))}`);
    lines.push(fold(`SUMMARY:${icsEscape(e.title)}`));
    if (e.description) lines.push(fold(`DESCRIPTION:${icsEscape(e.description)}`));
    if (e.location) lines.push(fold(`LOCATION:${icsEscape(e.location)}`));
    if (e.url) lines.push(fold(`URL:${e.url}`));
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
