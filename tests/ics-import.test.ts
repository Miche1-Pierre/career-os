import { describe, expect, it } from "vitest";
import { expandCalendar, IcsReadError, readCalendar, resolveTimeZone } from "@/lib/ics-import";

/** Builds an .ics file from VEVENT blocks (CRLF line endings, like real files). */
const ics = (body: string, header = "") =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Test//FR", header, body.trim(), "END:VCALENDAR"]
    .filter(Boolean)
    .join("\n")
    .split("\n")
    .map((l) => l.trim())
    .join("\r\n");

const PARIS_VTIMEZONE = `BEGIN:VTIMEZONE
TZID:Europe/Paris
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
TZNAME:CEST
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
TZNAME:CET
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE`;

const expand = (text: string, from: string, to: string, timeZone = "Europe/Paris") => expandCalendar(readCalendar(text), { from, to, timeZone, untitled: "Sans titre" });

describe("reading other calendars (.ics)", () => {
  it("reads the calendar's name and counts its events", () => {
    const cal = readCalendar(
      ics(
        `BEGIN:VEVENT
UID:a
DTSTART:20261201T090000Z
SUMMARY:Un
END:VEVENT
BEGIN:VEVENT
UID:b
DTSTART;VALUE=DATE:20261202
SUMMARY:Deux
STATUS:CANCELLED
END:VEVENT`,
        "X-WR-CALNAME:Perso",
      ),
    );
    expect(cal.name).toBe("Perso");
    expect(cal.eventCount).toBe(1);
  });

  it("refuses what is not a calendar", () => {
    expect(() => readCalendar("<html><body>Agenda</body></html>")).toThrow(IcsReadError);
    expect(() => readCalendar("")).toThrow(IcsReadError);
    expect(() => readCalendar("BEGIN:VCALENDAR\r\nthis is: not\r\n")).toThrow(IcsReadError);
  });

  it("converts UTC times to the user's timezone, winter and summer", () => {
    const text = ics(`BEGIN:VEVENT
UID:w
DTSTART:20261201T090000Z
DTEND:20261201T100000Z
SUMMARY:Hiver
END:VEVENT
BEGIN:VEVENT
UID:s
DTSTART:20260701T090000Z
DTEND:20260701T100000Z
SUMMARY:Été
END:VEVENT`);
    const [winter] = expand(text, "2026-12-01", "2026-12-01");
    expect(winter).toMatchObject({ title: "Hiver", allDay: false, date: "2026-12-01", time: "10:00", endTime: "11:00", endDate: "2026-12-01" });
    const [summer] = expand(text, "2026-07-01", "2026-07-01");
    expect(summer).toMatchObject({ time: "11:00", endTime: "12:00" });
    const [ny] = expand(text, "2026-12-01", "2026-12-01", "America/New_York");
    expect(ny).toMatchObject({ date: "2026-12-01", time: "04:00" });
  });

  it("reads TZID times (IANA name, with its VTIMEZONE) and shows them in another timezone", () => {
    const text = ics(
      `BEGIN:VEVENT
UID:t
DTSTART;TZID=Europe/Paris:20261201T140000
DTEND;TZID=Europe/Paris:20261201T150000
SUMMARY:Entretien
LOCATION:Paris
END:VEVENT`,
      PARIS_VTIMEZONE,
    );
    expect(expand(text, "2026-12-01", "2026-12-01")[0]).toMatchObject({ time: "14:00", endTime: "15:00", location: "Paris" });
    expect(expand(text, "2026-12-01", "2026-12-01", "Europe/London")[0]).toMatchObject({ time: "13:00", endTime: "14:00" });
    expect(expand(text, "2026-12-01", "2026-12-01", "Asia/Tokyo")[0]).toMatchObject({ date: "2026-12-01", time: "22:00", endTime: "23:00" });
  });

  it("maps Outlook's Windows timezone names, and falls back to the file's VTIMEZONE for unknown names", () => {
    const windows = ics(`BEGIN:VEVENT
UID:o
DTSTART;TZID=Romance Standard Time:20260615T090000
DTEND;TZID=Romance Standard Time:20260615T093000
SUMMARY:Point
END:VEVENT`);
    expect(expand(windows, "2026-06-15", "2026-06-15", "UTC")[0]).toMatchObject({ time: "07:00", endTime: "07:30" });

    const custom = ics(
      `BEGIN:VEVENT
UID:c
DTSTART;TZID="(UTC+01:00) Bruxelles, Copenhague, Madrid, Paris":20260115T090000
SUMMARY:Réunion
END:VEVENT`,
      PARIS_VTIMEZONE.replace("TZID:Europe/Paris", "TZID:(UTC+01:00) Bruxelles, Copenhague, Madrid, Paris"),
    );
    expect(expand(custom, "2026-01-15", "2026-01-15", "UTC")[0]).toMatchObject({ time: "08:00" });
    expect(resolveTimeZone("/mozilla.org/20050126_1/Europe/Brussels")).toBe("Europe/Brussels");
    expect(resolveTimeZone("W. Europe Standard Time")).toBe("Europe/Berlin");
    expect(resolveTimeZone("Pas un fuseau")).toBeNull();
  });

  it("reads floating times in the user's timezone", () => {
    const text = ics(`BEGIN:VEVENT
UID:f
DTSTART:20261201T083000
DTEND:20261201T093000
SUMMARY:Flottant
END:VEVENT`);
    expect(expand(text, "2026-12-01", "2026-12-01", "Asia/Tokyo")[0]).toMatchObject({ time: "08:30", endTime: "09:30" });
  });

  it("keeps all-day events on their days in every timezone, with an exclusive end date", () => {
    const text = ics(`BEGIN:VEVENT
UID:d
DTSTART;VALUE=DATE:20261225
DTEND;VALUE=DATE:20261226
SUMMARY:Noël
END:VEVENT
BEGIN:VEVENT
UID:v
DTSTART;VALUE=DATE:20261221
DTEND;VALUE=DATE:20261224
SUMMARY:Vacances
END:VEVENT
BEGIN:VEVENT
UID:n
DTSTART;VALUE=DATE:20261231
SUMMARY:Sans fin
END:VEVENT`);
    for (const tz of ["Europe/Paris", "Pacific/Honolulu", "Pacific/Auckland"]) {
      const out = expand(text, "2026-12-01", "2026-12-31", tz);
      expect(out.map((o) => [o.title, o.date, o.endDate, o.allDay, o.time])).toEqual([
        ["Vacances", "2026-12-21", "2026-12-23", true, null],
        ["Noël", "2026-12-25", "2026-12-25", true, null],
        ["Sans fin", "2026-12-31", "2026-12-31", true, null],
      ]);
    }
    // A multi-day event that started before the range is still shown.
    expect(expand(text, "2026-12-23", "2026-12-23").map((o) => o.title)).toEqual(["Vacances"]);
  });

  it("spreads a timed event over the days it covers (an event ending at midnight stays on its day)", () => {
    const text = ics(`BEGIN:VEVENT
UID:night
DTSTART;TZID=Europe/Paris:20261204T220000
DTEND;TZID=Europe/Paris:20261205T020000
SUMMARY:Train de nuit
END:VEVENT
BEGIN:VEVENT
UID:mid
DTSTART;TZID=Europe/Paris:20261206T200000
DTEND;TZID=Europe/Paris:20261207T000000
SUMMARY:Soirée
END:VEVENT`);
    const out = expand(text, "2026-12-01", "2026-12-31");
    expect(out[0]).toMatchObject({ title: "Train de nuit", date: "2026-12-04", endDate: "2026-12-05", time: "22:00", endTime: "02:00" });
    expect(out[1]).toMatchObject({ title: "Soirée", date: "2026-12-06", endDate: "2026-12-06", endTime: "00:00" });
    // Seen from the next day only.
    expect(expand(text, "2026-12-05", "2026-12-05").map((o) => o.title)).toEqual(["Train de nuit"]);
  });

  it("expands weekly recurrences with EXDATE, keeping the local time across the DST change", () => {
    const text = ics(
      `BEGIN:VEVENT
UID:weekly
DTSTART;TZID=Europe/Paris:20261013T100000
DTEND;TZID=Europe/Paris:20261013T110000
RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=6
EXDATE;TZID=Europe/Paris:20261027T100000
SUMMARY:Cours d’anglais
END:VEVENT`,
      PARIS_VTIMEZONE,
    );
    const out = expand(text, "2026-10-01", "2026-12-31");
    expect(out.map((o) => `${o.date} ${o.time}`)).toEqual(["2026-10-13 10:00", "2026-10-20 10:00", "2026-11-03 10:00", "2026-11-10 10:00", "2026-11-17 10:00"]);
    // Seen from London, the hour shifts with the DST change of each country (both change the same night).
    expect(expand(text, "2026-10-13", "2026-11-03", "Europe/London").map((o) => o.time)).toEqual(["09:00", "09:00", "09:00"]);
    // Only the displayed range is expanded.
    expect(expand(text, "2026-11-09", "2026-11-15").map((o) => o.date)).toEqual(["2026-11-10"]);
  });

  it("applies modified and cancelled occurrences of a series", () => {
    const text = ics(
      `BEGIN:VEVENT
UID:standup
DTSTART;TZID=Europe/Paris:20261130T093000
DTEND;TZID=Europe/Paris:20261130T094500
RRULE:FREQ=DAILY;UNTIL=20261204T225959Z
SUMMARY:Point d’équipe
END:VEVENT
BEGIN:VEVENT
UID:standup
RECURRENCE-ID;TZID=Europe/Paris:20261202T093000
DTSTART;TZID=Europe/Paris:20261202T140000
DTEND;TZID=Europe/Paris:20261202T143000
SUMMARY:Point d’équipe (décalé)
END:VEVENT
BEGIN:VEVENT
UID:standup
RECURRENCE-ID;TZID=Europe/Paris:20261203T093000
DTSTART;TZID=Europe/Paris:20261203T093000
STATUS:CANCELLED
SUMMARY:Point d’équipe
END:VEVENT`,
      PARIS_VTIMEZONE,
    );
    const out = expand(text, "2026-11-30", "2026-12-06");
    expect(out.map((o) => `${o.date} ${o.time}-${o.endTime} ${o.title}`)).toEqual([
      "2026-11-30 09:30-09:45 Point d’équipe",
      "2026-12-01 09:30-09:45 Point d’équipe",
      "2026-12-02 14:00-14:30 Point d’équipe (décalé)",
      "2026-12-04 09:30-09:45 Point d’équipe",
    ]);
    expect(new Set(out.map((o) => o.key)).size).toBe(out.length);
  });

  it("expands a yearly all-day event many years after it started, and skips a cancelled series", () => {
    const text = ics(`BEGIN:VEVENT
UID:birthday
DTSTART;VALUE=DATE:19900312
DTEND;VALUE=DATE:19900313
RRULE:FREQ=YEARLY
SUMMARY:Anniversaire de Léa
END:VEVENT
BEGIN:VEVENT
UID:gone
DTSTART;VALUE=DATE:20260301
RRULE:FREQ=DAILY
STATUS:CANCELLED
SUMMARY:Annulé
END:VEVENT`);
    expect(expand(text, "2027-03-01", "2027-03-31")).toEqual([expect.objectContaining({ title: "Anniversaire de Léa", date: "2027-03-12", endDate: "2027-03-12", allDay: true })]);
  });

  it("shows a modified occurrence whose series is missing as a plain event, and never fails on a broken event", () => {
    const text = ics(`BEGIN:VEVENT
UID:orphan
RECURRENCE-ID:20261210T090000Z
DTSTART:20261210T100000Z
SUMMARY:Seul
END:VEVENT
BEGIN:VEVENT
UID:broken
DTSTART;TZID=Europe/Paris:20261211T090000
RRULE:FREQ=NOPE
SUMMARY:Cassé
END:VEVENT
BEGIN:VEVENT
UID:untitled
DTSTART:20261212T090000Z
END:VEVENT`);
    const out = expand(text, "2026-12-01", "2026-12-31");
    expect(out.map((o) => o.title)).toContain("Seul");
    expect(out.map((o) => o.title)).toContain("Sans titre");
  });
});
