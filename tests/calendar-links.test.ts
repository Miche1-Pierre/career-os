import { describe, expect, it } from "vitest";
import { googleCalendarUrl, isLinkableEvent, linkEventToIcs, outlookCalendarUrl, toCalendarLinkEvent } from "@/lib/calendar-links";
import { calendarUrlLabel, CALENDAR_REFRESH_AFTER_MS, defaultCalendarName, needsRefresh, nextCalendarColor, normalizeCalendarUrl, CALENDAR_COLORS } from "@/lib/calendar-sync";
import { buildICS, ICS_FILE_NAME, icsFileName } from "@/lib/ics";
import { readCalendar, expandCalendar } from "@/lib/ics-import";
import { eventsToICS, type CalendarEvent } from "@/server/services/calendar";
import { serverT } from "@/server/i18n";

const params = (url: string) => Object.fromEntries(new URL(url).searchParams);

describe("one-click « add to my calendar » links", () => {
  const interview = {
    title: "Entretien RH · Zefir & Co",
    allDay: false,
    date: "2026-12-01",
    // 14:00 in Paris (winter, UTC+1).
    start: "2026-12-01T13:00:00.000Z",
    end: "2026-12-01T13:45:00.000Z",
    location: "12 rue de la Paix, Paris",
    details: "Product Manager\nhttps://meet.google.com/abc-defg-hij",
  };

  it("Google Agenda: UTC times, encoded title, notes and place", () => {
    const url = googleCalendarUrl(interview);
    expect(url.startsWith("https://calendar.google.com/calendar/render?action=TEMPLATE&")).toBe(true);
    expect(params(url)).toEqual({
      action: "TEMPLATE",
      text: "Entretien RH · Zefir & Co",
      dates: "20261201T130000Z/20261201T134500Z",
      details: "Product Manager\nhttps://meet.google.com/abc-defg-hij",
      location: "12 rue de la Paix, Paris",
    });
    // Spaces and & are percent-encoded (never a bare & or + that would cut or change the title).
    expect(url).toContain("text=Entretien%20RH%20%C2%B7%20Zefir%20%26%20Co");
  });

  it("Google Agenda: all-day events end the next day (exclusive), several days included", () => {
    expect(params(googleCalendarUrl({ title: "Date limite", allDay: true, date: "2026-12-31" })).dates).toBe("20261231/20270101");
    expect(params(googleCalendarUrl({ title: "Salon", allDay: true, date: "2026-02-27", endDate: "2026-03-01" })).dates).toBe("20260227/20260302");
  });

  it("Outlook: personal and work accounts, ISO UTC times, all-day flag", () => {
    const url = outlookCalendarUrl(interview);
    expect(url.startsWith("https://outlook.live.com/calendar/0/deeplink/compose?")).toBe(true);
    expect(params(url)).toMatchObject({ path: "/calendar/action/compose", rru: "addevent", subject: "Entretien RH · Zefir & Co", startdt: "2026-12-01T13:00:00Z", enddt: "2026-12-01T13:45:00Z", allday: "false", location: "12 rue de la Paix, Paris" });
    expect(outlookCalendarUrl(interview, "work").startsWith("https://outlook.office.com/calendar/0/deeplink/compose?")).toBe(true);
    expect(params(outlookCalendarUrl({ title: "Date limite", allDay: true, date: "2026-12-31" }))).toMatchObject({ startdt: "2026-12-31", enddt: "2027-01-01", allday: "true" });
  });

  it("turns Career OS events into calendar entries: interviews keep their times, visits last an hour, deadlines are all-day", async () => {
    const base = { subtitle: null, location: null, url: null };
    const iv = toCalendarLinkEvent({ ...base, id: "interview:1", kind: "INTERVIEW", date: "2026-12-01", time: "14:00", start: interview.start, end: interview.end, title: "Entretien", subtitle: "Product Manager" }, { timeZone: "Europe/Paris", appLink: "http://localhost:3300/applications/1?tab=interviews", t: await serverT("server.lib.calendarLinks", "fr") });
    expect(iv).toMatchObject({ allDay: false, start: interview.start, end: interview.end });
    expect(iv.details).toBe("Product Manager\nDans Career OS : http://localhost:3300/applications/1?tab=interviews");

    // A visit at 18:30 Paris time in summer (UTC+2) → 16:30Z, one hour.
    const visit = toCalendarLinkEvent({ ...base, id: "visit:1", kind: "VISIT", date: "2026-07-10", time: "18:30", title: "Visite · T2 Ixelles", location: "Rue du Bailli 12, Bruxelles" }, { timeZone: "Europe/Paris", t: await serverT("server.lib.calendarLinks", "fr") });
    expect(params(googleCalendarUrl(visit))).toMatchObject({ dates: "20260710T163000Z/20260710T173000Z", location: "Rue du Bailli 12, Bruxelles" });

    const deadline = toCalendarLinkEvent({ ...base, id: "deadline:1", kind: "DEADLINE", date: "2026-12-15", time: "23:59", title: "Date limite · Zefir" }, { timeZone: "Europe/Paris", t: await serverT("server.lib.calendarLinks", "fr") });
    expect(toCalendarLinkEvent({ ...base, id: "deadline:1", kind: "DEADLINE", date: "2026-12-15", time: "23:59", title: "Deadline · Zefir" }, { timeZone: "Europe/Paris", t: await serverT("server.lib.calendarLinks", "en") }).details).toBe("Until 23:59");
    expect(deadline).toMatchObject({ allDay: true, date: "2026-12-15", details: "Jusqu’à 23:59" });
    expect(params(googleCalendarUrl(deadline)).dates).toBe("20261215/20261216");

    expect(isLinkableEvent({ kind: "INTERVIEW" })).toBe(true);
    expect(isLinkableEvent({ kind: "FOLLOW_UP" })).toBe(false);
  });

  it("builds a one-event file that reads back with the same times", () => {
    const text = buildICS([linkEventToIcs(interview, "interview:1@career-os")], { now: new Date("2026-11-28T10:00:00Z") });
    expect(text).toContain("DTSTART:20261201T130000Z");
    expect(text).toContain("SUMMARY:Entretien RH · Zefir & Co");
    expect(text).toContain("LOCATION:12 rue de la Paix\\, Paris");
    const [occ] = expandCalendar(readCalendar(text), { from: "2026-12-01", to: "2026-12-01", timeZone: "Europe/Paris", untitled: "Sans titre" });
    expect(occ).toMatchObject({ title: "Entretien RH · Zefir & Co", time: "14:00", endTime: "14:45", location: "12 rue de la Paix, Paris" });
  });
});

