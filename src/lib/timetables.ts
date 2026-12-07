/**
 * Real timetables and real routes of the trips (« Trajets »): which trains or buses run on the day of the trip, at what
 * time, with which connection, read from the published timetables of the operators (through Transitous), and the line
 * they follow on the map (the railway, the road). An option found on the web says « via Luxembourg, about 5 h »; its
 * timetable says « TER 88503 Nancy 06:51 → Luxembourg 08:24, IC 2132 Luxembourg 09:11 → Bruxelles-Midi 12:28 ».
 *
 * Pure and client-safe: what is stored on an option (`timetables`, `track`) and on a road leg (`path`, `road`), the
 * reading of the services' answers, and the choices the service makes before asking (which options have a timetable,
 * through which stations, on which day). The calls are in src/server/services/timetables.ts. Tested in
 * tests/timetables.test.ts.
 */
import { z } from "zod";
import { addDays, dayOfWeek, diffDays, instantToZonedParts, isISODate } from "./dates";
import { decodePolyline, encodePolyline, simplifyTo, type LatLngTuple } from "./polyline";
import type { TripKind, TripLeg, TripMode, TripOption } from "./trips";

export type TimetableDirection = "OUT" | "BACK";
export const TIMETABLE_DIRECTIONS = ["OUT", "BACK"] as const;

/** FOUND = departures listed; NONE = nothing found that day; NOT_PUBLISHED = the route runs, but the day is beyond the published timetables. */
export type TimetableStatus = "FOUND" | "NONE" | "NOT_PUBLISHED";
const STATUSES: TimetableStatus[] = ["FOUND", "NONE", "NOT_PUBLISHED"];

/** Most departures kept for a day, and points kept per line on the map. */
export const MAX_DEPARTURES = 20;
const MAX_TRACK_PARTS = 8;
const MAX_TRACK_POINTS = 300;
/** Stations through which an option is asked (Transitous takes two). */
export const MAX_HUBS = 2;
/** Longest wait between two vehicles of a departure that is still a connection. */
const MAX_WAIT_MIN = 180;
/** Two ends of legs closer than this are the same place to change (a station and the next one by metro or on foot). */
const SAME_PLACE_KM = 6;

/** One vehicle of a departure: « TER 88503 », SNCF, Nancy 06:51 → Luxembourg 08:24 (local times, YYYY-MM-DDTHH:mm). */
export interface TimetableLeg {
  mode: TripMode;
  name: string | null;
  operator: string | null;
  from: string;
  to: string;
  departure: string;
  arrival: string;
}

export interface TripDeparture {
  /** Local date and time (YYYY-MM-DDTHH:mm) at the first station and the last one. */
  departure: string;
  arrival: string;
  durationMin: number;
  changes: number;
  legs: TimetableLeg[];
}

export interface OptionTimetable {
  direction: TimetableDirection;
  date: string;
  /** Day the timetables were read. */
  checkedAt: string;
  status: TimetableStatus;
  departures: TripDeparture[];
  /** The option names its lines (« OUIGO Train Classique ») but none of that day's departures runs them: these are the other trains on its tracks. */
  otherLines: boolean;
}

/** A road leg (car, carpool) measured on the road: time and distance, and the day. */
export interface LegRoad {
  durationMin: number;
  distanceKm: number;
  checkedAt: string;
}

// ---------------------------------------------------------------------------
// Reading what is stored
// ---------------------------------------------------------------------------

const MODES: TripMode[] = ["TRAIN", "BUS", "CAR", "CARPOOL", "PLANE", "FERRY", "LOCAL", "WALK", "OTHER"];
const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const whole = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? Math.round(v) : null);
const localTime = (v: unknown) => (typeof v === "string" && LOCAL_TIME.test(v) && isISODate(v.slice(0, 10)) ? v : null);
const POLYLINE = /^[\x3f-\x7e]{2,20000}$/;

function readTimetableLeg(raw: unknown): TimetableLeg | null {
  if (!raw || typeof raw !== "object") return null;
  const l = raw as Record<string, unknown>;
  const from = str(l.from, 120);
  const to = str(l.to, 120);
  const departure = localTime(l.departure);
  const arrival = localTime(l.arrival);
  if (!from || !to || !departure || !arrival) return null;
  return { mode: MODES.includes(l.mode as TripMode) ? (l.mode as TripMode) : "OTHER", name: str(l.name, 60), operator: str(l.operator, 80), from, to, departure, arrival };
}

