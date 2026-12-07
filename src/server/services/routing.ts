/**
 * The free public routing services the app asks, shared by the commutes of the housing listings
 * (`commutes.ts`) and the timetables of the trips (`timetables.ts`):
 *
 * - OSRM on the FOSSGIS servers (routing.openstreetmap.de, OpenStreetMap data) for walking, cycling and driving. Their
 *   terms: an identifying User-Agent, one request per second, one connection, no heavy use, the OpenStreetMap
 *   attribution and a « report an error » link next to the results
 *   (https://fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/);
 * - Transitous (https://transitous.org, MOTIS), community-run, for open-source non-commercial apps with light use: an
 *   identifying User-Agent with a contact (the project's site), a visible link to https://transitous.org/sources/, and
 *   a coordination above about 720 requests a day (we stay far below).
 *
 * One queue per service (one request at a time, a little more than a second apart), a pause after a failure, and the
 * switch: ROUTING=off turns every call off; always off in tests unless a test sets its own fetch. Only coordinates and
 * stop ids are sent, never an address, a name or anything about the person.
 */

/** Identifies the app and where to reach its authors, as both services ask; nothing about the person using it. */
export const USER_AGENT = `CareerOS/${process.env.APP_VERSION || "0.1"} (+https://get-career-os.vercel.app; self-hosted personal app)`;
/** A service that failed is left alone for a while. */
const PAUSE_AFTER_FAILURE_MS = 10 * 60_000;

export type RoutingProvider = "osrm" | "transit";

export interface RoutingDeps {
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
const lastCall = new Map<RoutingProvider, number>();
const queues = new Map<RoutingProvider, Promise<unknown>>();
const pausedUntil = new Map<RoutingProvider, number>();
const resetHooks: (() => void)[] = [];

/** Tests: a fake fetch (and routing on), or back to the defaults with no argument. */
export function __setRoutingForTesting(overrides?: Partial<RoutingDeps>) {
  deps = overrides ? { ...defaultDeps(), enabled: true, minIntervalMs: 0, ...overrides } : defaultDeps();
  lastCall.clear();
  queues.clear();
  pausedUntil.clear();
  for (const hook of resetHooks) hook();
}

/** Caches kept by the modules that use the services, emptied with them in tests. */
export function onRoutingReset(hook: () => void) {
  resetHooks.push(hook);
}

export function routingDeps(): RoutingDeps {
  return deps;
}

export function routingEnabled() {
  return deps.enabled;
}

/** One request at a time per service, at least `minIntervalMs` apart (FOSSGIS: one per second, one connection). */
export function throttled<T>(provider: RoutingProvider, fn: () => Promise<T>): Promise<T> {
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

export function isPaused(provider: RoutingProvider) {
  return (pausedUntil.get(provider) ?? 0) > Date.now();
}

export function pause(provider: RoutingProvider) {
  pausedUntil.set(provider, Date.now() + PAUSE_AFTER_FAILURE_MS);
}

/** The service is down, slow, refusing for rate or broken: nothing is cached, try again later. */
export class ServiceDown extends Error {}

export async function getJson(url: string, timeoutMs = 10_000): Promise<{ status: number; body: unknown }> {
  let res: Response;
  try {
    res = await deps.fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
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
