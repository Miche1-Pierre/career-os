import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, useTempStorage } from "./helpers/db";
import { USER } from "@/server/context";
import {
  bikeMinutes,
  commuteArrivalTime,
  commuteCost,
  commuteMinutes,
  commuteRouteKey,
  commuteTasks,
  listingCommutes,
  normalizeBudget,
  routeIsFresh,
  transitLineKind,
  walkMinutes,
  type ListingStatus,
} from "@/lib/relocation";
import { __setRoutingForTesting, parseMotis, parseOsrm, routeMissingCommutes, TRANSIT_DAILY_LIMIT } from "@/server/services/commutes";
import { createMove, getMove, listListingLines, upsertListing } from "@/server/services/moves";
import * as s from "@/server/db/schema";

const work = { lat: 50.8466, lng: 4.3528 };
const home = { lat: 50.827, lng: 4.372 };

describe("commutes (pure)", () => {
  it("estimates walking and cycling from the straight line, never public transport", () => {
    expect(bikeMinutes(2.4)).toBe(15);
    expect(bikeMinutes(0.2)).toBe(5);
    const c = listingCommutes(2.4, {})!;
    expect(c.WALK).toMatchObject({ minutes: walkMinutes(2.4), km: 2.4, source: "estimate" });
    expect(c.BIKE).toMatchObject({ minutes: 15, source: "estimate" });
    expect(c.TRANSIT).toMatchObject({ minutes: null, source: "unknown" });
    expect(listingCommutes(null, {})).toBeNull();
  });

  it("prefers computed routes and says when a service found none", () => {
    const c = listingCommutes(2.4, {
      WALK: { found: true, minutes: 38, meters: 2854, transfers: null },
      BIKE: { found: false, minutes: null, meters: null, transfers: null },
      TRANSIT: { found: true, minutes: 24, meters: null, transfers: 1, lines: [{ mode: "BUS", name: "71" }] },
    })!;
    expect(c.WALK).toMatchObject({ minutes: 38, km: 2.9, source: "route" });
    // No bike route found: the estimate stays.
    expect(c.BIKE.source).toBe("estimate");
    expect(c.TRANSIT).toMatchObject({ minutes: 24, transfers: 1, lines: [{ mode: "BUS", name: "71" }], source: "route" });
    const none = listingCommutes(2.4, { TRANSIT: { found: false, minutes: null, meters: null, transfers: null } })!;
    expect(none.TRANSIT).toMatchObject({ minutes: null, source: "none" });
    expect(commuteMinutes(c, "TRANSIT")).toBe(24);
    expect(commuteMinutes(null, "WALK")).toBeNull();
  });

  it("prices walking and cycling as free and public transport as the budget's pass, never a made-up fare", () => {
    expect(commuteCost("WALK", { transitMonthly: 86 })).toEqual({ kind: "free" });
    expect(commuteCost("BIKE", { transitMonthly: 86 })).toEqual({ kind: "free" });
    expect(commuteCost("TRANSIT", { transitMonthly: 86 })).toEqual({ kind: "pass", monthly: 86 });
    expect(commuteCost("TRANSIT", normalizeBudget({ transitMonthly: 0 }))).toEqual({ kind: "unknown" });
  });

  it("keys routes by mode and ends rounded to about ten metres", () => {
    expect(commuteRouteKey("WALK", { lat: 50.82700001, lng: 4.37200004 }, work)).toBe("WALK:50.8270,4.3720>50.8466,4.3528");
    expect(commuteRouteKey("BIKE", home, work)).not.toBe(commuteRouteKey("WALK", home, work));
  });

  it("asks public transport for an arrival around 9 am on the next Tuesday", () => {
    // Sunday 6 December 2026 → Tuesday 8; Brussels (UTC+1 in winter) → 08:00 UTC.
    expect(commuteArrivalTime("2026-12-06", 4.35)).toBe("2026-12-08T08:00:00Z");
    // A Tuesday asks for the next one.
    expect(commuteArrivalTime("2026-12-08", 4.35)).toBe("2026-12-15T08:00:00Z");
    // London (UTC), Montreal (UTC-5: 8 am local is close enough), across a month end.
    expect(commuteArrivalTime("2026-12-28", -0.12)).toBe("2026-12-29T09:00:00Z");
    expect(commuteArrivalTime("2026-12-06", -73.57)).toBe("2026-12-08T13:00:00Z");
  });

  it("keeps routes for months, timetables for a month, « no route » for two weeks", () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
    expect(routeIsFresh("WALK", { found: true, fetchedAt: daysAgo(100) }, now)).toBe(true);
    expect(routeIsFresh("TRANSIT", { found: true, fetchedAt: daysAgo(31) }, now)).toBe(false);
    expect(routeIsFresh("BIKE", { found: false, fetchedAt: daysAgo(15) }, now)).toBe(false);
  });

  it("lists the routes to compute: open located listings, the one on screen first, fresh cache skipped", () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const listing = (id: string, status: ListingStatus, at: { lat: number; lng: number } | null, pick: string | null = null) => ({ id, status, pick, lat: at?.lat ?? null, lng: at?.lng ?? null });
    const listings = [
      listing("a", "NEW", home),
      listing("b", "VISITED", { lat: 50.83, lng: 4.36 }),
      listing("c", "EXCLUDED", { lat: 50.84, lng: 4.35 }),
      listing("d", "NEW", null),
      listing("e", "NEW", { lat: 50.85, lng: 4.34 }, "YES"),
    ];
    const cached = new Map([[commuteRouteKey("WALK", home, work), { found: true, fetchedAt: now }]]);
    const tasks = commuteTasks(work, listings, cached, now, "a");
    expect(tasks.map((t) => `${t.listingId}:${t.mode}`)).toEqual(["a:BIKE", "a:TRANSIT", "e:WALK", "e:BIKE", "e:TRANSIT", "b:WALK", "b:BIKE", "b:TRANSIT"]);
    expect(commuteTasks({ lat: null, lng: null }, listings, new Map(), now)).toEqual([]);
  });

  it("names public transport lines in everyday words", () => {
    expect(transitLineKind("BUS")).toBe("bus");
    expect(transitLineKind("SUBWAY")).toBe("metro");
    expect(transitLineKind("REGIONAL_RAIL")).toBe("train");
    expect(transitLineKind("SUBURBAN")).toBe("train");
    expect(transitLineKind("AERIAL_LIFT")).toBe("cable");
    expect(transitLineKind("SOMETHING_NEW")).toBe("other");
  });
});