function readDeparture(raw: unknown): TripDeparture | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  const departure = localTime(d.departure);
  const arrival = localTime(d.arrival);
  const durationMin = whole(d.durationMin, 0, 10_000);
  const legs = (Array.isArray(d.legs) ? d.legs : []).map(readTimetableLeg).filter((l): l is TimetableLeg => !!l).slice(0, 8);
  if (!departure || !arrival || durationMin === null || !legs.length) return null;
  return { departure, arrival, durationMin, changes: whole(d.changes, 0, 10) ?? Math.max(0, legs.length - 1), legs };
}

/** The timetables of an option as stored (one per direction at most), read defensively. */
export function readTimetables(raw: unknown): OptionTimetable[] {
  const out: OptionTimetable[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    if (!item || typeof item !== "object") continue;
    const t = item as Record<string, unknown>;
    const direction = t.direction === "BACK" ? "BACK" : t.direction === "OUT" ? "OUT" : null;
    if (!direction || out.some((x) => x.direction === direction)) continue;
    if (typeof t.date !== "string" || !isISODate(t.date) || typeof t.checkedAt !== "string" || !isISODate(t.checkedAt)) continue;
    const departures = (Array.isArray(t.departures) ? t.departures : []).map(readDeparture).filter((d): d is TripDeparture => !!d).slice(0, MAX_DEPARTURES);
    const status = STATUSES.includes(t.status as TimetableStatus) ? (t.status as TimetableStatus) : departures.length ? "FOUND" : "NONE";
    out.push({ direction, date: t.date, checkedAt: t.checkedAt, status: departures.length ? "FOUND" : status === "FOUND" ? "NONE" : status, departures, otherLines: departures.length > 0 && t.otherLines === true });
  }
  return out;
}

/** The real line of an option on the map (encoded polylines, 5 decimals), as stored. */
export function readTrack(raw: unknown): string[] {
  return (Array.isArray(raw) ? raw : []).filter((p): p is string => typeof p === "string" && POLYLINE.test(p)).slice(0, MAX_TRACK_PARTS);
}

export function readPath(raw: unknown): string | null {
  return typeof raw === "string" && POLYLINE.test(raw) ? raw : null;
}

export function readRoad(raw: unknown): LegRoad | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const durationMin = whole(r.durationMin, 0, 10_000);
  const distanceKm = whole(r.distanceKm, 0, 50_000);
  if (durationMin === null || distanceKm === null || typeof r.checkedAt !== "string" || !isISODate(r.checkedAt)) return null;
  return { durationMin, distanceKm, checkedAt: r.checkedAt };
}

/** The legs as a route (modes and ends): when they change, the timetables and the line read for the old ones go. */
export function legsSignature(legs: Pick<TripLeg, "mode" | "from" | "to">[]): string {
  return legs.map((l) => `${l.mode}:${l.from.trim().toLowerCase()}>${l.to.trim().toLowerCase()}`).join("|");
}

// ---------------------------------------------------------------------------
// What to ask
// ---------------------------------------------------------------------------

/** Kinds of vehicle of the timetables, for each kind of leg (LOCAL = metro, tram or city bus between two stations). */
const TIMETABLE_MODES: Partial<Record<TripMode, string[]>> = {
  TRAIN: ["RAIL"],
  BUS: ["BUS", "COACH"],
  LOCAL: ["TRAM", "SUBWAY", "METRO", "BUS", "SUBURBAN", "FERRY", "FUNICULAR"],
  FERRY: ["FERRY"],
};
/** The kinds of vehicle a station can list, for a kind asked (« RAIL » covers every train). */
const RAIL_FAMILY = ["RAIL", "HIGHSPEED_RAIL", "LONG_DISTANCE", "NIGHT_RAIL", "REGIONAL_FAST_RAIL", "REGIONAL_RAIL", "SUBURBAN"];
const expand = (modes: string[]) => [...new Set(modes.flatMap((m) => (m === "RAIL" ? RAIL_FAMILY : [m])))];

/**
 * Kinds of vehicle to ask the timetables for an option, or null when it has none: every leg is public transport
 * (train, bus, metro, ferry; walking between two stations allowed). Car, carpool and plane legs are not in them.
 */
