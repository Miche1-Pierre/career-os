/**
 * Other calendars shown, read-only, on the Calendar page: subscribed addresses (downloaded again when the calendar is
 * opened and the copy is older than 30 minutes) and files imported once. No account connection: the user pastes the
 * calendar's own private address, or picks a file.
 *
 * Addresses are secrets: they are never logged, never returned to the browser (only their site), and only ever
 * travel in request bodies. A refresh that fails keeps the last good copy and records a calm reason.
 */
import { asc, eq, getTableColumns, max } from "drizzle-orm";
import { db } from "@/server/db";
import { calendarSourceCache, calendarSources, type CalendarSource } from "@/server/db/schema";
import { AppError, type Ctx } from "@/server/context";
import { safeFetch, safeFetchFailure } from "@/server/capture/safe-fetch";
import { expandCalendar, IcsReadError, readCalendar, type ImportedOccurrence, type ParsedCalendar } from "@/lib/ics-import";
import {
  CALENDAR_FETCH_TIMEOUT_MS,
  CALENDAR_MAX_BYTES,
  calendarUrlLabel,
  defaultCalendarName,
  isCalendarColor,
  needsRefresh,
  nextCalendarColor,
  normalizeCalendarUrl,
  type CalendarErrorCode,
  type CalendarSourceKind,
} from "@/lib/calendar-sync";
import { isISODate, type ISODate } from "@/lib/dates";
import { serverT } from "@/server/i18n";
import { logAudit } from "./audit";
import { getSettings, updateSettingsSection } from "./settings";

/** What the browser gets about a calendar: never its address. */
export interface CalendarSourceView {
  id: string;
  name: string;
  color: string;
  kind: CalendarSourceKind;
  visible: boolean;
  position: number;
  eventCount: number;
  /** Site of a subscribed calendar (« calendar.google.com »). */
  site: string | null;
  fileName: string | null;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: CalendarErrorCode | null;
  /** A copy is available (subscribed calendars: at least one download worked). */
  hasCopy: boolean;
  createdAt: string;
}

/** One occurrence of another calendar's event, on the Calendar page. */
export interface ExternalCalendarEvent extends ImportedOccurrence {
  id: string;
  calendarId: string;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** A source without the content of its imported file (read only when the file must be parsed). */
type SourceMeta = Omit<CalendarSource, "fileContent">;
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { fileContent: _fileContent, ...META_COLUMNS } = getTableColumns(calendarSources);

function toView(row: SourceMeta, hasCopy: boolean): CalendarSourceView {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    kind: row.kind,
    visible: row.visible,
    position: row.position,
    eventCount: row.eventCount,
    site: row.kind === "URL" ? calendarUrlLabel(row.url) : null,
    fileName: row.fileName,
    lastAttemptAt: iso(row.lastAttemptAt),
    lastSuccessAt: iso(row.lastSuccessAt),
    lastError: row.lastError ?? null,
    hasCopy: row.kind === "FILE" ? true : hasCopy,
    createdAt: row.createdAt.toISOString(),
  };
}

/** The calm message of a reason, in the user's language (the screens word it again from `details.reason`). */
const calm = async (code: CalendarErrorCode) => new AppError(code === "INVALID_URL" || code === "NOT_CALENDAR" || code === "TOO_LARGE" ? "VALIDATION" : "UNAVAILABLE", (await serverT("calendar.errors"))(code), { reason: code });

/** Calm reason for anything that went wrong while reading a calendar (never the raw error: it may quote the address). */
export function calendarErrorCode(error: unknown): CalendarErrorCode {
  if (error instanceof IcsReadError) return "NOT_CALENDAR";
  const failure = safeFetchFailure(error);
  if (!failure) return "UNREACHABLE";
  switch (failure.reason) {
    case "INVALID_URL":
      return "INVALID_URL";
    case "BLOCKED":
      return "BLOCKED";
    case "TIMEOUT":
      return "TIMEOUT";
    case "TOO_LARGE":
      return "TOO_LARGE";
    case "TYPE":
      return "NOT_CALENDAR";
    case "HTTP":
      if (failure.status === 404 || failure.status === 410) return "NOT_FOUND";
      if (failure.status === 401 || failure.status === 403) return "FORBIDDEN";
      return "UNREACHABLE";
    default:
      return "UNREACHABLE";
  }
}

