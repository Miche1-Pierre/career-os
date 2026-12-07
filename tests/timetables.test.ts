import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, useTempStorage } from "./helpers/db";
import { USER } from "@/server/context";
import { addDays, dayOfWeek, todayISO } from "@/lib/dates";
import { decodePolyline, encodePolyline, simplifyLine, simplifyTo, type LatLngTuple } from "@/lib/polyline";
import { newTripOption, normalizeOptions, optionLines, patchTripOption, type TripOptionInput } from "@/lib/trips";
import {
  dayWindow,
  defaultTimetableDate,
  departureLine,
  hasReturn,
  mapLines,
  parseOsrmRoad,
  parseStops,
  parseTimetable,
  pickStops,
  probeDate,
  readTimetables,
  roadLegs,
  timetableEnds,
  timetableHubs,
  timetableModes,
  timetableSummary,
  trackFromPlan,
  vehicleLines,
} from "@/lib/timetables";
import { createMove } from "@/server/services/moves";
import { getTrip, researchTrip, upsertTrip } from "@/server/services/trips";
import { readTripTimetables } from "@/server/services/timetables";
import { __setRoutingForTesting } from "@/server/services/routing";
import { handleMcpPayload } from "@/server/mcp/server";
import type { TripResearch } from "@/lib/trips";

/** Trimmed real answers of Transitous (07/12/2026), Nancy → Bruxelles-Midi on 2 January 2027. */
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "transitous-nancy-bruxelles.json"), "utf8")) as Record<"dayViaLuxembourg" | "dayDirect" | "lineViaLuxembourg", { itineraries: unknown[] }>;
const DAY = "2027-01-02";
const today = todayISO("Europe/Paris");

const at = {
  nancy: { lat: 48.6898, lng: 6.1743 },
  luxembourg: { lat: 49.6, lng: 6.1335 },
  brussels: { lat: 50.8357, lng: 4.3363 },
  parisEst: { lat: 48.8767, lng: 2.3592 },
  parisNord: { lat: 48.8809, lng: 2.3553 },
  metz: { lat: 49.1097, lng: 6.1771 },
};
const ll = (p: { lat: number; lng: number }, end: "from" | "to") => (end === "from" ? { fromLat: p.lat, fromLng: p.lng } : { toLat: p.lat, toLng: p.lng });

function options(): TripOptionInput[] {
  return [
    {
      title: "Via Luxembourg (TER + IC)",
      legs: [
        { mode: "TRAIN", from: "Nancy", to: "Luxembourg", ...ll(at.nancy, "from"), ...ll(at.luxembourg, "to"), operator: "SNCF (TER Grand Est)", priceMin: 25, currency: "EUR" },
        { mode: "TRAIN", from: "Luxembourg", to: "Bruxelles-Midi", ...ll(at.luxembourg, "from"), ...ll(at.brussels, "to"), operator: "SNCB" },
      ],
    },
    {
      title: "Via Paris (TGV + Eurostar)",
      legs: [
        { mode: "TRAIN", from: "Nancy", to: "Paris Est", ...ll(at.nancy, "from"), ...ll(at.parisEst, "to") },
        { mode: "WALK", from: "Paris Est", to: "Paris Nord", ...ll(at.parisEst, "from"), ...ll(at.parisNord, "to") },
        { mode: "TRAIN", from: "Paris Nord", to: "Bruxelles-Midi", ...ll(at.parisNord, "from"), ...ll(at.brussels, "to") },
      ],
    },
    { title: "Voiture", legs: [{ mode: "CAR", from: "Nancy", to: "Bruxelles", ...ll(at.nancy, "from"), ...ll(at.brussels, "to") }] },
    { title: "Avion", legs: [{ mode: "PLANE", from: "Metz-Nancy", to: "Bruxelles", ...ll(at.metz, "from"), ...ll(at.brussels, "to") }] },
  ];
}