export function timetableModes(option: Pick<TripOption, "legs">): string[] | null {
  const vehicles = option.legs.filter((l) => l.mode !== "WALK");
  if (!vehicles.length) return null;
  const out = new Set<string>();
  for (const l of vehicles) {
    const modes = TIMETABLE_MODES[l.mode];
    if (!modes) return null;
    for (const m of modes) out.add(m);
  }
  return [...out];
}

export const hasTimetable = (option: Pick<TripOption, "legs">) => timetableModes(option) !== null;

/** Legs measured on the road (car, carpool) that are placed on the map. */
export function roadLegs(option: Pick<TripOption, "legs">): TripLeg[] {
  return option.legs.filter((l) => (l.mode === "CAR" || l.mode === "CARPOOL") && l.fromLat !== null && l.fromLng !== null && l.toLat !== null && l.toLng !== null);
}

export interface LatLng {
  lat: number;
  lng: number;
}

const km = (a: LatLng, b: LatLng) => {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h));
};

const point = (lat: number | null, lng: number | null): LatLng | null => (lat !== null && lng !== null ? { lat, lng } : null);

/** Legs in the order travelled (the return of a round trip goes the other way). */
function travelled(legs: TripLeg[], direction: TimetableDirection): TripLeg[] {
  if (direction === "OUT") return legs;
  return [...legs].reverse().map((l) => ({ ...l, from: l.to, to: l.from, fromLat: l.toLat, fromLng: l.toLng, toLat: l.fromLat, toLng: l.fromLng }));
}

/** Where the timetables are asked from and to: the first station and the last one of the option, else the trip's ends. */
export function timetableEnds(
  option: Pick<TripOption, "legs">,
  trip: { originLat: number | null; originLng: number | null; destinationLat: number | null; destinationLng: number | null },
  direction: TimetableDirection,
): { from: LatLng; to: LatLng } | null {
  const legs = travelled(option.legs, direction);
  const first = legs[0];
  const last = legs[legs.length - 1];
  const tripFrom = direction === "OUT" ? point(trip.originLat, trip.originLng) : point(trip.destinationLat, trip.destinationLng);
  const tripTo = direction === "OUT" ? point(trip.destinationLat, trip.destinationLng) : point(trip.originLat, trip.originLng);
  const from = (first && point(first.fromLat, first.fromLng)) ?? tripFrom;
  const to = (last && point(last.toLat, last.toLng)) ?? tripTo;
  return from && to ? { from, to } : null;
}

export interface TimetableHub extends LatLng {
  name: string;
  /** Kinds of vehicle that arrive or leave there in this option (to pick the right station among the stops nearby). */
  modes: string[];
}

/**
 * The stations an option goes through (where it changes vehicle), in order, at most two: a change by metro or on
 * foot between two stations of the same city counts once (the station where the first train arrives). With more, the
 * ones that take the trip furthest from the straight line are kept (they are what makes this option different).
 */
export function timetableHubs(option: Pick<TripOption, "legs">, ends: { from: LatLng; to: LatLng }, direction: TimetableDirection): TimetableHub[] {
  const legs = travelled(option.legs, direction);
  const hubs: TimetableHub[] = [];
  for (let i = 0; i < legs.length - 1; i++) {
    const at = point(legs[i].toLat, legs[i].toLng);
    if (!at) continue;
    const modes = expand([...(TIMETABLE_MODES[legs[i].mode] ?? []), ...(TIMETABLE_MODES[legs[i + 1].mode] ?? [])]);
    if (km(at, ends.from) < SAME_PLACE_KM || km(at, ends.to) < SAME_PLACE_KM) continue;
    const previous = hubs[hubs.length - 1];
    if (previous && km(previous, at) < SAME_PLACE_KM) {
      previous.modes = [...new Set([...previous.modes, ...modes])];
      continue;
    }
    hubs.push({ ...at, name: legs[i].to, modes });
  }
  if (hubs.length <= MAX_HUBS) return hubs;
  const direct = km(ends.from, ends.to);
  const detour = (h: LatLng) => km(ends.from, h) + km(h, ends.to) - direct;
  const kept = new Set([...hubs].sort((a, b) => detour(b) - detour(a)).slice(0, MAX_HUBS));
  return hubs.filter((h) => kept.has(h));
}

/** A stop of the timetables near a station (the answer of a reverse geocoding). */
export interface StopMatch {
  id: string;
  name: string;
  lat: number;
  lng: number;
  modes: string[];
  importance: number;
}

