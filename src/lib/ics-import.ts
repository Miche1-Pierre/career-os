/**
 * Reading other people's calendars (.ics files from Google Agenda, Outlook, Apple, public holidays…) to show them in
 * Career OS. Parsing and recurrence expansion rely on ical.js (Mozilla, the iCalendar engine of Thunderbird): RRULE,
 * RDATE, EXDATE and modified occurrences (RECURRENCE-ID) are expanded by the library. Times are converted here:
 *
 * - all-day events (VALUE=DATE) are plain days, never shifted by a timezone; DTEND is exclusive;
 * - UTC times (…Z) and times with a TZID are turned into instants, then shown in the user's timezone. A TZID that is
 *   an IANA name (Europe/Paris) uses the system's timezone data, which is more complete than the VTIMEZONE copy in the
 *   file; Windows names (Outlook: « Romance Standard Time ») are mapped; other names use the file's VTIMEZONE;
 * - "floating" times (no TZID, no Z) are read in the user's timezone;
 * - cancelled events (STATUS:CANCELLED) and cancelled occurrences are left out.
 */
import ICAL from "ical.js";
import { TZDate } from "@date-fns/tz";
import { addDays, diffDays, instantToZonedParts, type ISODate } from "./dates";

type IcalEvent = InstanceType<typeof ICAL.Event>;
type IcalTime = InstanceType<typeof ICAL.Time>;
type IcalComponent = InstanceType<typeof ICAL.Component>;

export class IcsReadError extends Error {
  constructor() {
    super("Not an iCalendar file");
    this.name = "IcsReadError";
  }
}

export interface ParsedCalendar {
  /** The calendar's own name (X-WR-CALNAME), when it has one. */
  name: string | null;
  /** One entry per event series (recurring events carry their modified occurrences). */
  series: IcalEvent[];
  /** Events (series) that are not cancelled. */
  eventCount: number;
}

/** One occurrence, in the user's timezone. */
export interface ImportedOccurrence {
  key: string;
  title: string;
  allDay: boolean;
  /** First day. */
  date: ISODate;
  /** Last day, inclusive (same as `date` for most events). */
  endDate: ISODate;
  /** Start / end wall-clock times (HH:mm) of a timed event, null for all-day events. */
  time: string | null;
  endTime: string | null;
  location: string | null;
}

/** Iterations of one recurring series before giving up (a daily event since 1970 is about 20 000). */
const MAX_RECURRENCE_STEPS = 25_000;
const DAY_MS = 86_400_000;

export function readCalendar(text: string): ParsedCalendar {
  const clean = text.replace(/^﻿/, "");
  if (!/BEGIN:VCALENDAR/i.test(clean)) throw new IcsReadError();
  const calendars = parseComponents(clean);
  if (!calendars.length) throw new IcsReadError();

  let name: string | null = null;
  const series: IcalEvent[] = [];
  const masters = new Map<string, IcalEvent>();
  const exceptions: IcalComponent[] = [];
  for (const calendar of calendars) {
    const calName = calendar.getFirstPropertyValue("x-wr-calname");
    if (!name && typeof calName === "string" && calName.trim()) name = calName.trim().slice(0, 120);
    for (const vevent of calendar.getAllSubcomponents("vevent")) {
      if (!vevent.hasProperty("dtstart")) continue;
      if (vevent.hasProperty("recurrence-id")) {
        exceptions.push(vevent);
        continue;
      }
      const event = new ICAL.Event(vevent, { strictExceptions: false });
      series.push(event);
      if (event.uid && !masters.has(event.uid)) masters.set(event.uid, event);
    }
  }
  for (const vevent of exceptions) {
    const uid = vevent.getFirstPropertyValue("uid");
    const master = typeof uid === "string" ? masters.get(uid) : undefined;
    try {
      if (master && master.isRecurring()) master.relateException(vevent);
      // A modified occurrence whose series is not in the file is shown as a plain event.
      else series.push(new ICAL.Event(vevent));
    } catch {
      // Malformed occurrence: ignored.
    }
  }
  return { name, series, eventCount: series.filter((e) => !isCancelled(e.component)).length };
}

/**
 * Whole-file parse; when one malformed property makes it fail (an invalid RRULE, an unterminated block…), each
 * VTIMEZONE and VEVENT is parsed on its own instead and the broken ones are left out.
 */
