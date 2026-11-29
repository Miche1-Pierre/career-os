/**
 * One-click "add this event to my calendar" links (Google Agenda, Outlook) for a single Career OS event, built from
 * the providers' public "create event" pages: nothing is sent anywhere until the user opens the link and saves the
 * event there. Timed events are written in UTC (…Z), so the provider shows them at the right time in any timezone;
 * all-day events are plain dates with an exclusive end day. Pure and client-safe.
 */
import type { Translator } from "./translator";
import { addDays, zonedTimeToInstant, type ISODate } from "./dates";
import type { IcsEvent } from "./ics";

export interface CalendarLinkEvent {
  title: string;
  allDay: boolean;
  /** First day (all-day events). */
  date: ISODate;
  /** Last day, inclusive (all-day events over several days). */
  endDate?: ISODate | null;
  /** Timed events. */
  start?: Date | string | null;
  end?: Date | string | null;
  location?: string | null;
  details?: string | null;
}

const enc = encodeURIComponent;
const query = (params: [string, string | null | undefined][]) =>
  params
    .filter((p): p is [string, string] => typeof p[1] === "string" && p[1] !== "")
    .map(([k, v]) => `${k}=${enc(v)}`)
    .join("&");

const asDate = (value: Date | string | null | undefined) => {
  if (!value) return null;
  const d = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Start/end of a timed event (end defaults to the start), or null for an all-day event. */
function timedRange(e: CalendarLinkEvent) {
  if (e.allDay) return null;
  const start = asDate(e.start);
  if (!start) return null;
  const end = asDate(e.end);
  return { start, end: end && end > start ? end : start };
}

/** Exclusive end day of an all-day event. */
const endExclusive = (e: CalendarLinkEvent) => addDays(e.endDate && e.endDate > e.date ? e.endDate : e.date, 1);

const googleStamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const outlookStamp = (d: Date) => d.toISOString().replace(/\.\d{3}/, "");

export function googleCalendarUrl(e: CalendarLinkEvent) {
  const range = timedRange(e);
  const dates = range ? `${googleStamp(range.start)}/${googleStamp(range.end)}` : `${e.date.replace(/-/g, "")}/${endExclusive(e).replace(/-/g, "")}`;
  return `https://calendar.google.com/calendar/render?${query([
    ["action", "TEMPLATE"],
    ["text", e.title],
    ["dates", dates],
    ["details", e.details],
    ["location", e.location],
  ])}`;
}

/** Outlook on the web: personal accounts (outlook.com, Hotmail) or work / school accounts (Microsoft 365). */
export function outlookCalendarUrl(e: CalendarLinkEvent, account: "personal" | "work" = "personal") {
  const range = timedRange(e);
  const host = account === "work" ? "outlook.office.com" : "outlook.live.com";
  return `https://${host}/calendar/0/deeplink/compose?${query([
    ["path", "/calendar/action/compose"],
    ["rru", "addevent"],
    ["subject", e.title],
    ["startdt", range ? outlookStamp(range.start) : e.date],
    ["enddt", range ? outlookStamp(range.end) : endExclusive(e)],
    ["allday", range ? "false" : "true"],
    ["body", e.details],
    ["location", e.location],
  ])}`;
}

/** Same event as a one-event .ics file (Apple Calendrier and every other app). */
export function linkEventToIcs(e: CalendarLinkEvent, uid: string): IcsEvent {
  const range = timedRange(e);
  return { uid, title: e.title, date: e.date, endDate: e.endDate ?? null, start: range?.start ?? null, end: range?.end ?? null, description: e.details ?? null, location: e.location ?? null };
}

// ---------------------------------------------------------------------------
// Career OS events → link events
// ---------------------------------------------------------------------------

/** The Calendar page event fields this needs (a subset of CalendarEvent, serializable). */
export interface LinkableCalendarEvent {
  id: string;
  kind: string;
  date: ISODate;
  time: string | null;
  start?: Date | string | null;
  end?: Date | string | null;
  title: string;
  subtitle: string | null;
  location?: string | null;
  url?: string | null;
}

/** Kinds that make sense as an entry in someone's own calendar. */
export const LINKABLE_KINDS = ["INTERVIEW", "DEADLINE", "VISIT"] as const;

export function isLinkableEvent(e: { kind: string }) {
  return (LINKABLE_KINDS as readonly string[]).includes(e.kind);
}

/**
 * Interviews keep their start and duration; a housing visit with a time lasts an hour (its time is a wall-clock time
 * in the user's timezone); deadlines are all-day reminders (the closing time goes in the notes, in the user's
 * language: `t` is `useTranslations("server.lib.calendarLinks")`).
 */
export function toCalendarLinkEvent(e: LinkableCalendarEvent, options: { timeZone: string; appLink?: string | null; t: Translator<"server.lib.calendarLinks"> }): CalendarLinkEvent {
  const { t } = options;
  const notes: string[] = [];
  if (e.subtitle && e.kind !== "DEADLINE") notes.push(e.subtitle);
  if (e.kind === "DEADLINE" && e.time) notes.push(t("until", { time: e.time }));
  if (e.url) notes.push(e.url);
  if (options.appLink) notes.push(t("inApp", { url: options.appLink }));
  const details = notes.join("\n") || null;
  const base = { title: e.title, date: e.date, location: e.location ?? null, details };
  if (e.kind === "INTERVIEW" && e.start) return { ...base, allDay: false, start: e.start, end: e.end ?? e.start };
  if (e.kind === "VISIT" && e.time) {
    const start = zonedTimeToInstant(e.date, e.time, options.timeZone);
    return { ...base, allDay: false, start, end: new Date(start.getTime() + 60 * 60_000) };
  }
  return { ...base, allDay: true };
}