/** The answer of Transitous' reverse geocoding → stops (only those with an id and coordinates). */
export function parseStops(body: unknown): StopMatch[] {
  return (Array.isArray(body) ? body : [])
    .filter((m): m is Record<string, unknown> => !!m && typeof m === "object")
    .filter((m) => (m.type === undefined || m.type === "STOP") && typeof m.id === "string" && typeof m.lat === "number" && typeof m.lon === "number")
    .map((m) => ({
      id: m.id as string,
      name: typeof m.name === "string" ? m.name : "",
      lat: m.lat as number,
      lng: m.lon as number,
      modes: Array.isArray(m.modes) ? m.modes.filter((x): x is string => typeof x === "string") : [],
      importance: typeof m.importance === "number" ? m.importance : 0,
    }));
}

/**
 * The stops to ask through for a station, best first: those served by the vehicles of the option (a tram stop in
 * front of the station is not the station), the busiest first, within 2 km. At most `max`.
 */
export function pickStops(matches: StopMatch[], hub: TimetableHub, max = 2): string[] {
  return matches
    .filter((m) => km(m, hub) <= 2 && (!hub.modes.length || m.modes.some((x) => hub.modes.includes(x))))
    .sort((a, b) => b.importance - a.importance || km(a, hub) - km(b, hub))
    .slice(0, max)
    .map((m) => m.id);
}

/**
 * The day of a trip, from about 3 a.m. local time to midnight: the start instant (UTC, the offset guessed from the
 * longitude, corrected afterwards with the real time zone of each station) and the length in seconds.
 */
export function dayWindow(date: string, lng: number): { time: string; searchWindow: number } {
  const [y, m, d] = date.split("-").map(Number);
  const offsetHours = Math.round((lng + 7.5) / 15);
  const start = new Date(Date.UTC(y, m - 1, d, 3 - offsetHours, 0, 0));
  return { time: start.toISOString().replace(/\.\d{3}Z$/, "Z"), searchWindow: 21 * 3600 };
}

/**
 * A day when the timetables are surely published (two to three weeks ahead, the same day of the week), to tell « the
 * route runs, the day asked is just too far ahead » from « nothing found »; null when the day asked is that close.
 */
export function probeDate(date: string, today: string): string | null {
  if (diffDays(date, today) <= 21) return null;
  const base = addDays(today, 14);
  return addDays(base, (dayOfWeek(date) - dayOfWeek(base) + 7) % 7);
}

/** The day shown by default: the trip's own day (or its return), else for a trip that repeats the next Friday (out) or Sunday (back). */
export function defaultTimetableDate(trip: { kind: TripKind; date: string | null; returnDate: string | null }, direction: TimetableDirection, today: string): string | null {
  if (direction === "BACK") {
    if (trip.returnDate) return trip.returnDate;
    if (trip.kind !== "RECURRING") return null;
    return addDays(today, ((0 - dayOfWeek(today) + 7) % 7) || 7);
  }
  if (trip.date) return trip.date;
  if (trip.kind !== "RECURRING") return null;
  return addDays(today, ((5 - dayOfWeek(today) + 7) % 7) || 7);
}

/** Whether a trip has a way back to show (round trips and trips that repeat). */
export const hasReturn = (trip: { kind: TripKind; returnDate: string | null }) => trip.kind === "ROUND_TRIP" || trip.kind === "RECURRING" || (trip.kind === "OTHER" && !!trip.returnDate);

// ---------------------------------------------------------------------------
// Reading the answers
// ---------------------------------------------------------------------------

/** Kinds of vehicle of the timetables → kinds of leg of the app. */
function tripModeOf(mode: string): TripMode | null {
  if (RAIL_FAMILY.includes(mode)) return "TRAIN";
  if (mode === "BUS" || mode === "COACH") return "BUS";
  if (mode === "FERRY") return "FERRY";
  if (mode === "AIRPLANE") return "PLANE";
  if (["TRAM", "SUBWAY", "METRO", "FUNICULAR", "AERIAL_LIFT", "AREAL_LIFT", "CABLE_CAR", "TRANSIT", "OTHER"].includes(mode)) return "LOCAL";
  return null;
}

