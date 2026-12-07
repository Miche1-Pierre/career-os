/**
 * Real timetables and real routes of the trips (« Trajets »). For each option made of public transport, the trains or
 * buses that really run on the day of the trip, read from the operators' published timetables through Transitous
 * (asked through the option's own stations, so a detour via Luxembourg gets the Luxembourg trains), and the line they
 * follow on the map; for car and carpool legs, the road (OSRM on the FOSSGIS servers) with its time and distance.
 * Terms, queue and switch of both services: `routing.ts`. Only coordinates and stop ids are sent.
 *
 * Saved on the options (`timetables`, `track`, and `path` / `road` on road legs), so the screens and the assistant
 * read them without asking again. Nothing is invented: a day beyond the published timetables says so, a route the
 * timetables don't know says « nothing found ». The pure part is in src/lib/timetables.ts.
 */
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/server/db";
import { moves, moveTrips, type MoveTrip } from "@/server/db/schema";
import { notFound, type Ctx } from "@/server/context";
import { addDays, todayISO } from "@/lib/dates";
import { normalizeOptions, type TripLeg, type TripOption } from "@/lib/trips";
import {
  dayWindow,
  defaultTimetableDate,
  parseOsrmRoad,
  parseStops,
  parseTimetable,
  pickStops,
  probeDate,
  roadLegs,
  timetableEnds,
  timetableHubs,
  timetableModes,
  trackFromPlan,
  tripTimetableInputSchema,
  vehicleLines,
  type OptionTimetable,
  type StopMatch,
  type TimetableDirection,
  type TimetableHub,
  type TimetableStatus,
  type TripTimetableInput,
} from "@/lib/timetables";
import { serverT } from "@/server/i18n";
import { logAudit } from "./audit";
import { getSettings } from "./settings";
import { getJson, isPaused, onRoutingReset, pause, routingDeps, routingEnabled, ServiceDown, throttled } from "./routing";
import { tripView, type TripView } from "./trips";

/** Transitous requests for timetables per 24 hours, for the whole install (with the commutes, far below their ~720). */
export const TIMETABLE_DAILY_LIMIT = 200;
/** A road measured stays good this long. */
const ROAD_FRESH_DAYS = 90;

/** The same question asked again soon (two options on the same tracks, a refresh) is answered from memory. */
const ANSWER_FRESH_MS = 15 * 60_000;
const ANSWERS_KEPT = 40;

const asked: number[] = [];
const stops = new Map<string, StopMatch[]>();
const answers = new Map<string, { at: number; body: unknown }>();
onRoutingReset(() => {
  asked.length = 0;
  stops.clear();
  answers.clear();
});

function transitLeft() {
  const since = Date.now() - 86_400_000;
  while (asked.length && asked[0] < since) asked.shift();
  return TIMETABLE_DAILY_LIMIT - asked.length;
}

class OutOfQuota extends Error {}

/** One request to Transitous, in the shared queue, counted. */
async function transit(path: string, params: Record<string, string>, timeoutMs = 45_000) {
  if (transitLeft() <= 0) throw new OutOfQuota();
  if (isPaused("transit")) throw new ServiceDown();
  try {
    return await throttled("transit", () => {
      asked.push(Date.now());
      return getJson(`${routingDeps().transitUrl}${path}?${new URLSearchParams(params)}`, timeoutMs);
    });
  } catch (e) {
    if (e instanceof ServiceDown) pause("transit");
    throw e;
  }
}

/** Stops of the timetables around a station (cached for the life of the app: stations don't move). */
async function stopsNear(hub: TimetableHub): Promise<StopMatch[]> {
  const key = `${hub.lat.toFixed(3)},${hub.lng.toFixed(3)}`;
  const known = stops.get(key);
  if (known) return known;
  const { status, body } = await transit("/api/v1/reverse-geocode", { place: `${hub.lat.toFixed(6)},${hub.lng.toFixed(6)}`, type: "STOP" }, 15_000);
  const list = status < 400 ? parseStops(body) : [];
  stops.set(key, list);
  return list;
}

interface Query {
  from: { lat: number; lng: number };
  to: { lat: number; lng: number };
  modes: string[];
  via: string[];
  maxTransfers: number;
}

const place = (p: { lat: number; lng: number }) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/** A plan of Transitous, or the same one read a few minutes ago. Null when it has no answer. */
async function plan(params: Record<string, string>) {
  const key = new URLSearchParams(params).toString();
  const known = answers.get(key);
  if (known && Date.now() - known.at < ANSWER_FRESH_MS) return known.body;
  const { status, body } = await transit("/api/v6/plan", params);
  if (status >= 400) return null;
  answers.delete(key);
  answers.set(key, { at: Date.now(), body });
  while (answers.size > ANSWERS_KEPT) answers.delete(answers.keys().next().value!);
  return body;
}

