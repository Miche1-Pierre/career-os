/**
 * Real commute times from each housing listing to the workplace of its move, from free public routing services:
 *
 * - on foot and by bike: OSRM on the FOSSGIS servers (routing.openstreetmap.de, OpenStreetMap data). Their terms: an
 *   identifying User-Agent, one request per second, one connection, no heavy use, the OpenStreetMap attribution and a
 *   « report an error » link next to the results (https://fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/);
 * - by public transport: Transitous (https://transitous.org, MOTIS), community-run, for open-source non-commercial
 *   apps with light use: an identifying User-Agent with a contact (the project's site), a visible link to
 *   https://transitous.org/sources/, and a coordination above about 720 requests a day (we stay far below).
 *
 * Only coordinates are sent (the listing and the workplace), never an address, a name or anything about the person.
 * Results go to `commute_cache` (never exported), so each route is asked once and the pages never wait: the move page
 * asks for the missing ones in the background (`routeMissingCommutes`, a few seconds per call). When a service is
 * down, slow or out of quota, nothing is cached and the screens keep the straight-line estimate. The addresses of the
 * services can be changed (ROUTING_OSRM_URL, ROUTING_TRANSIT_URL, as FOSSGIS recommends) and routing turned off
 * (ROUTING=off; always off in tests unless a test sets its own fetch).
 */
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { commuteCache, housingListings, moves } from "@/server/db/schema";
import { notFound } from "@/server/context";
import {
  commuteArrivalTime,
  commuteTasks,
  routedCommutes,
  type CommuteMode,
  type CommuteTask,
  type LatLng,
  type ListingCommutes,
  type RouteResult,
  type TransitLine,
} from "@/lib/relocation";
import { getSettings } from "./settings";

/** Identifies the app and where to reach its authors, as both services ask; nothing about the person using it. */
const USER_AGENT = `CareerOS/${process.env.APP_VERSION || "0.1"} (+https://get-career-os.vercel.app; self-hosted personal app)`;
/** Public transport requests per 24 hours, for the whole install (Transitous asks to talk to them above ~720). */
export const TRANSIT_DAILY_LIMIT = 300;
/** A service that failed is left alone for a while. */
const PAUSE_AFTER_FAILURE_MS = 10 * 60_000;
/** Beyond this, the address is not near any street the router knows: no route rather than a route from somewhere else. */
const MAX_SNAP_METERS = 500;

type Provider = "osrm" | "transit";
const providerOf = (mode: CommuteMode): Provider => (mode === "TRANSIT" ? "transit" : "osrm");

interface RoutingDeps {
  fetch: typeof fetch;
  enabled: boolean;
  /** Minimum time between two requests to the same service. */
  minIntervalMs: number;
  osrmUrl: string;
  transitUrl: string;
  now: () => Date;
}

function defaultDeps(): RoutingDeps {
  return {
    fetch: (input, init) => fetch(input, init),
    enabled: process.env.ROUTING !== "off" && process.env.NODE_ENV !== "test" && !process.env.VITEST,
    minIntervalMs: 1100,
    osrmUrl: (process.env.ROUTING_OSRM_URL || "https://routing.openstreetmap.de").replace(/\/+$/, ""),
    transitUrl: (process.env.ROUTING_TRANSIT_URL || "https://api.transitous.org").replace(/\/+$/, ""),
    now: () => new Date(),
  };
}

let deps: RoutingDeps = defaultDeps();
const lastCall = new Map<Provider, number>();
const queues = new Map<Provider, Promise<unknown>>();
const pausedUntil = new Map<Provider, number>();
const inFlight = new Map<string, Promise<RouteResult | null>>();

/** Tests: a fake fetch (and routing on), or back to the defaults with no argument. */
export function __setRoutingForTesting(overrides?: Partial<RoutingDeps>) {
  deps = overrides ? { ...defaultDeps(), enabled: true, minIntervalMs: 0, ...overrides } : defaultDeps();
  lastCall.clear();
  queues.clear();
  pausedUntil.clear();
  inFlight.clear();
}