function parseComponents(text: string): IcalComponent[] {
  try {
    const jcal = ICAL.parse(text) as unknown;
    const list = (Array.isArray(jcal) && Array.isArray(jcal[0]) ? jcal : [jcal]) as unknown[];
    return list.map((j) => new ICAL.Component(j as never)).filter((c) => c.name === "vcalendar");
  } catch {
    // Lenient pass below.
  }
  const root = new ICAL.Component("vcalendar");
  const name = /^X-WR-CALNAME(?:;[^:\r\n]*)?:(.+)$/im.exec(text)?.[1]?.trim();
  if (name) root.addPropertyWithValue("x-wr-calname", name);
  const lines = text.split(/\r\n|\n|\r/);
  let added = 0;
  for (const kind of ["VTIMEZONE", "VEVENT"]) {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].trim().toUpperCase() !== `BEGIN:${kind}`) continue;
      let end = i + 1;
      while (end < lines.length && lines[end].trim().toUpperCase() !== `END:${kind}`) end++;
      if (end >= lines.length) break;
      const block = lines.slice(i, end + 1).join("\r\n");
      i = end;
      try {
        const wrapper = new ICAL.Component(ICAL.parse(`BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${block}\r\nEND:VCALENDAR`) as never);
        for (const sub of wrapper.getAllSubcomponents()) {
          wrapper.removeSubcomponent(sub);
          root.addSubcomponent(sub);
          added++;
        }
      } catch {
        // This event cannot be read: left out.
      }
    }
  }
  return added ? [root] : [];
}

function isCancelled(component: IcalComponent) {
  const status = component.getFirstPropertyValue("status");
  return typeof status === "string" && status.toUpperCase() === "CANCELLED";
}

// ---------------------------------------------------------------------------
// Timezones
// ---------------------------------------------------------------------------

/** Windows timezone names used by Outlook / Exchange, mapped to IANA (CLDR windowsZones, most common ones). */
const WINDOWS_ZONES: Record<string, string> = {
  "romance standard time": "Europe/Paris",
  "w. europe standard time": "Europe/Berlin",
  "central europe standard time": "Europe/Budapest",
  "central european standard time": "Europe/Warsaw",
  "gmt standard time": "Europe/London",
  "greenwich standard time": "Atlantic/Reykjavik",
  "e. europe standard time": "Europe/Chisinau",
  "fle standard time": "Europe/Kiev",
  "gtb standard time": "Europe/Bucharest",
  "russian standard time": "Europe/Moscow",
  "belarus standard time": "Europe/Minsk",
  "kaliningrad standard time": "Europe/Kaliningrad",
  "turkey standard time": "Europe/Istanbul",
  "azores standard time": "Atlantic/Azores",
  "cape verde standard time": "Atlantic/Cape_Verde",
  "morocco standard time": "Africa/Casablanca",
  "w. central africa standard time": "Africa/Lagos",
  "south africa standard time": "Africa/Johannesburg",
  "egypt standard time": "Africa/Cairo",
  "e. africa standard time": "Africa/Nairobi",
  "israel standard time": "Asia/Jerusalem",
  "arabian standard time": "Asia/Dubai",
  "arab standard time": "Asia/Riyadh",
  "iran standard time": "Asia/Tehran",
  "pakistan standard time": "Asia/Karachi",
  "india standard time": "Asia/Kolkata",
  "se asia standard time": "Asia/Bangkok",
  "china standard time": "Asia/Shanghai",
  "singapore standard time": "Asia/Singapore",
  "taipei standard time": "Asia/Taipei",
  "tokyo standard time": "Asia/Tokyo",
  "korea standard time": "Asia/Seoul",
  "w. australia standard time": "Australia/Perth",
  "cen. australia standard time": "Australia/Adelaide",
  "e. australia standard time": "Australia/Brisbane",
  "aus eastern standard time": "Australia/Sydney",
  "new zealand standard time": "Pacific/Auckland",
  "mauritius standard time": "Indian/Mauritius",
  "newfoundland standard time": "America/St_Johns",
  "atlantic standard time": "America/Halifax",
  "eastern standard time": "America/New_York",
  "central standard time": "America/Chicago",
  "canada central standard time": "America/Regina",
  "mountain standard time": "America/Denver",
  "us mountain standard time": "America/Phoenix",
  "pacific standard time": "America/Los_Angeles",
  "alaskan standard time": "America/Anchorage",
  "hawaiian standard time": "Pacific/Honolulu",
  "central standard time (mexico)": "America/Mexico_City",
  "sa pacific standard time": "America/Bogota",
  "pacific sa standard time": "America/Santiago",
  "e. south america standard time": "America/Sao_Paulo",
  "argentina standard time": "America/Buenos_Aires",
  "utc": "UTC",
  "coordinated universal time": "UTC",
};

const zoneCache = new Map<string, string | null>();