/** Every departure of a day through the option's stations. */
async function dayPlan(q: Query, date: string) {
  const window = dayWindow(date, q.from.lng);
  const params: Record<string, string> = {
    fromPlace: place(q.from),
    toPlace: place(q.to),
    time: window.time,
    searchWindow: String(window.searchWindow),
    timetableView: "true",
    numItineraries: "40",
    maxTransfers: String(q.maxTransfers),
    detailedLegs: "false",
    transitModes: q.modes.join(","),
  };
  if (q.via.length) params.via = q.via.join(",");
  return plan(params);
}

/** The quickest departure again, with the line of its vehicles. */
async function linePlan(q: Query, startTime: string) {
  const params: Record<string, string> = {
    fromPlace: place(q.from),
    toPlace: place(q.to),
    time: startTime,
    searchWindow: "60",
    numItineraries: "1",
    maxTransfers: String(q.maxTransfers),
    detailedLegs: "true",
    detailedTransfers: "false",
    transitModes: q.modes.join(","),
  };
  if (q.via.length) params.via = q.via.join(",");
  return plan(params);
}

/** The road of a car leg: time, distance and line (null when there is none). */
async function road(leg: TripLeg) {
  if (isPaused("osrm")) throw new ServiceDown();
  const points = `${leg.fromLng!.toFixed(6)},${leg.fromLat!.toFixed(6)};${leg.toLng!.toFixed(6)},${leg.toLat!.toFixed(6)}`;
  try {
    const { status, body } = await throttled("osrm", () =>
      getJson(`${routingDeps().osrmUrl}/routed-car/route/v1/driving/${points}?overview=simplified&geometries=polyline&alternatives=false&steps=false`, 20_000),
    );
    return parseOsrmRoad(status, body);
  } catch (e) {
    if (e instanceof ServiceDown) pause("osrm");
    throw e;
  }
}

export type TimetableOutcome = TimetableStatus | "NO_DATE" | "NOT_PLACED" | "NO_TIMETABLE";

export interface TimetableResult {
  optionId: string;
  title: string;
  /** What was read: the timetables (public transport) or the road (car legs). */
  kind: "TIMETABLE" | "ROAD";
  outcome: TimetableOutcome;
  date: string | null;
  departures: number;
}

export interface TimetableRun {
  /** False when routing is turned off (ROUTING=off). */
  enabled: boolean;
  direction: TimetableDirection;
  date: string | null;
  /** Why it stopped before the end: a service did not answer, the day's quota is used, or it took too long. */
  stopped: "unavailable" | "quota" | "time" | null;
  results: TimetableResult[];
  trip: TripView;
}

async function loadRow(id: string): Promise<MoveTrip> {
  const [row] = await db.select().from(moveTrips).where(and(eq(moveTrips.id, id), isNull(moveTrips.deletedAt)));
  if (!row) throw notFound("Trip");
  return row;
}

async function moveCountry(moveId: string) {
  const [move] = await db.select({ country: moves.country }).from(moves).where(eq(moves.id, moveId));
  return move?.country ?? null;
}

/** What one option learned: its timetable for a direction, its line, the roads of its legs. */
interface Learned {
  timetable?: OptionTimetable;
  track?: string[];
  roads: Map<string, Pick<TripLeg, "path" | "road">>;
}

/** The timetable of one option for a day: through its stations (the busiest stop first, the next one if nothing runs). */
async function readOptionTimetable(
  option: TripOption,
  row: MoveTrip,
  direction: TimetableDirection,
  date: string,
  today: string,
  timeZone: string,
): Promise<{ outcome: TimetableOutcome; timetable?: OptionTimetable; track?: string[] }> {
  const modes = timetableModes(option)!;
  const ends = timetableEnds(option, row, direction);
  if (!ends) return { outcome: "NOT_PLACED" };
  const hubs = timetableHubs(option, ends, direction);
  const candidates: string[][] = [];
  for (const hub of hubs) {
    const ids = pickStops(await stopsNear(hub), hub);
    if (!ids.length) return { outcome: "NOT_PLACED" };
    candidates.push(ids);
  }
  const vehicles = option.legs.filter((l) => l.mode !== "WALK").length;
  const base = { from: ends.from, to: ends.to, modes, maxTransfers: Math.min(6, vehicles + 2) };

  // Its own trains when the option names them (« OUIGO » and « TGV INOUI » share the same tracks).
  const lines = vehicleLines(option);
  let query: Query = { ...base, via: candidates.map((c) => c[0]) };
  let parsed = parseTimetable(await dayPlan(query, date), date, timeZone, lines);
  if (!parsed.departures.length && candidates.some((c) => c.length > 1)) {
    query = { ...base, via: candidates.map((c) => c[1] ?? c[0]) };
    parsed = parseTimetable(await dayPlan(query, date), date, timeZone, lines);
  }

  let status: TimetableStatus = parsed.departures.length ? "FOUND" : "NONE";
  let track: string[] | undefined;
  if (parsed.quickest) {
    track = trackFromPlan(await linePlan(query, parsed.quickest.startTime), parsed.quickest.tripIds);
  } else {
    const probe = probeDate(date, today);
    if (probe && parseTimetable(await dayPlan(query, probe), probe, timeZone).departures.length) status = "NOT_PUBLISHED";
  }
  return { outcome: status, timetable: { direction, date, checkedAt: today, status, departures: parsed.departures, otherLines: parsed.otherLines }, track: track?.length ? track : undefined };
}