export function routingEnabled() {
  return deps.enabled;
}

/** One request at a time per service, at least `minIntervalMs` apart (FOSSGIS: one per second, one connection). */
function throttled<T>(provider: Provider, fn: () => Promise<T>): Promise<T> {
  const previous = queues.get(provider) ?? Promise.resolve();
  const run = previous
    .catch(() => undefined)
    .then(async () => {
      const wait = (lastCall.get(provider) ?? 0) + deps.minIntervalMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastCall.set(provider, Date.now());
      return fn();
    });
  queues.set(
    provider,
    run.catch(() => undefined),
  );
  return run;
}

class ServiceDown extends Error {}

async function getJson(url: string): Promise<{ status: number; body: unknown }> {
  let res: Response;
  try {
    res = await deps.fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new ServiceDown();
  }
  // Busy, refused for rate or broken: try again later, cache nothing.
  if (res.status === 429 || res.status >= 500) throw new ServiceDown();
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    if (res.ok) throw new ServiceDown();
  }
  return { status: res.status, body };
}

const NOT_FOUND: RouteResult = { found: false, minutes: null, meters: null, transfers: null, lines: [] };
/** MOTIS modes that are public transport (walking, cycling, cars, taxis on demand and planes are not). */
const TRANSIT = new Set([
  "TRANSIT", "TRAM", "SUBWAY", "METRO", "FERRY", "BUS", "COACH", "RAIL", "HIGHSPEED_RAIL", "LONG_DISTANCE", "NIGHT_RAIL",
  "REGIONAL_FAST_RAIL", "REGIONAL_RAIL", "SUBURBAN", "FUNICULAR", "AERIAL_LIFT", "AREAL_LIFT", "CABLE_CAR", "FLEX", "OTHER",
]);
const toMinutes = (seconds: number) => Math.max(1, Math.round(seconds / 60));

/** OSRM answer → route. Waypoints snapped far from the asked points mean there is no street there. */
export function parseOsrm(status: number, body: unknown): RouteResult {
  const b = (body ?? {}) as { code?: string; routes?: { duration?: number; distance?: number }[]; waypoints?: { distance?: number }[] };
  if (status >= 400 || b.code !== "Ok") {
    if (status >= 400 || b.code === "NoRoute" || b.code === "NoSegment" || b.code === "InvalidValue" || b.code === "InvalidQuery") return NOT_FOUND;
    throw new ServiceDown();
  }
  const route = b.routes?.[0];
  if (!route || typeof route.duration !== "number" || typeof route.distance !== "number") return NOT_FOUND;
  if ((b.waypoints ?? []).some((w) => typeof w.distance === "number" && w.distance > MAX_SNAP_METERS)) return NOT_FOUND;
  return { found: true, minutes: toMinutes(route.duration), meters: Math.round(route.distance), transfers: null, lines: [] };
}

interface MotisLeg {
  mode?: string;
  routeShortName?: string;
  displayName?: string;
}

/**
 * MOTIS plan answer → the quickest public transport trip and its lines (an answer made only of walking is not public
 * transport). MOTIS gives no distance for the legs on board: none is kept.
 */
export function parseMotis(status: number, body: unknown): RouteResult {
  if (status >= 400) return NOT_FOUND;
  const b = (body ?? {}) as { itineraries?: { duration?: number; transfers?: number; legs?: MotisLeg[] }[] };
  const trips = (b.itineraries ?? []).filter((it) => typeof it.duration === "number" && (it.legs ?? []).some((l) => l.mode && TRANSIT.has(l.mode)));
  if (!trips.length) return NOT_FOUND;
  const best = trips.reduce((a, c) => (c.duration! < a.duration! ? c : a));
  const lines: TransitLine[] = (best.legs ?? [])
    .filter((l) => l.mode && TRANSIT.has(l.mode))
    .slice(0, 6)
    .map((l) => ({ mode: l.mode!.slice(0, 24), name: (l.routeShortName || l.displayName || "").trim().slice(0, 16) || null }));
  return { found: true, minutes: toMinutes(best.duration!), meters: null, transfers: typeof best.transfers === "number" ? best.transfers : null, lines };
}