describe("the Career OS agenda file", () => {
  it("writes all-day and timed events with stable identifiers, and leaves done tasks out", async () => {
    const events = [
      { id: "deadline:a", kind: "DEADLINE", date: "2026-12-15", time: null, title: "Date limite · Zefir", subtitle: null, opportunityId: "a", href: "/applications/a" },
      { id: "interview:b", kind: "INTERVIEW", date: "2026-12-01", time: "14:00", start: new Date("2026-12-01T13:00:00Z"), end: new Date("2026-12-01T14:00:00Z"), title: "Entretien · Zefir", subtitle: "PM", opportunityId: "a", href: "/applications/a?tab=interviews", location: "Paris" },
      { id: "task:c", kind: "TASK", date: "2026-12-02", time: null, title: "Fait", subtitle: null, opportunityId: null, href: "/tasks", done: true },
    ] as CalendarEvent[];
    const text = await eventsToICS(events, { appUrl: "http://localhost:3300", now: new Date("2026-11-28T10:00:00Z"), locale: "fr" });
    expect(text).toContain("UID:deadline:a@career-os");
    expect(text).toContain("DTSTART;VALUE=DATE:20261215\r\nDTEND;VALUE=DATE:20261216");
    expect(text).toContain("DTSTART:20261201T130000Z\r\nDTEND:20261201T140000Z");
    expect(text).not.toContain("Fait");
    expect(text.split("\r\n").every((line) => line.length <= 75)).toBe(true);
    const back = expandCalendar(readCalendar(text), { from: "2026-12-01", to: "2026-12-31", timeZone: "Europe/Paris", untitled: "Sans titre" });
    expect(back.map((o) => `${o.date} ${o.time ?? "journée"} ${o.title}`)).toEqual(["2026-12-01 14:00 Entretien · Zefir", "2026-12-15 journée Date limite · Zefir"]);
    expect(ICS_FILE_NAME).toBe("career-os-agenda.ics");
    expect(icsFileName("en")).toBe("career-os-calendar.ics");
  });
});