const trip = { originLat: at.nancy.lat, originLng: at.nancy.lng, destinationLat: at.brussels.lat, destinationLng: at.brussels.lng };

describe("polylines", () => {
  it("decodes and encodes the usual format, and refuses broken text", () => {
    // Google's own example.
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([
      [38.5, -120.2],
      [40.7, -120.95],
      [43.252, -126.453],
    ]);
    const points: LatLngTuple[] = [
      [48.6898, 6.1743],
      [49.6, 6.1335],
      [50.8357, 4.3363],
    ];
    expect(decodePolyline(encodePolyline(points))).toEqual(points);
    expect(decodePolyline(encodePolyline(points, 6), 6)).toEqual(points);
    expect(decodePolyline("_p~iF~ps|U_ulL")).toEqual([]);
  });

  it("simplifies a long line, ends kept", () => {
    const line: LatLngTuple[] = Array.from({ length: 2001 }, (_, i) => [48 + i * 0.001, 6 + Math.sin(i / 50) * 0.0001] as LatLngTuple);
    const simple = simplifyLine(line, 0.001);
    expect(simple.length).toBe(2);
    expect(simple[0]).toEqual(line[0]);
    expect(simple[1]).toEqual(line[2000]);
    const zigzag: LatLngTuple[] = Array.from({ length: 1000 }, (_, i) => [48 + i * 0.01, 6 + (i % 2) * 0.05] as LatLngTuple);
    expect(simplifyTo(zigzag, 120).length).toBeLessThanOrEqual(120);
  });
});

