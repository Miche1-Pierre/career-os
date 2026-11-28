import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EXPORT_SCHEMA_VERSION } from "@/lib/constants";
import { AppError, USER } from "@/server/context";
import * as s from "@/server/db/schema";
import { exportAll, importAll, parseExport } from "@/server/services/data-transfer";
import { getSettings } from "@/server/services/settings";
import {
  addCalendarFromFile,
  addCalendarFromUrl,
  getExternalEvents,
  listCalendarSources,
  refreshCalendarSource,
  refreshStaleCalendars,
  removeCalendarSource,
  setHiddenCalendarKinds,
  updateCalendarSource,
} from "@/server/services/calendar-sources";
import { createTestDb, useTempStorage } from "./helpers/db";

// The network is replaced by a stand-in: each address answers what `answers` says (text, or an error to throw).
const answers = new Map<string, string | Error>();
const fetched: string[] = [];
vi.mock("@/server/capture/safe-fetch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/capture/safe-fetch")>();
  return {
    ...actual,
    safeFetch: vi.fn(async (url: string) => {
      fetched.push(url);
      const answer = answers.get(url);
      if (answer === undefined) throw new AppError("UNAVAILABLE", "Could not fetch the page", { reason: "UNREACHABLE" });
      if (answer instanceof Error) throw answer;
      return { finalUrl: url, contentType: "text/calendar", body: Buffer.from(answer, "utf8"), status: 200 };
    }),
  };
});

const SECRET = "https://calendar.google.com/calendar/ical/lea%40gmail.com/private-0123456789abcdef/basic.ics";

const calendar = (name: string, events: string) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Google Inc//Google Calendar 70.9054//EN", `X-WR-CALNAME:${name}`, events.trim(), "END:VCALENDAR"].join("\r\n").replace(/\n\s+/g, "\r\n");

const PERSO = calendar(
  "Perso",
  `BEGIN:VEVENT
  UID:dentist@google.com
  DTSTART:20261203T090000Z
  DTEND:20261203T100000Z
  SUMMARY:Dentiste
  LOCATION:Lyon
  END:VEVENT
  BEGIN:VEVENT
  UID:sport@google.com
  DTSTART;TZID=Europe/Paris:20261201T190000
  DTEND;TZID=Europe/Paris:20261201T200000
  RRULE:FREQ=WEEKLY;BYDAY=TU
  SUMMARY:Escalade
  END:VEVENT`,
);

const PERSO_V2 = calendar(
  "Perso",
  `BEGIN:VEVENT
  UID:dentist@google.com
  DTSTART:20261203T130000Z
  DTEND:20261203T140000Z
  SUMMARY:Dentiste (déplacé)
  END:VEVENT`,
);

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);

beforeEach(async () => {
  useTempStorage();
  answers.clear();
  fetched.length = 0;
  await createTestDb();
});