function isIanaZone(name: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** IANA name for a TZID (IANA, prefixed IANA such as « /mozilla.org/…/Europe/Paris », Windows name), or null. */
export function resolveTimeZone(tzid: string | null | undefined): string | null {
  if (!tzid) return null;
  const raw = tzid.trim().replace(/^"+|"+$/g, "");
  if (!raw) return null;
  const cached = zoneCache.get(raw);
  if (cached !== undefined) return cached;
  let found: string | null = null;
  const upper = raw.toUpperCase();
  if (["UTC", "GMT", "Z", "ETC/UTC", "ETC/GMT"].includes(upper)) found = "UTC";
  else if (isIanaZone(raw)) found = raw;
  else {
    const tail = /([A-Za-z]+\/[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)?)$/.exec(raw)?.[1];
    if (tail && isIanaZone(tail)) found = tail;
    else found = WINDOWS_ZONES[raw.toLowerCase()] ?? null;
  }
  zoneCache.set(raw, found);
  return found;
}

const pad = (n: number) => String(n).padStart(2, "0");
const dayOf = (t: IcalTime): ISODate => `${t.year}-${pad(t.month)}-${pad(t.day)}`;

function tzidOf(component: IcalComponent, property: "dtstart" | "dtend"): string | null {
  const value = component.getFirstProperty(property)?.getParameter("tzid");
  return typeof value === "string" ? value : null;
}

/** Instant (ms) of a date-time: see the rules at the top of this file. */
function instantOf(t: IcalTime, tzid: string | null, fallbackZone: string): number {
  const zone = t.zone as { tzid?: string; component?: unknown } | null | undefined;
  if (zone && (zone === ICAL.Timezone.utcTimezone || zone.tzid === "UTC")) return Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
  const zoneId = tzid ?? (zone?.tzid && zone.tzid !== "floating" ? zone.tzid : null);
  const iana = resolveTimeZone(zoneId);
  if (iana) return new TZDate(t.year, t.month - 1, t.day, t.hour, t.minute, t.second, iana).getTime();
  if (zone?.component && zone.tzid && zone.tzid !== "floating") return t.toUnixTime() * 1000;
  return new TZDate(t.year, t.month - 1, t.day, t.hour, t.minute, t.second, fallbackZone).getTime();
}

// ---------------------------------------------------------------------------
// Expansion over a range of days
// ---------------------------------------------------------------------------

interface Range {
  /** Title of an event that has none, in the user's language. */
  untitled: string;
  from: ISODate;
  to: ISODate;
  timeZone: string;
}

/** Start of a day in a timezone (ms). */
function startOfDay(date: ISODate, timeZone: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new TZDate(y, m - 1, d, 0, 0, 0, timeZone).getTime();
}

function occurrence(item: IcalEvent, key: string, allDay: boolean, start: { date: ISODate; ms: number | null }, end: { date: ISODate; ms: number | null }, timeZone: string, untitled: string): ImportedOccurrence {
  const title = (item.summary ?? "").toString().trim().slice(0, 300) || untitled;
  const location = (item.location ?? "").toString().trim().slice(0, 300) || null;
  if (allDay || start.ms === null) {
    return { key, title, allDay: true, date: start.date, endDate: end.date < start.date ? start.date : end.date, time: null, endTime: null, location };
  }
  const endMs = end.ms !== null && end.ms > start.ms ? end.ms : start.ms;
  const s = instantToZonedParts(new Date(start.ms), timeZone);
  // An event ending at midnight ends on the previous day.
  const lastDay = endMs > start.ms ? instantToZonedParts(new Date(endMs - 1), timeZone).date : s.date;
  const e = instantToZonedParts(new Date(endMs), timeZone);
  return { key, title, allDay: false, date: s.date, endDate: lastDay < s.date ? s.date : lastDay, time: s.time, endTime: endMs > start.ms ? e.time : null, location };
}

function overlaps(o: ImportedOccurrence, startMs: number | null, endMs: number | null, range: Range, rangeStart: number, rangeEnd: number) {
  if (o.allDay || startMs === null) return o.date <= range.to && o.endDate >= range.from;
  const end = endMs !== null && endMs > startMs ? endMs : startMs;
  return startMs < rangeEnd && (end > rangeStart || (end === startMs && startMs >= rangeStart));
}

/** Occurrences of a single (non-recurring) event, or of a modified occurrence. */
function single(item: IcalEvent, startTime: IcalTime, endTime: IcalTime | null, key: string, range: Range, rangeStart: number, rangeEnd: number): { occ: ImportedOccurrence; startMs: number | null } | null {
  const component = item.component;
  if (startTime.isDate) {
    const date = dayOf(startTime);
    const last = endTime && endTime.isDate ? addDays(dayOf(endTime), -1) : date;
    const occ = occurrence(item, key, true, { date, ms: null }, { date: last, ms: null }, range.timeZone, range.untitled);
    return overlaps(occ, null, null, range, rangeStart, rangeEnd) ? { occ, startMs: null } : null;
  }
  const startTz = tzidOf(component, "dtstart");
  const startMs = instantOf(startTime, startTz, range.timeZone);
  const endMs = endTime ? instantOf(endTime, component.hasProperty("dtend") ? (tzidOf(component, "dtend") ?? startTz) : startTz, range.timeZone) : startMs;
  const occ = occurrence(item, key, false, { date: "", ms: startMs }, { date: "", ms: endMs }, range.timeZone, range.untitled);
  return overlaps(occ, startMs, endMs, range, rangeStart, rangeEnd) ? { occ, startMs } : null;
}

/**
 * Every occurrence that touches the days `from`…`to` (inclusive) in the user's timezone, sorted by start.
 * `limit` bounds the result (a page never needs thousands of other people's events).
 */
export function expandCalendar(calendar: ParsedCalendar, range: Range, limit = 4000): ImportedOccurrence[] {
  const rangeStart = startOfDay(range.from, range.timeZone);
  const rangeEnd = startOfDay(addDays(range.to, 1), range.timeZone);
  // Recurring series are walked a week past the range, for occurrences moved earlier than their original date.
  const walkEnd = rangeEnd + 7 * DAY_MS;
  const walkEndDay = addDays(range.to, 7);
  const out: { occ: ImportedOccurrence; sort: string }[] = [];
  const push = (r: { occ: ImportedOccurrence; startMs: number | null } | null) => {
    if (r) out.push({ occ: r.occ, sort: `${r.occ.date} ${r.occ.time ?? "00:00"} ${r.startMs ?? 0}` });
  };

  calendar.series.forEach((event, index) => {
    if (out.length >= limit) return;
    try {
      if (isCancelled(event.component)) return;
      const uid = event.uid || `event-${index}`;
      const startDate = event.startDate;
      if (!startDate) return;
      if (!event.isRecurring()) {
        push(single(event, startDate, event.endDate, `${uid}:${index}`, range, rangeStart, rangeEnd));
        return;
      }
      // Duration of the series, measured once on its first occurrence.
      const endDate = event.endDate;
      const allDay = startDate.isDate;
      const startTz = tzidOf(event.component, "dtstart");
      const days = allDay ? Math.max(1, endDate && endDate.isDate ? diffDays(dayOf(endDate), dayOf(startDate)) : 1) : 0;
      const firstStart = allDay ? 0 : instantOf(startDate, startTz, range.timeZone);
      const firstEnd = allDay || !endDate ? firstStart : instantOf(endDate, event.component.hasProperty("dtend") ? (tzidOf(event.component, "dtend") ?? startTz) : startTz, range.timeZone);
      const durationMs = Math.max(0, firstEnd - firstStart);

      const iterator = event.iterator();
      for (let step = 0; step < MAX_RECURRENCE_STEPS && out.length < limit; step++) {
        const next = iterator.next();
        if (!next) break;
        const nextMs = allDay ? null : instantOf(next, startTz, range.timeZone);
        if (allDay ? dayOf(next) > walkEndDay : (nextMs as number) > walkEnd) break;
        const details = event.getOccurrenceDetails(next);
        const key = `${uid}:${next.toString()}`;
        if (details.item && details.item !== event) {
          // Modified occurrence: its own dates, title and status.
          if (isCancelled(details.item.component)) continue;
          push(single(details.item, details.startDate, details.endDate, key, range, rangeStart, rangeEnd));
          continue;
        }
        if (allDay) {
          const date = dayOf(next);
          const last = addDays(date, days - 1);
          if (last < range.from || date > range.to) continue;
          push({ occ: occurrence(event, key, true, { date, ms: null }, { date: last, ms: null }, range.timeZone, range.untitled), startMs: null });
        } else {
          const startMs = nextMs as number;
          const endMs = startMs + durationMs;
          if (startMs >= rangeEnd || (endMs <= rangeStart && !(endMs === startMs && startMs >= rangeStart))) continue;
          push({ occ: occurrence(event, key, false, { date: "", ms: startMs }, { date: "", ms: endMs }, range.timeZone, range.untitled), startMs });
        }
      }
    } catch {
      // A malformed event never hides the rest of the calendar.
    }
  });
  return out.sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0)).slice(0, limit).map((o) => o.occ);
}