/**
 * Reads the real timetables of a trip's options for a day (one option, or every option not ruled out) and measures
 * their road legs, then saves them on the options. Sequential and within a time budget: what is not done in time
 * stays as it was (`stopped`). The user's choices, notes and figures are never touched.
 */
export async function readTripTimetables(tripId: string, raw: TripTimetableInput, ctx: Ctx, options: { budgetMs?: number } = {}): Promise<TimetableRun> {
  const input = tripTimetableInputSchema.parse(raw ?? {});
  const row = await loadRow(tripId);
  const settings = await getSettings();
  const timeZone = settings.general.timezone;
  const today = todayISO(timeZone);
  const direction: TimetableDirection = input.direction ?? "OUT";
  const date = input.date ?? defaultTimetableDate(row, direction, today);
  const all = normalizeOptions(row.options);
  let targets = all.filter((o) => o.status !== "EXCLUDED");
  if (input.optionId) {
    const one = all.find((o) => o.id === input.optionId);
    if (!one) throw notFound("Trip option");
    targets = [one];
  }
  const country = await moveCountry(row.moveId);
  if (!routingEnabled()) return { enabled: false, direction, date, stopped: null, results: [], trip: tripView(row, country) };

  const deadline = Date.now() + (options.budgetMs ?? 120_000);
  const learned = new Map<string, Learned>();
  const results: TimetableResult[] = [];
  let stopped: TimetableRun["stopped"] = null;

  for (const option of targets) {
    if (Date.now() >= deadline) {
      stopped = "time";
      break;
    }
    const got: Learned = { roads: new Map() };
    try {
      if (timetableModes(option)) {
        if (!date) {
          results.push({ optionId: option.id, title: option.title, kind: "TIMETABLE", outcome: "NO_DATE", date: null, departures: 0 });
        } else {
          const r = await readOptionTimetable(option, row, direction, date, today, timeZone);
          if (r.timetable) got.timetable = r.timetable;
          if (r.track) got.track = r.track;
          results.push({ optionId: option.id, title: option.title, kind: "TIMETABLE", outcome: r.outcome, date, departures: r.timetable?.departures.length ?? 0 });
        }
      }
      const legs = roadLegs(option).filter((l) => !l.path || !l.road || l.road.checkedAt < addDays(today, -ROAD_FRESH_DAYS));
      let measured = 0;
      for (const leg of legs) {
        const found = await road(leg);
        if (found) {
          got.roads.set(leg.id, { path: found.path, road: { durationMin: found.durationMin, distanceKm: found.distanceKm, checkedAt: today } });
          measured++;
        }
      }
      if (roadLegs(option).length && !timetableModes(option)) {
        results.push({ optionId: option.id, title: option.title, kind: "ROAD", outcome: measured || !legs.length ? "FOUND" : "NONE", date: null, departures: 0 });
      } else if (!timetableModes(option) && !roadLegs(option).length && input.optionId) {
        results.push({ optionId: option.id, title: option.title, kind: "TIMETABLE", outcome: "NO_TIMETABLE", date: null, departures: 0 });
      }
    } catch (e) {
      if (e instanceof OutOfQuota) stopped = "quota";
      else if (e instanceof ServiceDown) stopped = "unavailable";
      else throw e;
    }
    if (got.timetable || got.track || got.roads.size) learned.set(option.id, got);
    if (stopped) break;
  }

  // Written on the options as they are now (the user may have changed one meanwhile): only what was read is set.
  let next = row;
  if (learned.size) {
    const fresh = await loadRow(tripId);
    const list = normalizeOptions(fresh.options).map((o) => {
      const got = learned.get(o.id);
      if (!got) return o;
      return {
        ...o,
        timetables: got.timetable ? [...o.timetables.filter((t) => t.direction !== got.timetable!.direction), got.timetable] : o.timetables,
        track: got.track ?? o.track,
        legs: o.legs.map((l) => ({ ...l, ...(got.roads.get(l.id) ?? {}) })),
      };
    });
    [next] = await db.update(moveTrips).set({ options: list }).where(eq(moveTrips.id, tripId)).returning();
    const t = await serverT("server.services.trips");
    await logAudit(db, { entityType: "move", entityId: row.moveId, action: "UPDATE", summary: t("timetablesRead", { title: row.title, count: learned.size }) }, ctx);
  }
  return { enabled: true, direction, date, stopped, results, trip: tripView(next, country) };
}