describe("other calendars: subscribing to an address", () => {
  it("accepts webcal://, reads the calendar right away, and never gives the address back", async () => {
    answers.set(SECRET, PERSO);
    const view = await addCalendarFromUrl({ url: `  ${SECRET.replace("https://", "webcal://")} ` }, USER);
    expect(fetched).toEqual([SECRET]);
    expect(view).toMatchObject({ name: "Perso", kind: "URL", site: "calendar.google.com", eventCount: 2, visible: true, hasCopy: true, lastError: null });
    expect(view.color).toMatch(/^#[0-9a-f]{6}$/);
    const listed = await listCalendarSources();
    expect(JSON.stringify(listed)).not.toContain("private-0123456789abcdef");
    expect(JSON.stringify(view)).not.toContain("private-0123456789abcdef");

    const events = await getExternalEvents("2026-11-30", "2026-12-13");
    expect(events.map((e) => `${e.date} ${e.time} ${e.title}`)).toEqual(["2026-12-01 19:00 Escalade", "2026-12-03 10:00 Dentiste", "2026-12-08 19:00 Escalade"]);
    expect(events.every((e) => e.calendarId === view.id)).toBe(true);
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
  });

  it("uses the name and color chosen by the user, and refuses the same calendar twice", async () => {
    answers.set(SECRET, PERSO);
    const view = await addCalendarFromUrl({ url: SECRET, name: "  Mon   agenda ", color: "#DB2777" }, USER);
    expect(view).toMatchObject({ name: "Mon agenda", color: "#db2777" });
    await expect(addCalendarFromUrl({ url: SECRET.replace("https://", "webcal://") }, USER)).rejects.toThrow(/déjà dans Career OS/);
  });

  it("refuses what is not a calendar address with a calm message, and saves nothing", async () => {
    answers.set("https://calendar.google.com/calendar/embed?src=lea", "<!doctype html><html><body>Agenda</body></html>");
    await expect(addCalendarFromUrl({ url: "https://calendar.google.com/calendar/embed?src=lea" }, USER)).rejects.toThrow(/format iCal/);
    await expect(addCalendarFromUrl({ url: "mailto:lea@example.com" }, USER)).rejects.toThrow(/https:\/\/ ou webcal:\/\//);
    await expect(addCalendarFromUrl({ url: "pas une adresse" }, USER)).rejects.toThrow(/https:\/\/ ou webcal:\/\//);
    answers.set("https://example.com/gone.ics", new AppError("UNAVAILABLE", `The site answered 404 for ${"https://example.com/gone.ics"}`, { reason: "HTTP", status: 404 }));
    const error = await addCalendarFromUrl({ url: "https://example.com/gone.ics" }, USER).catch((e: Error) => e);
    expect(error).toBeInstanceOf(AppError);
    expect((error as Error).message).toMatch(/ne mène plus à un agenda/);
    expect((error as Error).message).not.toContain("example.com");
    expect(await listCalendarSources()).toEqual([]);
  });
});

describe("other calendars: refreshing", () => {
  it("downloads a calendar again once its copy is older than 30 minutes, not before", async () => {
    answers.set(SECRET, PERSO);
    const view = await addCalendarFromUrl({ url: SECRET }, USER);
    answers.set(SECRET, PERSO_V2);
    expect(await refreshStaleCalendars()).toMatchObject({ refreshed: 0 });
    expect(fetched).toHaveLength(1);

    const { db } = await import("@/server/db");
    await db.update(s.calendarSources).set({ lastAttemptAt: ago(31) }).where(eq(s.calendarSources.id, view.id));
    expect(await refreshStaleCalendars()).toMatchObject({ refreshed: 1, updated: 1 });
    expect(fetched).toHaveLength(2);
    const events = await getExternalEvents("2026-12-03", "2026-12-03");
    expect(events.map((e) => `${e.time} ${e.title}`)).toEqual(["14:00 Dentiste (déplacé)"]);
    expect((await listCalendarSources())[0]).toMatchObject({ eventCount: 1, lastError: null });
  });

  it("keeps the last good copy when a refresh fails, records a calm reason, and tries again later", async () => {
    answers.set(SECRET, PERSO);
    const view = await addCalendarFromUrl({ url: SECRET }, USER);
    answers.set(SECRET, new AppError("UNAVAILABLE", "The site took too long to answer", { reason: "TIMEOUT" }));
    const after = await refreshCalendarSource(view.id);
    expect(after).toMatchObject({ lastError: "TIMEOUT", hasCopy: true, eventCount: 2 });
    expect(after.lastSuccessAt).toBe(view.lastSuccessAt);
    expect((await getExternalEvents("2026-12-03", "2026-12-03")).map((e) => e.title)).toEqual(["Dentiste"]);
    // Not retried on every page view.
    expect(await refreshStaleCalendars()).toMatchObject({ refreshed: 0 });

    answers.set(SECRET, new AppError("UNAVAILABLE", "The site refused access (403).", { reason: "HTTP", status: 403 }));
    expect(await refreshCalendarSource(view.id)).toMatchObject({ lastError: "FORBIDDEN" });
    answers.set(SECRET, "<html>Connexion</html>");
    expect(await refreshCalendarSource(view.id)).toMatchObject({ lastError: "NOT_CALENDAR" });
    answers.set(SECRET, PERSO_V2);
    expect(await refreshCalendarSource(view.id)).toMatchObject({ lastError: null, eventCount: 1 });
  });

  it("shares one download between simultaneous refreshes of the same calendar", async () => {
    answers.set(SECRET, PERSO);
    const view = await addCalendarFromUrl({ url: SECRET }, USER);
    await Promise.all([refreshCalendarSource(view.id), refreshCalendarSource(view.id), refreshCalendarSource(view.id)]);
    expect(fetched).toHaveLength(2);
  });
});

describe("other calendars: files, changes and removal", () => {
  it("imports a file once, and lets the user rename, recolor, hide and remove it", async () => {
    const view = await addCalendarFromFile({ content: PERSO, fileName: "export-perso.ics" }, USER);
    expect(view).toMatchObject({ kind: "FILE", name: "Perso", fileName: "export-perso.ics", site: null, hasCopy: true, eventCount: 2 });
    expect(await refreshStaleCalendars()).toMatchObject({ refreshed: 0 });
    expect(await refreshCalendarSource(view.id)).toMatchObject({ kind: "FILE" });
    expect(fetched).toEqual([]);

    expect(await updateCalendarSource(view.id, { name: "Vie perso", color: "#16a34a", visible: false }, USER)).toMatchObject({ name: "Vie perso", color: "#16a34a", visible: false });
    await expect(updateCalendarSource(view.id, { name: "   " }, USER)).rejects.toThrow(/nom/);
    await expect(updateCalendarSource(view.id, { color: "red" }, USER)).rejects.toThrow(/couleurs/);
    // Hidden calendars are still sent to the page (which filters them), so showing one again is instant.
    expect(await getExternalEvents("2026-12-03", "2026-12-03")).toHaveLength(1);

    await removeCalendarSource(view.id, USER);
    expect(await listCalendarSources()).toEqual([]);
    expect(await getExternalEvents("2026-12-03", "2026-12-03")).toEqual([]);
  });

  it("refuses a file that is not a calendar", async () => {
    await expect(addCalendarFromFile({ content: "Nom;Date\nLéa;12/03", fileName: "contacts.csv" }, USER)).rejects.toThrow(/pas un agenda/);
  });

  it("removes the saved copy with the calendar", async () => {
    answers.set(SECRET, PERSO);
    const view = await addCalendarFromUrl({ url: SECRET }, USER);
    const { db } = await import("@/server/db");
    expect(await db.select().from(s.calendarSourceCache)).toHaveLength(1);
    await removeCalendarSource(view.id, USER);
    expect(await db.select().from(s.calendarSourceCache)).toHaveLength(0);
  });

  it("remembers the hidden Career OS categories", async () => {
    expect((await getSettings()).calendar.hiddenKinds).toEqual(["APPLIED"]);
    await setHiddenCalendarKinds(["TASK", "FOLLOW_UP", "TASK", "<script>"], USER);
    expect((await getSettings()).calendar.hiddenKinds).toEqual(["TASK", "FOLLOW_UP"]);
  });
});

describe("other calendars in exports", () => {
  it("exports the sources (not the downloaded copies) and downloads them again after a restore", async () => {
    answers.set(SECRET, PERSO);
    const url = await addCalendarFromUrl({ url: SECRET, name: "Perso" }, USER);
    await addCalendarFromFile({ content: PERSO_V2, fileName: "cours.ics", name: "Cours" }, USER);
    await updateCalendarSource(url.id, { visible: false }, USER);

    const file = await exportAll();
    expect(file.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    expect(file.counts.calendarSources).toBe(2);
    expect(file.data).not.toHaveProperty("calendarSourceCache");
    const exported = file.data.calendarSources.find((c) => c.kind === "URL")!;
    expect(exported.url).toBe(SECRET);
    expect(file.data.calendarSources.find((c) => c.kind === "FILE")!.fileContent).toBe(PERSO_V2);

    const { db: other } = await createTestDb();
    const counts = await importAll(JSON.parse(JSON.stringify(file)), "replace", USER);
    expect(counts.calendarSources).toBe(2);
    const restored = await listCalendarSources();
    expect(restored.map((c) => [c.name, c.kind, c.visible, c.hasCopy])).toEqual([
      ["Perso", "URL", false, false],
      ["Cours", "FILE", true, true],
    ]);
    // The imported file is there at once; the subscribed calendar is downloaded again on the next refresh.
    expect((await getExternalEvents("2026-12-03", "2026-12-03")).map((e) => e.title)).toEqual(["Dentiste (déplacé)"]);
    fetched.length = 0;
    expect(await refreshStaleCalendars()).toMatchObject({ refreshed: 1, updated: 1 });
    expect(fetched).toEqual([SECRET]);
    expect(await other.select().from(s.calendarSourceCache)).toHaveLength(1);
    expect((await getExternalEvents("2026-12-03", "2026-12-03")).map((e) => e.title).sort()).toEqual(["Dentiste", "Dentiste (déplacé)"]);
  });

  it("still imports older exports without calendars, and restoring one keeps the calendars added since", async () => {
    const view = await addCalendarFromFile({ content: PERSO, fileName: "perso.ics" }, USER);
    const current = await exportAll();
    const { calendarSources, ...older } = current.data;
    expect(calendarSources).toHaveLength(1);
    const v6 = { ...current, schemaVersion: 6, data: older };
    expect(parseExport(JSON.parse(JSON.stringify(v6))).schemaVersion).toBe(EXPORT_SCHEMA_VERSION);

    const counts = await importAll(JSON.parse(JSON.stringify(v6)), "replace", USER);
    expect(counts.calendarSources).toBe(0);
    expect((await listCalendarSources()).map((c) => c.id)).toEqual([view.id]);
  });
});