describe("routing answers", () => {
  it("reads OSRM routes and refuses points far from any street", () => {
    const ok = { code: "Ok", routes: [{ duration: 2284, distance: 2854.3 }], waypoints: [{ distance: 3.4 }, { distance: 7.9 }] };
    expect(parseOsrm(200, ok)).toEqual({ found: true, minutes: 38, meters: 2854, transfers: null, lines: [] });
    expect(parseOsrm(200, { ...ok, waypoints: [{ distance: 3.4 }, { distance: 125_000 }] }).found).toBe(false);
    expect(parseOsrm(400, { code: "NoSegment" }).found).toBe(false);
    expect(parseOsrm(200, { code: "NoRoute" }).found).toBe(false);
  });

  it("takes the quickest public transport trip from MOTIS, with its lines", () => {
    const body = {
      itineraries: [
        { duration: 1500, transfers: 0, legs: [{ mode: "WALK" }, { mode: "BUS", routeShortName: "71" }, { mode: "WALK" }] },
        { duration: 1440, transfers: 1, legs: [{ mode: "WALK" }, { mode: "TRAM", routeShortName: "3" }, { mode: "SUBWAY", displayName: "M2" }, { mode: "WALK" }] },
      ],
    };
    expect(parseMotis(200, body)).toEqual({ found: true, minutes: 24, meters: null, transfers: 1, lines: [{ mode: "TRAM", name: "3" }, { mode: "SUBWAY", name: "M2" }] });
    expect(parseMotis(200, { itineraries: [{ duration: 600, transfers: 0, legs: [{ mode: "WALK" }] }] }).found).toBe(false);
    expect(parseMotis(200, { itineraries: [] }).found).toBe(false);
    expect(parseMotis(404, { error: "unknown feed id" }).found).toBe(false);
  });
});