describe("timetables (pure)", () => {
  const [lux, paris, car, plane] = options().map((o) => newTripOption(o, today, "AI"));

  it("knows which options have timetables and with which vehicles", () => {
    expect(timetableModes(lux)).toEqual(["RAIL"]);
    expect(timetableModes(paris)).toEqual(["RAIL"]);
    expect(timetableModes(newTripOption({ title: "Bus", legs: [{ mode: "BUS", from: "A", to: "B" }] }, today, "AI"))).toEqual(["BUS", "COACH"]);
    expect(timetableModes(car)).toBeNull();
    expect(timetableModes(plane)).toBeNull();
    expect(timetableModes(newTripOption({ title: "Rien" }, today, "USER"))).toBeNull();
    expect(roadLegs(car).length).toBe(1);
    expect(roadLegs(lux)).toEqual([]);
  });

  it("asks through the option's own stations (a walk between two stations of Paris counts once), both ways", () => {
    const ends = timetableEnds(lux, trip, "OUT")!;
    expect(ends).toEqual({ from: at.nancy, to: at.brussels });
    expect(timetableHubs(lux, ends, "OUT")).toMatchObject([{ name: "Luxembourg", lat: 49.6 }]);
    const viaParis = timetableHubs(paris, timetableEnds(paris, trip, "OUT")!, "OUT");
    expect(viaParis).toHaveLength(1);
    expect(viaParis[0]).toMatchObject({ name: "Paris Est" });
    expect(viaParis[0].modes).toContain("HIGHSPEED_RAIL");
    // The way back starts in Brussels and changes in Paris Nord.
    const back = timetableEnds(paris, trip, "BACK")!;
    expect(back).toEqual({ from: at.brussels, to: at.nancy });
    expect(timetableHubs(paris, back, "BACK")[0]).toMatchObject({ name: "Paris Nord" });
    // More than two stations: the two that make the biggest detour.
    const long = newTripOption(
      {
        title: "Long",
        legs: [
          { mode: "TRAIN", from: "Nancy", to: "Metz", ...ll(at.nancy, "from"), ...ll(at.metz, "to") },
          { mode: "TRAIN", from: "Metz", to: "Luxembourg", ...ll(at.metz, "from"), ...ll(at.luxembourg, "to") },
          { mode: "TRAIN", from: "Luxembourg", to: "Paris Est", ...ll(at.luxembourg, "from"), ...ll(at.parisEst, "to") },
          { mode: "TRAIN", from: "Paris Nord", to: "Bruxelles-Midi", ...ll(at.parisNord, "from"), ...ll(at.brussels, "to") },
        ],
      },
      today,
      "AI",
    );
    expect(timetableHubs(long, timetableEnds(long, trip, "OUT")!, "OUT").map((h) => h.name)).toEqual(["Luxembourg", "Paris Est"]);
  });

  it("picks the station among the stops nearby (not the tram stop in front of it)", () => {
    const matches = parseStops([
      { type: "STOP", id: "lu-tram", name: "Luxembourg, Gare Centrale (Tram)", lat: 49.5999, lon: 6.1334, modes: ["TRAM", "BUS"], importance: 0.0000009 },
      { type: "STOP", id: "be-sncb_8200100", name: "Luxembourg (LU)", lat: 49.6, lon: 6.1333, modes: ["REGIONAL_RAIL", "BUS"], importance: 0.0000037 },
      { type: "STOP", id: "fr-sncf-lux", name: "Luxembourg", lat: 49.5997, lon: 6.1347, modes: ["HIGHSPEED_RAIL", "REGIONAL_RAIL"], importance: 0.0000125 },
      { type: "ADDRESS", id: "x", name: "Rue", lat: 49.6, lon: 6.13 },
      { name: "broken" },
    ]);
    expect(matches.map((m) => m.id)).toEqual(["lu-tram", "be-sncb_8200100", "fr-sncf-lux"]);
    const hub = timetableHubs(lux, timetableEnds(lux, trip, "OUT")!, "OUT")[0];
    expect(pickStops(matches, hub)).toEqual(["fr-sncf-lux", "be-sncb_8200100"]);
  });

  it("chooses the day: the trip's, its return, or the next Friday and Sunday for weekends home", () => {
    expect(dayWindow(DAY, 6.17)).toEqual({ time: "2027-01-02T02:00:00Z", searchWindow: 75600 });
    expect(defaultTimetableDate({ kind: "OUTBOUND", date: DAY, returnDate: null }, "OUT", today)).toBe(DAY);
    expect(defaultTimetableDate({ kind: "OUTBOUND", date: null, returnDate: null }, "OUT", today)).toBeNull();
    expect(defaultTimetableDate({ kind: "ROUND_TRIP", date: DAY, returnDate: "2027-07-04" }, "BACK", today)).toBe("2027-07-04");
    const friday = defaultTimetableDate({ kind: "RECURRING", date: null, returnDate: null }, "OUT", "2026-12-07")!;
    const sunday = defaultTimetableDate({ kind: "RECURRING", date: null, returnDate: null }, "BACK", "2026-12-07")!;
    expect([friday, dayOfWeek(friday)]).toEqual(["2026-12-11", 5]);
    expect([sunday, dayOfWeek(sunday)]).toEqual(["2026-12-13", 0]);
    expect(hasReturn({ kind: "RECURRING", returnDate: null })).toBe(true);
    expect(hasReturn({ kind: "OUTBOUND", returnDate: null })).toBe(false);
    // Checking whether a far day is just not published yet: a close day of the same weekday.
    expect(probeDate("2026-12-20", "2026-12-07")).toBeNull();
    const probe = probeDate("2027-07-04", "2026-12-07")!;
    expect(dayOfWeek(probe)).toBe(dayOfWeek("2027-07-04"));
    expect(probe >= "2026-12-21" && probe <= "2026-12-27").toBe(true);
  });

  it("reads a real day of timetables: local times, train names, each departure once, no night in a station", () => {
    const { departures, quickest } = parseTimetable(fixture.dayViaLuxembourg, DAY, "Europe/Paris");
    // 4 departures that day: the repeated one, the one of the next day and the one waiting all night at Liège are left out.
    expect(departures.map((d) => `${d.departure.slice(11)}-${d.arrival.slice(11)}`)).toEqual(["06:51-12:28", "07:50-13:28", "08:50-14:28", "09:50-15:28"]);
    expect(departures[0]).toMatchObject({ departure: "2027-01-02T06:51", durationMin: 337, changes: 1 });
    expect(departures[0].legs).toEqual([
      { mode: "TRAIN", name: "TER 88503", operator: "SNCF Voyageurs", from: "Nancy", to: "Luxembourg", departure: "2027-01-02T06:51", arrival: "2027-01-02T08:24" },
      { mode: "TRAIN", name: "IC 2132", operator: "NMBS/SNCB", from: "Luxembourg (LU)", to: "Bruxelles-Midi", departure: "2027-01-02T09:11", arrival: "2027-01-02T12:28" },
    ]);
    expect(departures[3].changes).toBe(2);
    expect(quickest?.startTime).toBe("2027-01-02T05:51:00Z");
    expect(departureLine(departures[0])).toBe("06:51 → 12:28 (337 min, 1 change(s)) TER 88503 Nancy→Luxembourg + IC 2132 Luxembourg (LU)→Bruxelles-Midi");
    // Eurostar publishes station codes as its line: its name and the train number read better.
    const direct = parseTimetable(fixture.dayDirect, DAY, "Europe/Paris").departures[0];
    expect(direct.legs.map((l) => l.name)).toEqual(["TGV INOUI 2574", "Eurostar 9317"]);
    expect(parseTimetable({ itineraries: [] }, DAY, "Europe/Paris")).toEqual({ departures: [], quickest: null, otherLines: false });
    expect(parseTimetable(null, DAY, "Europe/Paris").departures).toEqual([]);
  });

  it("keeps the option's own trains when it names them, and no night on the road much longer than the day's quickest", () => {
    const D = "2027-01-17";
    const ride = (name: string, start: string, end: string, mode = "HIGHSPEED_RAIL", agency = "SNCF VOYAGEURS") => ({
      mode,
      displayName: name,
      agencyName: agency,
      tripId: `${name}@${start}`,
      startTime: start,
      endTime: end,
      from: { name: "Lyon", tz: "Europe/Paris" },
      to: { name: "Paris", tz: "Europe/Paris" },
    });
    const day = (...rides: ReturnType<typeof ride>[]) => ({ itineraries: rides.map((r) => ({ startTime: r.startTime, endTime: r.endTime, legs: [r] })) });
    const names = (lines?: string[], body = trains) => parseTimetable(body, D, "Europe/Paris", lines).departures.map((d) => d.legs[0].name);
    // Same tracks, three companies (as on Lyon → Paris).
    const trains = day(
      ride("TGV INOUI 6692", "2027-01-17T06:34:00Z", "2027-01-17T08:30:00Z"),
      ride("FR 9246", "2027-01-17T07:16:00Z", "2027-01-17T09:13:00Z", "HIGHSPEED_RAIL", "Trenitalia"),
      ride("OUIGO 7802", "2027-01-17T08:38:00Z", "2027-01-17T10:34:00Z"),
    );
    expect(names()).toEqual(["TGV INOUI 6692", "FR 9246", "OUIGO 7802"]);
    expect(names(["OUIGO"])).toEqual(["OUIGO 7802"]);
    expect(names(["TGV INOUI 6692"])).toEqual(["TGV INOUI 6692"]);
    // A name the timetables don't use: every train on those tracks, and the screen says so.
    expect(names(["Frecciarossa"])).toEqual(["TGV INOUI 6692", "FR 9246", "OUIGO 7802"]);
    expect([undefined, ["OUIGO"], ["Frecciarossa"]].map((lines) => parseTimetable(trains, D, "Europe/Paris", lines).otherLines)).toEqual([false, false, true]);
    expect(readTimetables([{ direction: "OUT", date: D, checkedAt: today, status: "FOUND", departures: parseTimetable(trains, D, "Europe/Paris").departures, otherLines: true }])[0].otherLines).toBe(true);
    expect(vehicleLines(newTripOption({ title: "OUIGO", legs: [{ mode: "TRAIN", from: "Lyon", to: "Paris", line: "OUIGO" }, { mode: "WALK", from: "Paris", to: "Bercy", line: "à pied" }] }, today, "AI"))).toEqual(["OUIGO"]);
    // A coach through Grenoble all night (848 min) against the morning one (425 min): left out.
    const coaches = day(
      ride("FlixBus N729", "2027-01-17T02:25:00Z", "2027-01-17T09:30:00Z", "COACH", "FlixBus-eu"),
      ride("FlixBus N709", "2027-01-17T14:52:00Z", "2027-01-18T05:00:00Z", "COACH", "FlixBus-eu"),
    );
    expect(names([], coaches)).toEqual(["FlixBus N729"]);
  });

  it("keeps the line of the trains, simplified, and the road of a car leg", () => {
    const track = trackFromPlan(fixture.lineViaLuxembourg);
    expect(track).toHaveLength(2);
    const first = decodePolyline(track[0]);
    const last = decodePolyline(track[1]);
    expect(Math.abs(first[0][0] - at.nancy.lat)).toBeLessThan(0.02);
    expect(Math.abs(last[last.length - 1][0] - at.brussels.lat)).toBeLessThan(0.02);
    expect(first.length).toBeLessThanOrEqual(300);
    expect(trackFromPlan({})).toEqual([]);

    const geometry = encodePolyline([
      [48.69, 6.17],
      [49.6, 6.13],
      [50.84, 4.34],
    ]);
    expect(parseOsrmRoad(200, { code: "Ok", routes: [{ duration: 13_320, distance: 318_400, geometry }], waypoints: [{ distance: 12 }, { distance: 30 }] })).toEqual({
      durationMin: 222,
      distanceKm: 318,
      path: geometry,
    });
    expect(parseOsrmRoad(200, { code: "NoRoute" })).toBeNull();
    expect(parseOsrmRoad(200, { code: "Ok", routes: [{ duration: 1, distance: 1, geometry }], waypoints: [{ distance: 5000 }] })).toBeNull();
  });

  it("draws the railway when read, else the road of a car leg, else a curve between the stations", () => {
    // Timetables read: the whole option follows the railway, its legs are not drawn again.
    const railway = mapLines({ track: trackFromPlan(fixture.lineViaLuxembourg), legs: lux.legs });
    expect(railway.map((l) => [l.leg, (l.points?.length ?? 0) > 2])).toEqual([
      [null, true],
      [null, true],
    ]);
    // Not read yet: one curve per placed leg.
    expect(mapLines({ track: [], legs: lux.legs })).toEqual([
      { leg: 0, points: null },
      { leg: 1, points: null },
    ]);
    // A car leg measured on the road follows it; a leg without its stations placed is not drawn; a broken line falls back to the curve.
    const road = encodePolyline([
      [48.69, 6.17],
      [49.6, 6.13],
      [50.84, 4.34],
    ]);
    expect(mapLines({ track: [], legs: [{ ...car.legs[0], path: road }] })).toEqual([{ leg: 0, points: decodePolyline(road) }]);
    expect(mapLines({ track: [], legs: [{ ...car.legs[0], fromLat: null }] })).toEqual([]);
    expect(mapLines({ track: ["broken!"], legs: [{ ...car.legs[0], path: "broken!" }] })).toEqual([{ leg: 0, points: null }]);
  });

  it("reads stored timetables defensively and forgets them when the route changes", () => {
    const stored = readTimetables([
      { direction: "OUT", date: DAY, checkedAt: "2026-12-07", status: "FOUND", departures: parseTimetable(fixture.dayViaLuxembourg, DAY, "Europe/Paris").departures },
      { direction: "OUT", date: "2027-01-03", checkedAt: "2026-12-07", status: "NONE", departures: [] },
      { direction: "BACK", date: "2027-07-04", checkedAt: "2026-12-07", status: "NOT_PUBLISHED", departures: [{ departure: "bad" }] },
      { direction: "SIDEWAYS", date: DAY, checkedAt: "2026-12-07" },
      "nope",
    ]);
    expect(stored.map((t) => [t.direction, t.status, t.departures.length])).toEqual([
      ["OUT", "FOUND", 4],
      ["BACK", "NOT_PUBLISHED", 0],
    ]);
    expect(timetableSummary(stored[0])).toEqual({ count: 4, first: "06:51", last: "09:50", quickestMin: 337 });

    const [read] = normalizeOptions([{ ...lux, timetables: stored, track: ["_p~iF~ps|U_ulLnnqC"], legs: lux.legs.map((l) => ({ ...l, path: "bad path!", road: { durationMin: 5 } })) }]);
    expect(read.timetables).toHaveLength(2);
    expect(read.track).toEqual(["_p~iF~ps|U_ulLnnqC"]);
    expect(read.legs[0]).toMatchObject({ path: null, road: null });
    expect(optionLines([read])[0]).toMatch(/timetable 2027-01-02: 4 departure\(s\) 06:51–09:50, quickest 337 min/);
    // Notes don't change the route; other stations do.
    expect(patchTripOption(read, { notes: "Prendre le premier" }).timetables).toHaveLength(2);
    const moved = patchTripOption(read, { legs: [{ mode: "TRAIN", from: "Nancy", to: "Metz" }, { mode: "TRAIN", from: "Metz", to: "Bruxelles-Midi" }] });
    expect(moved.timetables).toEqual([]);
    expect(moved.track).toEqual([]);
  });
});