interface MotisPlace {
  name?: string;
  tz?: string;
}
interface MotisLeg {
  mode?: string;
  from?: MotisPlace;
  to?: MotisPlace;
  startTime?: string;
  endTime?: string;
  displayName?: string;
  routeShortName?: string;
  tripShortName?: string;
  agencyName?: string;
  tripId?: string;
  cancelled?: boolean;
  legGeometry?: { points?: string; precision?: number };
}
interface MotisItinerary {
  startTime?: string;
  endTime?: string;
  duration?: number;
  transfers?: number;
  legs?: MotisLeg[];
}

/** « 2027-01-02T05:51:00Z » in the time zone of the station → « 2027-01-02T06:51 ». */
function local(iso: string | undefined, tz: string | undefined, fallbackTz: string): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  let parts: { date: string; time: string };
  try {
    parts = instantToZonedParts(at, tz || fallbackTz);
  } catch {
    parts = instantToZonedParts(at, fallbackTz);
  }
  return `${parts.date}T${parts.time}`;
}

/** The name people know a train or bus by: « TER 88503 », « IC 2132 », « Eurostar 9317 », else the line. */
function vehicleName(l: MotisLeg): string | null {
  const display = l.displayName?.trim() || null;
  const short = l.routeShortName?.trim() || null;
  const number = l.tripShortName?.trim() || null;
  const agency = l.agencyName?.trim() || null;
  // Some operators publish station codes as the line (« FRPNO -> BEBMI »): the company and the train number read better.
  const coded = (s: string | null) => !!s && /^[A-Z]{3,6}\s*->\s*[A-Z]{3,6}$/.test(s);
  if (display && !coded(display) && !/^(EST|ES)\s+\d+$/.test(display)) return display.slice(0, 60);
  if (agency && number) return `${agency} ${number}`.slice(0, 60);
  if (short && !coded(short)) return short.slice(0, 60);
  return display?.slice(0, 60) ?? number;
}

function operatorName(name: string | undefined): string | null {
  const s = name?.trim();
  if (!s) return null;
  // « SNCF VOYAGEURS » → « SNCF Voyageurs »; names already mixed-case stay.
  return (s === s.toUpperCase() && s.length > 4 ? s.replace(/\b([A-Z])([A-Z]{4,})\b/g, (_, a: string, b: string) => a + b.toLowerCase()) : s).slice(0, 80);
}

/** Lowercase words without accents, numbers left out: « TGV INOUI 6692 » → tgv, inoui. */
function words(s: string, keepNumbers = false): string[] {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w && (keepNumbers || !/^\d+$/.test(w)));
}

/** The lines named on an option's legs (« TGV INOUI », « OUIGO », « TER »…), to tell its trains from others on the same tracks. */
export function vehicleLines(option: Pick<TripOption, "legs">): string[] {
  return option.legs.filter((l) => l.mode !== "WALK" && l.line?.trim()).map((l) => l.line!.trim());
}

/** Whether a departure runs the option's lines: each line named on the option is the name of one of its vehicles. */
function runsLines(d: TripDeparture, lines: string[]): boolean {
  const names = d.legs.map((l) => ` ${words(l.name ?? "", true).join(" ")} `);
  return lines.every((line) => {
    const w = words(line);
    return !w.length || names.some((n) => n.includes(` ${w.join(" ")} `));
  });
}

export interface ParsedTimetable {
  departures: TripDeparture[];
  /** The quickest departure (its first instant and its vehicles), to ask its line on the map. */
  quickest: { startTime: string; tripIds: string[] } | null;
  /** Lines were named but none of the departures runs them: the departures are the other trains on those tracks. */
  otherLines: boolean;
}

/**
 * Transitous' answer for a day → the departures of that day (local date at the first station), each once (same
 * trains = same departure), cancelled ones, those with a wait of hours between two vehicles, those taking more than
 * twice the quickest and the nights on the road much longer than the quickest left out, by time, at most
 * MAX_DEPARTURES. With `lines` (the option's « TGV INOUI », « OUIGO »…), only the departures running them, when the
 * timetables know them by that name (else every departure on those tracks).
 */