describe("commutes from the routing services (database, mocked HTTP)", () => {
  let moveId: string;
  let listingId: string;
  const calls: { url: string; headers: Record<string, string> }[] = [];
  let osrmDown = false;
  let transitStatus = 200;

  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: Object.fromEntries(new Headers(init?.headers).entries()) });
    if (url.includes("/routed-")) {
      if (osrmDown) throw new TypeError("fetch failed");
      const foot = url.includes("/routed-foot/");
      return answer({ code: "Ok", routes: [{ duration: foot ? 2280 : 1020, distance: foot ? 2854 : 2845 }], waypoints: [{ distance: 3 }, { distance: 8 }] });
    }
    if (url.includes("/api/v6/plan")) {
      if (transitStatus !== 200) return answer({}, transitStatus);
      return answer({ itineraries: [{ duration: 1440, transfers: 0, legs: [{ mode: "WALK" }, { mode: "BUS", routeShortName: "71" }, { mode: "WALK" }] }] });
    }
    return answer({}, 404);
  }) as typeof fetch;

  beforeAll(async () => {
    useTempStorage();
    await createTestDb();
    const move = await createMove({ title: "Bruxelles", city: "Bruxelles", workAddress: "Rue de la Loi 16, Bruxelles", workLat: work.lat, workLng: work.lng, budget: { transitMonthly: 49 } }, USER);
    moveId = move.id;
    const l = await upsertListing({ moveId, title: "Chambre Ixelles", address: "Rue Malibran 12, Ixelles", lat: home.lat, lng: home.lng, rent: 650, charges: 80 }, USER);
    listingId = l.listing.id;
  });

  beforeEach(() => {
    calls.length = 0;
    osrmDown = false;
    transitStatus = 200;
    __setRoutingForTesting({ fetch: fakeFetch, osrmUrl: "https://osrm.test", transitUrl: "https://transit.test" });
  });

  afterAll(() => __setRoutingForTesting());

  it("shows estimates and counts the routes to compute before any is known", async () => {
    const m = await getMove(moveId);
    expect(m.routing).toEqual({ enabled: true, pending: 3 });
    const l = m.listings[0];
    expect(l.commutes?.WALK.source).toBe("estimate");
    expect(l.commutes?.TRANSIT.source).toBe("unknown");
  });

  it("computes the routes, sends only coordinates with an identifying User-Agent, and caches them", async () => {
    const r = await routeMissingCommutes(moveId, { first: listingId });
    expect(r).toMatchObject({ enabled: true, pending: 0, progressed: 3, stopped: null });
    expect(r.listings[0].commutes.TRANSIT).toMatchObject({ minutes: 24, source: "route", lines: [{ mode: "BUS", name: "71" }] });

    expect(calls.map((c) => new URL(c.url).pathname)).toEqual(
      expect.arrayContaining(["/routed-foot/route/v1/foot/4.372000,50.827000;4.352800,50.846600", "/routed-bike/route/v1/bike/4.372000,50.827000;4.352800,50.846600", "/api/v6/plan"]),
    );
    const plan = new URL(calls.find((c) => c.url.includes("/plan"))!.url);
    expect(plan.searchParams.get("fromPlace")).toBe("50.827000,4.372000");
    expect(plan.searchParams.get("arriveBy")).toBe("true");
    expect(plan.searchParams.get("time")).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:00:00Z$/);
    for (const c of calls) {
      expect(c.headers["user-agent"]).toMatch(/^CareerOS\/\S+ \(\+https:\/\/get-career-os\.vercel\.app/);
      // No address, name or listing title leaves the computer.
      expect(c.url).not.toMatch(/Malibran|Loi|Ixelles|Chambre/);
    }

    const m = await getMove(moveId);
    expect(m.routing.pending).toBe(0);
    const c = m.listings[0].commutes!;
    expect(c.WALK).toMatchObject({ minutes: 38, km: 2.9, source: "route" });
    expect(c.BIKE).toMatchObject({ minutes: 17, source: "route" });
    expect(c.TRANSIT).toMatchObject({ minutes: 24, transfers: 0, source: "route" });

    const lines = await listListingLines(moveId);
    expect(lines.listings[0].commuteMinutes).toEqual({ walk: 38, bike: 17, transit: 24 });

    calls.length = 0;
    expect((await routeMissingCommutes(moveId)).progressed).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it("keeps the estimates and caches nothing when a service is down", async () => {
    const far = await upsertListing({ moveId, title: "Studio Schaerbeek", lat: 50.867, lng: 4.377, rent: 700, charges: 50 }, USER);
    osrmDown = true;
    const r = await routeMissingCommutes(moveId);
    expect(r.stopped).toBe("unavailable");
    expect(r.progressed).toBe(1); // public transport still answered
    expect(r.pending).toBe(2);
    const l = (await getMove(moveId)).listings.find((x) => x.id === far.listing.id)!;
    expect(l.commutes?.WALK.source).toBe("estimate");
    expect(l.commutes?.TRANSIT.source).toBe("route");
    // Paused after the failure: the next call does not knock again.
    calls.length = 0;
    osrmDown = false;
    await routeMissingCommutes(moveId);
    expect(calls.filter((c) => c.url.includes("/routed-"))).toHaveLength(0);
  });

  it("does not cache a refusal for overload, and stores « no route » for an answer without one", async () => {
    const other = await upsertListing({ moveId, title: "Studio Uccle", lat: 50.8, lng: 4.33 }, USER);
    transitStatus = 429;
    const busy = await routeMissingCommutes(moveId, { first: other.listing.id });
    expect(busy.stopped).toBe("unavailable");
    __setRoutingForTesting({ fetch: fakeFetch, osrmUrl: "https://osrm.test", transitUrl: "https://transit.test" });
    transitStatus = 404;
    await routeMissingCommutes(moveId, { first: other.listing.id });
    const l = (await getMove(moveId)).listings.find((x) => x.id === other.listing.id)!;
    expect(l.commutes?.TRANSIT.source).toBe("none");
  });

  it("stops public transport at the daily quota", async () => {
    const { db } = await import("@/server/db");
    const extra = await upsertListing({ moveId, title: "Studio Etterbeek", lat: 50.836, lng: 4.389 }, USER);
    const now = new Date();
    await db.insert(s.commuteCache).values(Array.from({ length: TRANSIT_DAILY_LIMIT }, (_, i) => ({ key: `TRANSIT:quota-${i}`, mode: "TRANSIT" as const, found: false, fetchedAt: now })));
    const r = await routeMissingCommutes(moveId, { first: extra.listing.id });
    expect(r.stopped).toBe("quota");
    expect(calls.some((c) => c.url.includes("/plan"))).toBe(false);
    expect(calls.some((c) => c.url.includes("/routed-foot/"))).toBe(true);
  });

  it("does nothing when routing is off, and never exports the cache", async () => {
    __setRoutingForTesting();
    expect(await routeMissingCommutes(moveId)).toMatchObject({ enabled: false, progressed: 0 });
    expect((await getMove(moveId)).routing.enabled).toBe(false);
    const { exportAll } = await import("@/server/services/data-transfer");
    const file = await exportAll();
    expect(file.data).not.toHaveProperty("commuteCache");
    expect(Object.keys(file.counts)).not.toContain("commuteCache");
  });
});