describe("timetables (service)", () => {
  let moveId = "";
  let tripId = "";
  const calls: { url: string; headers: Record<string, string> }[] = [];
  let down = false;
  let empty: (date: string) => boolean = () => false;

  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  /** The fixture moved to the day asked (its times are on 2 January 2027). */
  const onDay = (body: unknown, day: string) => JSON.parse(JSON.stringify(body).replaceAll(DAY, day)) as unknown;
  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])) });
    if (down) return answer({}, 503);
    const u = new URL(url);
    if (u.pathname === "/api/v1/reverse-geocode") {
      const [lat] = u.searchParams.get("place")!.split(",").map(Number);
      if (Math.abs(lat - at.luxembourg.lat) < 0.01)
        return answer([
          { type: "STOP", id: "lu-tram", name: "Luxembourg, Gare Centrale (Tram)", lat: 49.5999, lon: 6.1334, modes: ["TRAM"], importance: 0.000001 },
          { type: "STOP", id: "be-sncb_8200100", name: "Luxembourg (LU)", lat: 49.6, lon: 6.1333, modes: ["REGIONAL_RAIL"], importance: 0.000003 },
        ]);
      return answer([{ type: "STOP", id: "fr-paris-est", name: "Paris Est", lat: 48.8767, lon: 2.3584, modes: ["HIGHSPEED_RAIL"], importance: 0.00002 }]);
    }
    if (u.pathname === "/api/v6/plan") {
      const day = u.searchParams.get("time")!.slice(0, 10);
      if (empty(day)) return answer({ itineraries: [] });
      const via = u.searchParams.get("via") ?? "";
      if (u.searchParams.get("detailedLegs") === "true") return answer(onDay(via.includes("sncb") ? fixture.lineViaLuxembourg : fixture.dayDirect, day));
      return answer(onDay(via.includes("sncb") ? fixture.dayViaLuxembourg : fixture.dayDirect, day));
    }
    if (u.pathname.startsWith("/routed-car/")) {
      return answer({ code: "Ok", routes: [{ duration: 13_320, distance: 318_400, geometry: encodePolyline([[48.69, 6.17], [49.6, 6.13], [50.84, 4.34]]) }], waypoints: [{ distance: 10 }, { distance: 20 }] });
    }
    return answer({}, 404);
  }) as typeof fetch;

  beforeAll(async () => {
    useTempStorage();
    await createTestDb();
    const move = await createMove({ title: "Stage à Bruxelles", city: "Bruxelles", country: "Belgique" }, USER);
    moveId = move.id;
    const r = await upsertTrip(moveId, { title: "Aller", kind: "OUTBOUND", origin: "Nancy", destination: "Bruxelles", ...trip, date: DAY, options: options() }, USER);
    tripId = r.trip.id;
  });

  beforeEach(() => {
    calls.length = 0;
    down = false;
    empty = () => false;
    __setRoutingForTesting({ fetch: fakeFetch, osrmUrl: "https://osrm.test", transitUrl: "https://transit.test" });
  });

  afterAll(() => __setRoutingForTesting());

  it("does nothing when routing is off", async () => {
    __setRoutingForTesting();
    const r = await readTripTimetables(tripId, {}, USER);
    expect(r).toMatchObject({ enabled: false, results: [] });
    expect(calls).toEqual([]);
  });

  it("reads the day's departures through each option's stations, the line of the trains and the road, one request at a time", async () => {
    const r = await readTripTimetables(tripId, {}, USER);
    expect(r).toMatchObject({ enabled: true, direction: "OUT", date: DAY, stopped: null });
    expect(r.results.map((x) => [x.title, x.kind, x.outcome, x.departures])).toEqual([
      ["Via Luxembourg (TER + IC)", "TIMETABLE", "FOUND", 4],
      ["Via Paris (TGV + Eurostar)", "TIMETABLE", "FOUND", 1],
      ["Voiture", "ROAD", "FOUND", 0],
    ]);
    const plans = calls.filter((c) => c.url.includes("/api/v6/plan")).map((c) => new URL(c.url).searchParams);
    // Through the station served by trains (not the tram stop), trains only, the whole day.
    expect(plans[0].get("via")).toBe("be-sncb_8200100");
    expect(plans[0].get("transitModes")).toBe("RAIL");
    expect(plans[0].get("time")).toBe("2027-01-02T02:00:00Z");
    expect(plans[0].get("fromPlace")).toBe("48.689800,6.174300");
    expect(plans.find((p) => p.get("via") === "fr-paris-est")).toBeTruthy();
    for (const c of calls) {
      expect(c.headers["user-agent"]).toMatch(/^CareerOS\/\S+ \(\+https:\/\/get-career-os\.vercel\.app/);
      // Coordinates and stop ids only: no name of a place or of the trip leaves the computer.
      expect(c.url).not.toMatch(/Nancy|Bruxelles|Aller|Voiture/);
    }

    const saved = await getTrip(tripId);
    const lux = saved.options.find((o) => o.title.startsWith("Via Luxembourg"))!;
    expect(lux.timetables).toHaveLength(1);
    expect(lux.timetables[0]).toMatchObject({ direction: "OUT", date: DAY, status: "FOUND", checkedAt: today });
    expect(lux.timetables[0].departures[0].legs[0].name).toBe("TER 88503");
    expect(lux.track).toHaveLength(2);
    // The user's figures are untouched.
    expect(lux.legs[0]).toMatchObject({ priceMin: 25, operator: "SNCF (TER Grand Est)" });
    const car = saved.options.find((o) => o.title === "Voiture")!;
    expect(car.legs[0].road).toEqual({ durationMin: 222, distanceKm: 318, checkedAt: today });
    expect(car.legs[0].path).toBeTruthy();
    expect(saved.options.find((o) => o.title === "Avion")!.timetables).toEqual([]);
  });

  it("tells a day not published yet from a route the timetables don't know", async () => {
    const far = addDays(today, 200);
    empty = (day) => day === far;
    const lux = (await getTrip(tripId)).options[0];
    const r = await readTripTimetables(tripId, { optionId: lux.id, date: far }, USER);
    expect(r.results).toMatchObject([{ optionId: lux.id, outcome: "NOT_PUBLISHED", date: far, departures: 0 }]);
    const saved = (await getTrip(tripId)).options[0];
    expect(saved.timetables[0]).toMatchObject({ date: far, status: "NOT_PUBLISHED", departures: [] });
    // The line read before stays on the map.
    expect(saved.track).toHaveLength(2);

    // Asked again within minutes: answered from memory, no new request.
    calls.length = 0;
    await readTripTimetables(tripId, { optionId: lux.id, date: far }, USER);
    expect(calls).toEqual([]);

    __setRoutingForTesting({ fetch: fakeFetch, osrmUrl: "https://osrm.test", transitUrl: "https://transit.test" });
    empty = () => true;
    const none = await readTripTimetables(tripId, { optionId: lux.id, date: far }, USER);
    expect(none.results[0].outcome).toBe("NONE");
  });

  it("reads the way back, and asks for a day when the trip has none", async () => {
    const lux = (await getTrip(tripId)).options[0];
    await readTripTimetables(tripId, { optionId: lux.id, direction: "BACK", date: DAY }, USER);
    const plan = new URL(calls.find((c) => c.url.includes("/api/v6/plan"))!.url).searchParams;
    expect(plan.get("fromPlace")).toBe("50.835700,4.336300");
    const saved = (await getTrip(tripId)).options[0];
    expect(saved.timetables.map((t) => t.direction).sort()).toEqual(["BACK", "OUT"]);

    const undated = await upsertTrip(moveId, { title: "Week-ends", kind: "OTHER", origin: "Bruxelles", destination: "Nancy", ...trip, options: [options()[0]] }, USER);
    calls.length = 0;
    const r = await readTripTimetables(undated.trip.id, {}, USER);
    expect(r.results).toMatchObject([{ outcome: "NO_DATE" }]);
    expect(calls).toEqual([]);
  });

  it("stops cleanly when the service is down, and leaves it alone for a while", async () => {
    down = true;
    const before = await getTrip(tripId);
    const r = await readTripTimetables(tripId, {}, USER);
    expect(r.stopped).toBe("unavailable");
    expect((await getTrip(tripId)).options).toEqual(before.options);
    calls.length = 0;
    down = false;
    const again = await readTripTimetables(tripId, { optionId: before.options[0].id }, USER);
    expect(again.stopped).toBe("unavailable");
    expect(calls.filter((c) => c.url.includes("transit.test"))).toEqual([]);
  });

  it("is a tool of the assistant, and runs after « Chercher les options »", async () => {
    const list = (await handleMcpPayload({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })) as { result: { tools: { name: string; description: string }[] } };
    expect(list.result.tools.find((t) => t.name === "trip_timetable")?.description).toMatch(/published timetables/);
    const res = (await handleMcpPayload({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "trip_timetable", arguments: { tripId, date: DAY } } })) as {
      result: { content: { text: string }[]; isError?: boolean };
    };
    expect(res.result.isError).toBeFalsy();
    const body = JSON.parse(res.result.content[0].text) as { results: { title: string; departures: string[]; road: string[] }[]; url: string };
    expect(body.results[0].departures[0]).toMatch(/^06:51 → 12:28 .*TER 88503/);
    expect(body.results.find((x) => x.title === "Voiture")?.road[0]).toMatch(/222 min, 318 km/);
    expect(body.url).toMatch(/tab=travel&trip=/);

    const research: TripResearch = { options: [], cards: [], caveats: [] };
    const found = await researchTrip(tripId, USER, { agent: (async () => ({ data: research })) as never });
    expect(found.timetables).toBe(2);
  });
});