/** Downloads and reads a calendar address. Throws IcsReadError or a safeFetch AppError. */
async function download(url: string): Promise<{ text: string; calendar: ParsedCalendar }> {
  const resource = await safeFetch(url, {
    maxBytes: CALENDAR_MAX_BYTES,
    timeoutMs: CALENDAR_FETCH_TIMEOUT_MS,
    allowedTypes: null,
    accept: "text/calendar,application/ics;q=0.9,text/plain;q=0.8,*/*;q=0.5",
  });
  const text = resource.body.toString("utf8");
  return { text, calendar: readCalendar(text) };
}

// ---------------------------------------------------------------------------
// Parsed copies (kept in memory: a calendar is parsed once per downloaded version)
// ---------------------------------------------------------------------------

const parsedCache = new Map<string, { version: string; calendar: ParsedCalendar }>();
const MAX_PARSED = 12;

function remember(id: string, version: string, calendar: ParsedCalendar) {
  parsedCache.delete(id);
  parsedCache.set(id, { version, calendar });
  while (parsedCache.size > MAX_PARSED) parsedCache.delete(parsedCache.keys().next().value as string);
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

async function sourceRows() {
  return db
    .select({ source: META_COLUMNS, fetchedAt: calendarSourceCache.fetchedAt })
    .from(calendarSources)
    .leftJoin(calendarSourceCache, eq(calendarSourceCache.sourceId, calendarSources.id))
    .orderBy(asc(calendarSources.position), asc(calendarSources.createdAt));
}

export async function listCalendarSources(): Promise<CalendarSourceView[]> {
  const rows = await sourceRows();
  return rows.map((r) => toView(r.source, r.fetchedAt !== null));
}

async function getRow(id: string): Promise<SourceMeta> {
  const [row] = await db.select(META_COLUMNS).from(calendarSources).where(eq(calendarSources.id, id));
  if (!row) throw new AppError("NOT_FOUND", (await serverT("server.services.calendarSources"))("gone"));
  return row;
}

async function parsedOf(source: SourceMeta, fetchedAt: Date | null): Promise<ParsedCalendar | null> {
  const version = source.kind === "FILE" ? "file" : fetchedAt ? String(fetchedAt.getTime()) : null;
  if (!version) return null;
  const cached = parsedCache.get(source.id);
  if (cached && cached.version === version) return cached.calendar;
  let text: string | null = null;
  if (source.kind === "FILE") {
    const [file] = await db.select({ content: calendarSources.fileContent }).from(calendarSources).where(eq(calendarSources.id, source.id));
    text = file?.content ?? null;
  } else {
    const [copy] = await db.select({ content: calendarSourceCache.content }).from(calendarSourceCache).where(eq(calendarSourceCache.sourceId, source.id));
    text = copy?.content ?? null;
  }
  if (!text) return null;
  try {
    const calendar = readCalendar(text);
    remember(source.id, version, calendar);
    return calendar;
  } catch {
    return null;
  }
}

/**
 * Occurrences of every added calendar between two days (inclusive), in the user's timezone, from the copies already
 * saved (no download here). Hidden calendars are included: the page filters them, so showing one is instant.
 */
export async function getExternalEvents(from: ISODate, to: ISODate): Promise<ExternalCalendarEvent[]> {
  if (!isISODate(from) || !isISODate(to) || to < from) return [];
  const timeZone = (await getSettings()).general.timezone;
  const rows = await sourceRows();
  const untitled = (await serverT("server.lib.calendarSync"))("untitled");
  const out: ExternalCalendarEvent[] = [];
  for (const { source, fetchedAt } of rows) {
    const calendar = await parsedOf(source, fetchedAt);
    if (!calendar) continue;
    for (const occ of expandCalendar(calendar, { from, to, timeZone, untitled })) out.push({ ...occ, id: `${source.id}:${occ.key}`, calendarId: source.id });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Adding, changing, removing
// ---------------------------------------------------------------------------

async function nextPosition() {
  const [row] = await db.select({ value: max(calendarSources.position) }).from(calendarSources);
  return (row?.value ?? -1) + 1;
}

async function usedColors() {
  return (await db.select({ color: calendarSources.color }).from(calendarSources)).map((r) => r.color);
}

const cleanName = (name: string | null | undefined) => (name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);

/** Subscribes to a calendar address: it is read right away (a wrong address is refused, nothing is saved). */
export async function addCalendarFromUrl(input: { url: string; name?: string | null; color?: string | null }, ctx: Ctx): Promise<CalendarSourceView> {
  const normalized = normalizeCalendarUrl(String(input.url ?? ""));
  if (!normalized.ok) throw await calm("INVALID_URL");
  const url = normalized.url;
  const t = await serverT("server.services.calendarSources");
  const existing = (await db.select({ name: calendarSources.name, url: calendarSources.url }).from(calendarSources).where(eq(calendarSources.kind, "URL"))).find((r) => r.url === url);
  if (existing) throw new AppError("CONFLICT", t("duplicate", { name: existing.name }));
  let downloaded: Awaited<ReturnType<typeof download>>;
  try {
    downloaded = await download(url);
  } catch (error) {
    throw await calm(calendarErrorCode(error));
  }
  const now = new Date();
  const name = cleanName(input.name) || cleanName(downloaded.calendar.name) || defaultCalendarName(url, null, await serverT("server.lib.calendarSync"));
  const color = isCalendarColor(input.color) ? input.color.toLowerCase() : nextCalendarColor(await usedColors());
  const position = await nextPosition();
  let row: SourceMeta;
  try {
    row = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(calendarSources)
        .values({ name, color, kind: "URL", url, visible: true, position, eventCount: downloaded.calendar.eventCount, lastAttemptAt: now, lastSuccessAt: now })
        .returning(META_COLUMNS);
      await tx.insert(calendarSourceCache).values({ sourceId: created.id, content: downloaded.text, fetchedAt: now });
      await logAudit(tx, { entityType: "calendar", entityId: created.id, action: "CREATE", summary: t("added", { name }) }, ctx);
      return created;
    });
  } catch {
    // A failed query quotes its parameters (the address) in its message: never passed on, never logged.
    throw new AppError("UNAVAILABLE", t("notSaved"));
  }
  remember(row.id, String(now.getTime()), downloaded.calendar);
  return toView(row, true);
}

/** Imports a calendar file once (its events are copied; they do not change afterwards). */
export async function addCalendarFromFile(input: { content: string; fileName?: string | null; name?: string | null; color?: string | null }, ctx: Ctx): Promise<CalendarSourceView> {
  const content = String(input.content ?? "");
  if (Buffer.byteLength(content, "utf8") > CALENDAR_MAX_BYTES) throw await calm("TOO_LARGE");
  let calendar: ParsedCalendar;
  try {
    calendar = readCalendar(content);
  } catch {
    throw new AppError("VALIDATION", (await serverT("calendar.add"))("fileNotCalendar"), { reason: "NOT_CALENDAR" });
  }
  const fileName = cleanName(input.fileName).slice(0, 120) || null;
  const name = cleanName(input.name) || cleanName(calendar.name) || defaultCalendarName(null, fileName, await serverT("server.lib.calendarSync"));
  const color = isCalendarColor(input.color) ? input.color.toLowerCase() : nextCalendarColor(await usedColors());
  const now = new Date();
  const [row] = await db
    .insert(calendarSources)
    .values({ name, color, kind: "FILE", fileContent: content, fileName, visible: true, position: await nextPosition(), eventCount: calendar.eventCount, lastAttemptAt: now, lastSuccessAt: now })
    .returning(META_COLUMNS);
  await logAudit(db, { entityType: "calendar", entityId: row.id, action: "CREATE", summary: (await serverT("server.services.calendarSources"))("imported", { name }) }, ctx);
  remember(row.id, "file", calendar);
  return toView(row, true);
}

export async function updateCalendarSource(id: string, patch: { name?: string | null; color?: string | null; visible?: boolean }, ctx: Ctx): Promise<CalendarSourceView> {
  const row = await getRow(id);
  const t = await serverT("server.services.calendarSources");
  const values: Partial<SourceMeta> = {};
  if (patch.name !== undefined) {
    const name = cleanName(patch.name);
    if (!name) throw new AppError("VALIDATION", t("nameRequired"));
    values.name = name;
  }
  if (patch.color !== undefined) {
    if (!isCalendarColor(patch.color)) throw new AppError("VALIDATION", t("colorRequired"));
    values.color = patch.color.toLowerCase();
  }
  if (patch.visible !== undefined) values.visible = Boolean(patch.visible);
  if (!Object.keys(values).length) return toView(row, true);
  const [updated] = await db.update(calendarSources).set(values).where(eq(calendarSources.id, id)).returning(META_COLUMNS);
  if (values.name || values.color) await logAudit(db, { entityType: "calendar", entityId: id, action: "UPDATE", summary: t("updated", { name: updated.name }) }, ctx);
  const [copy] = await db.select({ id: calendarSourceCache.sourceId }).from(calendarSourceCache).where(eq(calendarSourceCache.sourceId, id));
  return toView(updated, Boolean(copy));
}

/** Removes a calendar from Career OS (its events disappear from the Calendar page; nothing changes in the original). */
export async function removeCalendarSource(id: string, ctx: Ctx) {
  const row = await getRow(id);
  await db.delete(calendarSources).where(eq(calendarSources.id, id));
  parsedCache.delete(id);
  await logAudit(db, { entityType: "calendar", entityId: id, action: "DELETE", summary: (await serverT("server.services.calendarSources"))("removed", { name: row.name }) }, ctx);
  return { id };
}

// ---------------------------------------------------------------------------
// Refresh
// ---------------------------------------------------------------------------

const inflight = new Map<string, Promise<CalendarSourceView>>();

/**
 * Downloads a subscribed calendar again. On failure the last good copy stays and the reason is recorded (no error is
 * thrown: the page shows a calm message). Imported files have nothing to refresh.
 */
export async function refreshCalendarSource(id: string): Promise<CalendarSourceView> {
  const running = inflight.get(id);
  if (running) return running;
  const task = (async () => {
    const row = await getRow(id);
    const [copy] = await db.select({ fetchedAt: calendarSourceCache.fetchedAt }).from(calendarSourceCache).where(eq(calendarSourceCache.sourceId, id));
    if (row.kind !== "URL" || !row.url) return toView(row, Boolean(copy));
    const now = new Date();
    try {
      const { text, calendar } = await download(row.url);
      const [updated] = await db.transaction(async (tx) => {
        await tx
          .insert(calendarSourceCache)
          .values({ sourceId: id, content: text, fetchedAt: now })
          .onConflictDoUpdate({ target: calendarSourceCache.sourceId, set: { content: text, fetchedAt: now } });
        return tx.update(calendarSources).set({ eventCount: calendar.eventCount, lastAttemptAt: now, lastSuccessAt: now, lastError: null }).where(eq(calendarSources.id, id)).returning(META_COLUMNS);
      });
      remember(id, String(now.getTime()), calendar);
      return toView(updated ?? row, true);
    } catch (error) {
      const [updated] = await db.update(calendarSources).set({ lastAttemptAt: now, lastError: calendarErrorCode(error) }).where(eq(calendarSources.id, id)).returning(META_COLUMNS);
      return toView(updated ?? row, Boolean(copy));
    }
  })().finally(() => inflight.delete(id));
  inflight.set(id, task);
  return task;
}

/** Refreshes, side by side, every subscribed calendar whose copy is older than 30 minutes (or missing). */
export async function refreshStaleCalendars(now: Date = new Date()): Promise<{ refreshed: number; updated: number; sources: CalendarSourceView[] }> {
  const rows = await sourceRows();
  const stale = rows.filter((r) => needsRefresh(r.source, r.fetchedAt !== null, now));
  const results = await Promise.allSettled(stale.map((r) => refreshCalendarSource(r.source.id)));
  const updated = results.filter((r) => r.status === "fulfilled" && !r.value.lastError).length;
  return { refreshed: stale.length, updated, sources: await listCalendarSources() };
}

// ---------------------------------------------------------------------------
// View preferences
// ---------------------------------------------------------------------------

export async function setHiddenCalendarKinds(kinds: string[], ctx: Ctx) {
  const unique = [...new Set(kinds.filter((k) => typeof k === "string" && /^[A-Z_]{2,30}$/.test(k)))];
  return updateSettingsSection("calendar", { hiddenKinds: unique }, ctx);
}