export function parseTimetable(body: unknown, date: string, fallbackTz: string, lines: string[] = []): ParsedTimetable {
  const b = (body ?? {}) as { itineraries?: MotisItinerary[] };
  type Candidate = { departure: TripDeparture; startTime: string; tripIds: string[] };
  const candidates: Candidate[] = [];
  const seen = new Set<string>();
  for (const it of b.itineraries ?? []) {
    const vehicles = (it.legs ?? []).filter((l) => l.mode && l.mode !== "WALK" && tripModeOf(l.mode));
    if (!vehicles.length || vehicles.some((l) => l.cancelled)) continue;
    const legs: TimetableLeg[] = [];
    for (const l of vehicles) {
      const departure = local(l.startTime, l.from?.tz, fallbackTz);
      const arrival = local(l.endTime, l.to?.tz, fallbackTz);
      if (!departure || !arrival) break;
      legs.push({
        mode: tripModeOf(l.mode!)!,
        name: vehicleName(l),
        operator: operatorName(l.agencyName),
        from: (l.from?.name ?? "").trim().slice(0, 120) || "?",
        to: (l.to?.name ?? "").trim().slice(0, 120) || "?",
        departure,
        arrival,
      });
    }
    if (legs.length !== vehicles.length) continue;
    // A night spent waiting in a station is not a way to travel.
    const waits = vehicles.slice(1).map((l, i) => (new Date(l.startTime!).getTime() - new Date(vehicles[i].endTime!).getTime()) / 60_000);
    if (waits.some((w) => w > MAX_WAIT_MIN)) continue;
    const first = legs[0];
    const last = legs[legs.length - 1];
    if (first.departure.slice(0, 10) !== date) continue;
    const key = vehicles.map((l) => l.tripId ?? `${l.displayName}@${l.startTime}`).join(">");
    if (seen.has(key)) continue;
    seen.add(key);
    const durationMin = Math.max(1, Math.round((new Date(vehicles[vehicles.length - 1].endTime!).getTime() - new Date(vehicles[0].startTime!).getTime()) / 60_000));
    candidates.push({
      departure: { departure: first.departure, arrival: last.arrival, durationMin, changes: legs.length - 1, legs },
      startTime: vehicles[0].startTime!,
      tripIds: vehicles.map((l) => l.tripId ?? ""),
    });
  }
  if (!candidates.length) return { departures: [], quickest: null, otherLines: false };
  const running = lines.length ? candidates.filter((c) => runsLines(c.departure, lines)) : [];
  const pool = running.length ? running : candidates;
  const fastest = Math.min(...pool.map((c) => c.departure.durationMin));
  const overnight = (d: TripDeparture) => d.arrival.slice(0, 10) > d.departure.slice(0, 10);
  const kept = pool.filter((c) => c.departure.durationMin <= fastest * 2 && !(overnight(c.departure) && c.departure.durationMin > fastest * 1.5)).sort((a, b) => a.startTime.localeCompare(b.startTime) || a.departure.durationMin - b.departure.durationMin);
  const shown = kept.slice(0, MAX_DEPARTURES);
  const quickest = shown.reduce((a, c) => (c.departure.durationMin < a.departure.durationMin ? c : a));
  return { departures: shown.map((c) => c.departure), quickest: { startTime: quickest.startTime, tripIds: quickest.tripIds }, otherLines: lines.length > 0 && !running.length };
}

/**
 * The line of a departure on the map, from an answer that has the vehicles' geometry: the itinerary with the same
 * vehicles (else the first), each vehicle's line simplified and stored with 5 decimals.
 */
export function trackFromPlan(body: unknown, tripIds: string[] = []): string[] {
  const b = (body ?? {}) as { itineraries?: MotisItinerary[] };
  const list = b.itineraries ?? [];
  const same = list.find((it) => {
    const ids = (it.legs ?? []).filter((l) => l.mode !== "WALK" && l.tripId).map((l) => l.tripId);
    return tripIds.length > 0 && ids.length === tripIds.length && ids.every((id, i) => id === tripIds[i]);
  });
  const it = same ?? list[0];
  if (!it) return [];
  const out: string[] = [];
  for (const l of it.legs ?? []) {
    if (!l.mode || l.mode === "WALK" || !l.legGeometry?.points) continue;
    const points = decodePolyline(l.legGeometry.points, l.legGeometry.precision ?? 6);
    if (points.length < 2) continue;
    out.push(encodePolyline(simplifyTo(points, MAX_TRACK_POINTS), 5));
  }
  return out.slice(0, MAX_TRACK_PARTS);
}