function osrmUrl(mode: "WALK" | "BIKE", from: LatLng, to: LatLng) {
  const profile = mode === "WALK" ? "foot" : "bike";
  const points = `${from.lng.toFixed(6)},${from.lat.toFixed(6)};${to.lng.toFixed(6)},${to.lat.toFixed(6)}`;
  return `${deps.osrmUrl}/routed-${profile}/route/v1/${profile}/${points}?overview=false&alternatives=false&steps=false`;
}

function transitUrl(from: LatLng, to: LatLng, today: string) {
  const params = new URLSearchParams({
    fromPlace: `${from.lat.toFixed(6)},${from.lng.toFixed(6)}`,
    toPlace: `${to.lat.toFixed(6)},${to.lng.toFixed(6)}`,
    time: commuteArrivalTime(today, to.lng),
    arriveBy: "true",
    detailedLegs: "false",
    numItineraries: "3",
  });
  return `${deps.transitUrl}/api/v6/plan?${params}`;
}

/** Asks a service for one route: the route, « no route », or null when the service could not answer (nothing cached). */
async function askService(task: CommuteTask, today: string): Promise<RouteResult | null> {
  const provider = providerOf(task.mode);
  if ((pausedUntil.get(provider) ?? 0) > Date.now()) return null;
  try {
    return await throttled(provider, async () => {
      if (task.mode === "TRANSIT") {
        const { status, body } = await getJson(transitUrl(task.from, task.to, today));
        return parseMotis(status, body);
      }
      const { status, body } = await getJson(osrmUrl(task.mode, task.from, task.to));
      return parseOsrm(status, body);
    });
  } catch {
    pausedUntil.set(provider, Date.now() + PAUSE_AFTER_FAILURE_MS);
    return null;
  }
}

async function saveRoute(task: CommuteTask, route: RouteResult) {
  const set = { found: route.found, minutes: route.minutes, meters: route.meters, transfers: route.transfers, lines: route.lines ?? [], fetchedAt: deps.now() };
  await db
    .insert(commuteCache)
    .values({ key: task.key, mode: task.mode, ...set })
    .onConflictDoUpdate({ target: commuteCache.key, set });
}

export interface CachedRoute extends RouteResult {
  fetchedAt: Date;
}

/** Cached routes by key (stale ones included: an old route still beats an estimate while a new one is asked). */
export async function readRoutes(keys: string[]): Promise<Map<string, CachedRoute>> {
  const out = new Map<string, CachedRoute>();
  if (!keys.length) return out;
  try {
    const rows = await db.select().from(commuteCache).where(inArray(commuteCache.key, [...new Set(keys)]));
    for (const r of rows) out.set(r.key, { found: r.found, minutes: r.minutes, meters: r.meters, transfers: r.transfers, lines: r.lines, fetchedAt: r.fetchedAt });
  } catch {
    // A missing cache never stops a page: the estimates show instead.
  }
  return out;
}

async function transitAskedToday(): Promise<number> {
  const since = new Date(deps.now().getTime() - 86_400_000);
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(commuteCache)
    .where(and(eq(commuteCache.mode, "TRANSIT"), gt(commuteCache.fetchedAt, since)));
  return row?.n ?? 0;
}