describe("calendar addresses", () => {
  it("turns webcal:// into https://, adds a missing scheme and refuses the rest", () => {
    expect(normalizeCalendarUrl("webcal://p23-caldav.icloud.com/published/2/MTIz")).toEqual({ ok: true, url: "https://p23-caldav.icloud.com/published/2/MTIz" });
    expect(normalizeCalendarUrl("WEBCALS://example.com/a.ics")).toEqual({ ok: true, url: "https://example.com/a.ics" });
    expect(normalizeCalendarUrl("  <https://calendar.google.com/calendar/ical/lea%40gmail.com/private-abc/basic.ics>  ")).toEqual({ ok: true, url: "https://calendar.google.com/calendar/ical/lea%40gmail.com/private-abc/basic.ics" });
    expect(normalizeCalendarUrl("outlook.office365.com/owa/calendar/abc/calendar.ics")).toEqual({ ok: true, url: "https://outlook.office365.com/owa/calendar/abc/calendar.ics" });
    expect(normalizeCalendarUrl("http://example.com/cal.ics#top")).toEqual({ ok: true, url: "http://example.com/cal.ics" });
    for (const bad of ["", "mon agenda", "mailto:lea@example.com", "file:///C:/agenda.ics", "ftp://example.com/a.ics", "https://user:pass@example.com/a.ics", "https://intranet/a.ics"]) {
      expect(normalizeCalendarUrl(bad)).toEqual({ ok: false, error: "INVALID_URL" });
    }
  });

  it("shows only the site of a saved address, and names a calendar after it when it has no name", async () => {
    const fr = await serverT("server.lib.calendarSync", "fr");
    const en = await serverT("server.lib.calendarSync", "en");
    expect(calendarUrlLabel("https://calendar.google.com/calendar/ical/x/private-y/basic.ics")).toBe("calendar.google.com");
    expect(calendarUrlLabel("https://www.example.org/a.ics")).toBe("example.org");
    expect(defaultCalendarName("https://calendar.google.com/x", null, fr)).toBe("Agenda Google");
    expect(defaultCalendarName("https://outlook.office365.com/owa/x", null, fr)).toBe("Agenda Outlook");
    expect(defaultCalendarName("https://p23-caldav.icloud.com/x", null, fr)).toBe("Agenda Apple");
    expect(defaultCalendarName(null, "Cours L3.ics", fr)).toBe("Cours L3");
    expect(defaultCalendarName("https://calendar.google.com/x", null, en)).toBe("Google Calendar");
    expect(defaultCalendarName("https://www.example.org/a.ics", null, en)).toBe("example.org calendar");
    expect(defaultCalendarName(null, ".ics", en)).toBe("Imported calendar");
  });

  it("refreshes a subscribed calendar after 30 minutes, at once when its copy is missing, never an imported file", () => {
    const now = new Date("2026-11-28T12:00:00Z");
    const at = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
    expect(needsRefresh({ kind: "URL", lastAttemptAt: at(10), lastSuccessAt: at(10) }, true, now)).toBe(false);
    expect(needsRefresh({ kind: "URL", lastAttemptAt: at(CALENDAR_REFRESH_AFTER_MS / 60_000), lastSuccessAt: at(40) }, true, now)).toBe(true);
    // A failed attempt is not retried at every page view either.
    expect(needsRefresh({ kind: "URL", lastAttemptAt: at(5), lastSuccessAt: at(90) }, true, now)).toBe(false);
    // Restored from a backup: no copy, last attempt worked → right away.
    expect(needsRefresh({ kind: "URL", lastAttemptAt: at(0), lastSuccessAt: at(0) }, false, now)).toBe(true);
    // No copy and it just failed: wait a minute.
    expect(needsRefresh({ kind: "URL", lastAttemptAt: at(0.5), lastSuccessAt: null }, false, now)).toBe(false);
    expect(needsRefresh({ kind: "URL", lastAttemptAt: at(2), lastSuccessAt: null }, false, now)).toBe(true);
    expect(needsRefresh({ kind: "URL", lastAttemptAt: null }, false, now)).toBe(true);
    expect(needsRefresh({ kind: "FILE", lastAttemptAt: at(500) }, true, now)).toBe(false);
  });

  it("picks a color not used yet", () => {
    expect(nextCalendarColor([])).toBe(CALENDAR_COLORS[0].value);
    expect(nextCalendarColor([CALENDAR_COLORS[0].value.toUpperCase()])).toBe(CALENDAR_COLORS[1].value);
    expect(nextCalendarColor(CALENDAR_COLORS.map((c) => c.value))).toMatch(/^#[0-9a-f]{6}$/);
  });
});