/** OSRM's answer for a road leg → time, distance and the line (null when there is no road). */
export function parseOsrmRoad(status: number, body: unknown): { durationMin: number; distanceKm: number; path: string } | null {
  const b = (body ?? {}) as { code?: string; routes?: { duration?: number; distance?: number; geometry?: string }[]; waypoints?: { distance?: number }[] };
  if (status >= 400 || b.code !== "Ok") return null;
  const route = b.routes?.[0];
  if (!route || typeof route.duration !== "number" || typeof route.distance !== "number" || typeof route.geometry !== "string") return null;
  // An end snapped kilometres away: that place is not on a road the router knows.
  if ((b.waypoints ?? []).some((w) => typeof w.distance === "number" && w.distance > 2000)) return null;
  const points = decodePolyline(route.geometry, 5);
  if (points.length < 2) return null;
  return { durationMin: Math.max(1, Math.round(route.duration / 60)), distanceKm: Math.round(route.distance / 1000), path: encodePolyline(simplifyTo(points, MAX_TRACK_POINTS), 5) };
}

// ---------------------------------------------------------------------------
// Showing
// ---------------------------------------------------------------------------

export const timetableOf = (option: { timetables: OptionTimetable[] }, direction: TimetableDirection) => option.timetables.find((t) => t.direction === direction) ?? null;

/** « 06:51 » of a local date-time. */
export const clock = (localDateTime: string) => localDateTime.slice(11, 16);

/** Days between the departure and the arrival (an arrival after midnight shows « +1 »). */
export const daysLater = (d: TripDeparture) => diffDays(d.arrival.slice(0, 10), d.departure.slice(0, 10));

/** First and last departure of the day and the quickest one. */
export function timetableSummary(t: OptionTimetable): { count: number; first: string; last: string; quickestMin: number } | null {
  if (!t.departures.length) return null;
  return {
    count: t.departures.length,
    first: clock(t.departures[0].departure),
    last: clock(t.departures[t.departures.length - 1].departure),
    quickestMin: Math.min(...t.departures.map((d) => d.durationMin)),
  };
}

/** One line per departure for the assistant: « 06:51 → 12:28 (5 h 37, 1 change) TER 88503 Nancy→Luxembourg + IC 2132 Luxembourg (LU)→Bruxelles-Midi ». */
export function departureLine(d: TripDeparture): string {
  const later = daysLater(d);
  return `${clock(d.departure)} → ${clock(d.arrival)}${later > 0 ? ` (+${later})` : ""} (${d.durationMin} min, ${d.changes} change(s)) ${d.legs.map((l) => `${l.name ?? l.mode} ${l.from}→${l.to}`).join(" + ")}`;
}

/** A line of the map as points. */
export const trackPoints = (encoded: string): LatLngTuple[] => decodePolyline(encoded, 5);

/** One line the map draws for an option: real points, or `null` = a curve between the ends of leg `leg`. */
export interface MapLine {
  leg: number | null;
  points: LatLngTuple[] | null;
}

/**
 * What the map draws for an option: the railway of its timetables when read (the whole option follows it), else per
 * placed leg its road (car legs measured on the road) or a curve between its two stations.
 */
export function mapLines(option: {
  track: string[];
  legs: { path: string | null; fromLat: number | null; fromLng: number | null; toLat: number | null; toLng: number | null }[];
}): MapLine[] {
  const track = option.track.map(trackPoints).filter((p) => p.length > 1);
  if (track.length) return track.map((points) => ({ leg: null, points }));
  return option.legs.flatMap((l, leg) => {
    if (l.fromLat === null || l.fromLng === null || l.toLat === null || l.toLng === null) return [];
    const road = l.path ? trackPoints(l.path) : [];
    return [{ leg, points: road.length > 1 ? road : null }];
  });
}

// ---------------------------------------------------------------------------
// Input of the tool and the action
// ---------------------------------------------------------------------------

export const tripTimetableInputSchema = z.object({
  optionId: z.string().max(80).optional().describe("One option (from trips_list); else every option not ruled out"),
  date: z
    .string()
    .refine(isISODate, "Expected YYYY-MM-DD")
    .optional()
    .describe("Day to read (YYYY-MM-DD); default: the trip's day (its return day for direction BACK), or the next Friday / Sunday for a trip that repeats"),
  direction: z.enum(TIMETABLE_DIRECTIONS).optional().describe("OUT (default) or BACK = the way back of a round trip or of weekends home"),
});
export type TripTimetableInput = z.input<typeof tripTimetableInputSchema>;