async function todayISO() {
  const settings = await getSettings();
  return new Intl.DateTimeFormat("en-CA", { timeZone: settings.general.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(deps.now());
}

async function loadMove(moveId: string) {
  const [move] = await db
    .select({ id: moves.id, workLat: moves.workLat, workLng: moves.workLng })
    .from(moves)
    .where(and(eq(moves.id, moveId), isNull(moves.deletedAt)));
  if (!move) throw notFound("Move");
  const listings = await db
    .select({ id: housingListings.id, lat: housingListings.lat, lng: housingListings.lng, status: housingListings.status, pick: housingListings.pick })
    .from(housingListings)
    .where(and(eq(housingListings.moveId, moveId), isNull(housingListings.deletedAt)));
  return { move, listings };
}

export interface CommuteRoutingResult {
  /** False when routing is turned off (ROUTING=off): the screens keep the estimates. */
  enabled: boolean;
  /** Routes still to compute for this move. */
  pending: number;
  /** Routes learned by this call. */
  progressed: number;
  /** Why it stopped early: a service did not answer, or the day's public transport quota is used. */
  stopped: "unavailable" | "quota" | null;
  /** The ways to work of each located listing as now known (`at`: the position they were computed for). */
  listings: { id: string; at: string; commutes: ListingCommutes }[];
}

function listingUpdates(work: { lat: number | null; lng: number | null }, listings: { id: string; lat: number | null; lng: number | null }[], routes: Map<string, RouteResult>) {
  if (work.lat === null || work.lng === null) return [];
  const to = { lat: work.lat, lng: work.lng };
  return listings
    .filter((l) => l.lat !== null && l.lng !== null)
    .map((l) => ({ id: l.id, at: `${l.lat},${l.lng}`, commutes: routedCommutes({ lat: l.lat!, lng: l.lng! }, to, routes) }));
}

/**
 * Computes the missing routes of a move for up to `budgetMs` (both services in parallel, each at its own pace) and
 * saves them. `first`: the listing on screen, computed before the others.
 */
export async function routeMissingCommutes(moveId: string, options: { first?: string | null; budgetMs?: number } = {}): Promise<CommuteRoutingResult> {
  const { move, listings } = await loadMove(moveId);
  if (!deps.enabled) return { enabled: false, pending: 0, progressed: 0, stopped: null, listings: [] };
  const work = { lat: move.workLat, lng: move.workLng };
  const keys = commuteTasks(work, listings, new Map(), deps.now()).map((t) => t.key);

  const tasks = commuteTasks(work, listings, await readRoutes(keys), deps.now(), options.first);
  if (!tasks.length) return { enabled: true, pending: 0, progressed: 0, stopped: null, listings: [] };
  const today = await todayISO();
  const deadline = Date.now() + (options.budgetMs ?? 8000);
  let transitLeft = TRANSIT_DAILY_LIMIT - (await transitAskedToday());
  let progressed = 0;
  let stopped: CommuteRoutingResult["stopped"] = null;

  const worker = async (queue: CommuteTask[]) => {
    for (const task of queue) {
      if (Date.now() >= deadline) return;
      if (task.mode === "TRANSIT" && transitLeft <= 0) {
        stopped ??= "quota";
        return;
      }
      if (task.mode === "TRANSIT") transitLeft--;
      let pendingRoute = inFlight.get(task.key);
      if (!pendingRoute) {
        pendingRoute = askService(task, today).finally(() => inFlight.delete(task.key));
        inFlight.set(task.key, pendingRoute);
      }
      const route = await pendingRoute;
      if (!route) {
        stopped = "unavailable";
        return;
      }
      await saveRoute(task, route);
      progressed++;
    }
  };
  await Promise.all([worker(tasks.filter((t) => t.mode !== "TRANSIT")), worker(tasks.filter((t) => t.mode === "TRANSIT"))]);
  const routes = await readRoutes(keys);
  const left = commuteTasks(work, listings, routes, deps.now());
  return { enabled: true, pending: left.length, progressed, stopped, listings: progressed ? listingUpdates(work, listings, routes) : [] };
}
