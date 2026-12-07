/**
 * Trips of a move (« Trajets »): how to get there, come back, or go home on weekends. Each trip lists its options
 * (via Paris by high-speed train, via Luxembourg by regional trains, by bus, by car…), each option its legs with the
 * operator, the official site that sells them, the price, the duration and how often it runs, plus the discount
 * cards and subscriptions worth having. Booking apps often show only the fastest route; the cheaper detours through
 * another hub are listed too, side by side.
 * Pure and client-safe: schemas, reading of the stored JSON, merge of a new reading with the user's choices, totals
 * and comparison. Tested in tests/trips.test.ts. Stored in the move_trips table (options and cards as JSON).
 */
import { z } from "zod";
import { isISODate } from "./dates";
import { normalizeText } from "./text";
import { legsSignature, readPath, readRoad, readTimetables, readTrack, type LegRoad, type OptionTimetable } from "./timetables";

export const TRIP_KINDS = ["OUTBOUND", "RETURN", "ROUND_TRIP", "RECURRING", "OTHER"] as const;
export type TripKind = (typeof TRIP_KINDS)[number];

/** How a leg is travelled. LOCAL = metro, tram or city bus between two stations. */
export const TRIP_MODES = ["TRAIN", "BUS", "CAR", "CARPOOL", "PLANE", "FERRY", "LOCAL", "WALK", "OTHER"] as const;
export type TripMode = (typeof TRIP_MODES)[number];

/** IDEA = an option among others; CHOSEN = the one the user plans to take; BOOKED = ticket bought; EXCLUDED = ruled out. */
export const TRIP_OPTION_STATUSES = ["IDEA", "CHOSEN", "BOOKED", "EXCLUDED"] as const;
export type TripOptionStatus = (typeof TRIP_OPTION_STATUSES)[number];

/** Most options a trip keeps, legs an option keeps, cards a trip keeps. */
export const MAX_TRIP_OPTIONS = 12;
export const MAX_TRIP_LEGS = 8;
export const MAX_TRIP_CARDS = 10;

export interface TripLeg {
  id: string;
  mode: TripMode;
  from: string;
  to: string;
  fromLat: number | null;
  fromLng: number | null;
  toLat: number | null;
  toLng: number | null;
  /** ISO 3166 alpha-2 of each end (decides the official sites shown in « Où réserver »). */
  fromCountry: string | null;
  toCountry: string | null;
  /** « SNCF (TER Grand Est) », « CFL », « SNCB », « Eurostar », « FlixBus ». */
  operator: string | null;
  /** « TER Metrolor », « IC Luxembourg – Bruxelles ». */
  line: string | null;
  durationMin: number | null;
  distanceKm: number | null;
  /** Whole currency units, as the source states them. */
  priceMin: number | null;
  priceMax: number | null;
  currency: string | null;
  /** « tarif normal », « avec la carte Avantage Jeune », « prix vu le 7 décembre pour le 2 janvier ». */
  priceNote: string | null;
  /** « toutes les heures », « 8 par jour ». */
  frequency: string | null;
  /** The official seller: « SNCF Connect », « CFL ». */
  bookingSite: string | null;
  bookingUrl: string | null;
  notes: string | null;
  /** The real line of a road leg on the map (encoded polyline), and its time and distance by the road. */
  path: string | null;
  road: LegRoad | null;
}

export interface TripBooking {
  reference: string | null;
  /** Day and time of departure of the ticket bought. */
  date: string | null;
  time: string | null;
  note: string | null;
}

export interface TripSourceLink {
  label: string;
  url: string;
}

export interface TripOption {
  id: string;
  title: string;
  summary: string | null;
  status: TripOptionStatus;
  excludedReason: string | null;
  legs: TripLeg[];
  /** Totals given by the source (door to door, connections included); else added up from the legs. */
  durationMin: number | null;
  priceMin: number | null;
  priceMax: number | null;
  currency: string | null;
  changes: number | null;
  frequency: string | null;
  pros: string[];
  cons: string[];
  booking: TripBooking | null;
  notes: string | null;
  sources: TripSourceLink[];
  /** Day the prices and times were last checked on the sources. */
  checkedAt: string | null;
  addedBy: "AI" | "USER";
  /** The trains or buses that really run on the day of the trip (one per direction), from the published timetables. */
  timetables: OptionTimetable[];
  /** The line of the option on the map along the railway or the road (encoded polylines), from those timetables. */
  track: string[];
}

export interface TravelCard {
  id: string;
  /** « Carte Avantage Jeune ». */
  name: string;
  operator: string | null;
  country: string | null;
  price: number | null;
  currency: string | null;
  /** « 1 an ». */
  validity: string | null;
  /** « -30 % sur les TGV INOUI et les Intercités ». */
  benefit: string | null;
  /** « 12 à 27 ans ». */
  eligibility: string | null;
  /** The user has it. */
  owned: boolean;
  url: string | null;
  note: string | null;
  addedBy: "AI" | "USER";
}

// ---------------------------------------------------------------------------
// Schemas (shared by the service, the Server Actions and the MCP tools)
// ---------------------------------------------------------------------------

const isoDate = z.string().refine(isISODate, "Expected YYYY-MM-DD");
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:mm");
const text = (max: number) => z.string().trim().max(max).nullish();
const link = z.string().trim().url().max(2000).refine((u) => /^https?:\/\//i.test(u), "Expected an http(s) link");
const money = z.number().int().min(0).max(100_000);
const minutes = z.number().int().min(0).max(10_000);
const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);
const country = z.string().trim().regex(/^[A-Za-z]{2}$/, "Expected an ISO 3166 alpha-2 code");
const currency = z.string().trim().regex(/^[A-Za-z]{3}$/);
const sourceLink = z.object({ label: z.string().trim().min(1).max(200), url: link });

export const tripLegInputSchema = z.object({
  id: z.string().max(80).optional(),
  mode: z.enum(TRIP_MODES).optional().describe("TRAIN|BUS|CAR|CARPOOL|PLANE|FERRY|LOCAL (metro, tram, city bus)|WALK|OTHER"),
  from: z.string().trim().min(1).max(160),
  to: z.string().trim().min(1).max(160),
  fromLat: lat.nullish(),
  fromLng: lng.nullish(),
  toLat: lat.nullish(),
  toLng: lng.nullish(),
  fromCountry: country.nullish().describe("ISO code of the departure country (FR, BE, LU…)"),
  toCountry: country.nullish(),
  operator: text(120).describe("« SNCF (TER Grand Est) », « CFL », « SNCB », « Eurostar », « FlixBus »"),
  line: text(120),
  durationMin: minutes.nullish(),
  distanceKm: z.number().int().min(0).max(50_000).nullish(),
  priceMin: money.nullish().describe("Whole currency units, from the operator's own fare or booking page"),
  priceMax: money.nullish(),
  currency: currency.nullish(),
  priceNote: text(200).describe("What the price is: « tarif normal », « avec la carte Avantage Jeune », « vu le 7/12 pour le 2/01 »"),
  frequency: text(120).describe("« toutes les heures », « 8 par jour »"),
  bookingSite: text(120).describe("The official site that sells this leg: « SNCF Connect », « CFL », « SNCB »"),
  bookingUrl: link.nullish(),
  notes: text(1000),
});
export type TripLegInput = z.input<typeof tripLegInputSchema>;

export const tripBookingSchema = z.object({
  reference: text(80),
  date: isoDate.nullish(),
  time: hhmm.nullish(),
  note: text(300),
});

export const tripOptionInputSchema = z.object({
  id: z.string().max(80).optional().describe("Id of an option already listed (keeps the user's choice and notes)"),
  title: z.string().trim().min(1).max(160).describe("« Via Paris (TGV + Eurostar) », « Via Luxembourg (TER + train) », « Bus direct »"),
  summary: text(1000),
  status: z.enum(TRIP_OPTION_STATUSES).optional(),
  excludedReason: text(300),
  legs: z.array(tripLegInputSchema).max(MAX_TRIP_LEGS).optional(),
  durationMin: minutes.nullish().describe("Total time door to door with the connections, when the source gives it"),
  priceMin: money.nullish(),
  priceMax: money.nullish(),
  currency: currency.nullish(),
  changes: z.number().int().min(0).max(10).nullish(),
  frequency: text(120),
  pros: z.array(z.string().trim().min(1).max(160)).max(6).optional(),
  cons: z.array(z.string().trim().min(1).max(160)).max(6).optional(),
  booking: tripBookingSchema.nullish(),
  notes: text(2000),
  sources: z.array(sourceLink).max(8).optional(),
});
export type TripOptionInput = z.input<typeof tripOptionInputSchema>;

export const tripOptionPatchSchema = tripOptionInputSchema.omit({ id: true }).partial();
export type TripOptionPatch = z.input<typeof tripOptionPatchSchema>;

export const travelCardInputSchema = z.object({
  id: z.string().max(80).optional(),
  name: z.string().trim().min(1).max(120),
  operator: text(120),
  country: country.nullish(),
  price: money.nullish(),
  currency: currency.nullish(),
  validity: text(80),
  benefit: text(300).describe("What it gives, as the operator words it"),
  eligibility: text(200).describe("Who can have it (age, residence…)"),
  owned: z.boolean().optional().describe("Only when the user said they have it"),
  url: link.nullish(),
  note: text(500),
});
export type TravelCardInput = z.input<typeof travelCardInputSchema>;

const tripFields = {
  title: z.string().trim().min(1).max(160).describe("« Aller », « Retour », « Week-ends à Nancy »"),
  kind: z.enum(TRIP_KINDS).optional(),
  origin: z.string().trim().min(1).max(200),
  destination: z.string().trim().min(1).max(200),
  originLat: lat.nullish(),
  originLng: lng.nullish(),
  destinationLat: lat.nullish(),
  destinationLng: lng.nullish(),
  date: isoDate.nullish().describe("Travel day YYYY-MM-DD"),
  returnDate: isoDate.nullish(),
  frequencyText: text(160).describe("For a recurring trip: « un week-end sur deux »"),
  notes: text(4000),
  sources: z.array(sourceLink).max(10).optional(),
};

/** A trip with its options and cards, as the assistant (or the user) writes it. */
export const tripInputSchema = z.object({
  ...tripFields,
  options: z.array(tripOptionInputSchema).max(MAX_TRIP_OPTIONS).optional(),
  cards: z.array(travelCardInputSchema).max(MAX_TRIP_CARDS).optional(),
});
export type TripInput = z.input<typeof tripInputSchema>;

export const tripPatchSchema = z.object(tripFields).partial();
export type TripPatch = z.input<typeof tripPatchSchema>;

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
const str = (v: unknown, max = 2000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const num = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null);
const int = (v: unknown, min: number, max: number) => {
  const n = num(v, min, max);
  return n === null ? null : Math.round(n);
};
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => ((list as readonly unknown[]).includes(v) ? (v as T) : fallback);
const code = (v: unknown, length: number) => {
  const s = str(v, length);
  return s && new RegExp(`^[A-Za-z]{${length}}$`).test(s) ? s.toUpperCase() : null;
};
const httpUrl = (v: unknown) => {
  const s = str(v);
  return s && /^https?:\/\/\S+$/i.test(s) ? s : null;
};
const strings = (v: unknown, max: number) => (Array.isArray(v) ? v.map((x) => str(x, 160)).filter((x): x is string => !!x).slice(0, max) : []);
const links = (v: unknown, max: number): TripSourceLink[] =>
  (Array.isArray(v) ? v : [])
    .map((x) => (x && typeof x === "object" ? { label: str((x as Record<string, unknown>).label, 200), url: httpUrl((x as Record<string, unknown>).url) } : null))
    .filter((x): x is { label: string | null; url: string } => !!x?.url)
    .map((x) => ({ label: x.label ?? x.url, url: x.url }))
    .slice(0, max);

function readLeg(raw: Record<string, unknown>): TripLeg | null {
  const from = str(raw.from, 160);
  const to = str(raw.to, 160);
  if (!from || !to) return null;
  return {
    id: str(raw.id, 80) ?? newId(),
    mode: oneOf(raw.mode, TRIP_MODES, "OTHER"),
    from,
    to,
    fromLat: num(raw.fromLat, -90, 90),
    fromLng: num(raw.fromLng, -180, 180),
    toLat: num(raw.toLat, -90, 90),
    toLng: num(raw.toLng, -180, 180),
    fromCountry: code(raw.fromCountry, 2),
    toCountry: code(raw.toCountry, 2),
    operator: str(raw.operator, 120),
    line: str(raw.line, 120),
    durationMin: int(raw.durationMin, 0, 10_000),
    distanceKm: int(raw.distanceKm, 0, 50_000),
    priceMin: int(raw.priceMin, 0, 100_000),
    priceMax: int(raw.priceMax, 0, 100_000),
    currency: code(raw.currency, 3),
    priceNote: str(raw.priceNote, 200),
    frequency: str(raw.frequency, 120),
    bookingSite: str(raw.bookingSite, 120),
    bookingUrl: httpUrl(raw.bookingUrl),
    notes: str(raw.notes, 1000),
    path: readPath(raw.path),
    road: readRoad(raw.road),
  };
}

function readBooking(raw: unknown): TripBooking | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  const out: TripBooking = {
    reference: str(b.reference, 80),
    date: typeof b.date === "string" && isISODate(b.date) ? b.date : null,
    time: typeof b.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time) ? b.time : null,
    note: str(b.note, 300),
  };
  return out.reference || out.date || out.time || out.note ? out : null;
}

/** The options of a trip as stored, read defensively (older or hand-edited rows). */
export function normalizeOptions(raw: unknown): TripOption[] {
  return (Array.isArray(raw) ? raw : [])
    .filter((o): o is Record<string, unknown> => !!o && typeof o === "object" && !!str((o as Record<string, unknown>).title))
    .map(
      (o): TripOption => ({
        id: str(o.id, 80) ?? newId(),
        title: str(o.title, 160)!,
        summary: str(o.summary, 1000),
        status: oneOf(o.status, TRIP_OPTION_STATUSES, "IDEA"),
        excludedReason: str(o.excludedReason, 300),
        legs: (Array.isArray(o.legs) ? o.legs : [])
          .filter((l): l is Record<string, unknown> => !!l && typeof l === "object")
          .map(readLeg)
          .filter((l): l is TripLeg => !!l)
          .slice(0, MAX_TRIP_LEGS),
        durationMin: int(o.durationMin, 0, 10_000),
        priceMin: int(o.priceMin, 0, 100_000),
        priceMax: int(o.priceMax, 0, 100_000),
        currency: code(o.currency, 3),
        changes: int(o.changes, 0, 10),
        frequency: str(o.frequency, 120),
        pros: strings(o.pros, 6),
        cons: strings(o.cons, 6),
        booking: readBooking(o.booking),
        notes: str(o.notes),
        sources: links(o.sources, 8),
        checkedAt: typeof o.checkedAt === "string" && isISODate(o.checkedAt) ? o.checkedAt : null,
        addedBy: o.addedBy === "USER" ? "USER" : "AI",
        timetables: readTimetables(o.timetables),
        track: readTrack(o.track),
      }),
    )
    .slice(0, MAX_TRIP_OPTIONS);
}

/** The discount cards and subscriptions of a trip as stored. */
export function normalizeCards(raw: unknown): TravelCard[] {
  return (Array.isArray(raw) ? raw : [])
    .filter((c): c is Record<string, unknown> => !!c && typeof c === "object" && !!str((c as Record<string, unknown>).name))
    .map(
      (c): TravelCard => ({
        id: str(c.id, 80) ?? newId(),
        name: str(c.name, 120)!,
        operator: str(c.operator, 120),
        country: code(c.country, 2),
        price: int(c.price, 0, 100_000),
        currency: code(c.currency, 3),
        validity: str(c.validity, 80),
        benefit: str(c.benefit, 300),
        eligibility: str(c.eligibility, 200),
        owned: c.owned === true,
        url: httpUrl(c.url),
        note: str(c.note, 500),
        addedBy: c.addedBy === "USER" ? "USER" : "AI",
      }),
    )
    .slice(0, MAX_TRIP_CARDS);
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

/** A copy of an object without some keys. */
function without<T extends object, K extends keyof T>(o: T, ...keys: K[]): Omit<T, K> {
  const out = { ...o };
  for (const k of keys) delete out[k];
  return out;
}

const clean = (v: string | null | undefined) => (v === undefined ? undefined : v?.trim() || null);
const upper = (v: string | null | undefined) => (v === undefined ? undefined : v?.trim().toUpperCase() || null);

/** A leg from an input (ids kept when given). */
export function newLeg(input: TripLegInput, id: () => string = newId): TripLeg {
  const leg = tripLegInputSchema.parse(input);
  return {
    id: leg.id ?? id(),
    mode: leg.mode ?? "OTHER",
    from: leg.from,
    to: leg.to,
    fromLat: leg.fromLat ?? null,
    fromLng: leg.fromLng ?? null,
    toLat: leg.toLat ?? null,
    toLng: leg.toLng ?? null,
    fromCountry: leg.fromCountry?.toUpperCase() ?? null,
    toCountry: leg.toCountry?.toUpperCase() ?? null,
    operator: clean(leg.operator) ?? null,
    line: clean(leg.line) ?? null,
    durationMin: leg.durationMin ?? null,
    distanceKm: leg.distanceKm ?? null,
    priceMin: leg.priceMin ?? null,
    priceMax: leg.priceMax ?? null,
    currency: upper(leg.currency) ?? null,
    priceNote: clean(leg.priceNote) ?? null,
    frequency: clean(leg.frequency) ?? null,
    bookingSite: clean(leg.bookingSite) ?? null,
    bookingUrl: leg.bookingUrl ?? null,
    notes: clean(leg.notes) ?? null,
    path: null,
    road: null,
  };
}

type OptionFields = Omit<TripOptionPatch, "status">;

/** The fields given (undefined = unchanged, null = cleared). Legs given replace the legs. */
function applyOptionFields(base: TripOption, input: OptionFields, id: () => string): TripOption {
  const out: TripOption = { ...base };
  if (input.title?.trim()) out.title = input.title.trim();
  if (input.summary !== undefined) out.summary = clean(input.summary) ?? null;
  if (input.excludedReason !== undefined) out.excludedReason = clean(input.excludedReason) ?? null;
  if (input.legs !== undefined) {
    // A leg found again (same id, else same ends and mode) keeps its id and its coordinates when the reading has none.
    const previous = [...base.legs];
    out.legs = input.legs.map((l) => {
      const leg = newLeg(l, id);
      const match = previous.find((p) => (l.id && p.id === l.id) || (sameText(p.from, leg.from) && sameText(p.to, leg.to) && p.mode === leg.mode));
      if (!match) return leg;
      previous.splice(previous.indexOf(match), 1);
      const sameEnds = sameText(match.from, leg.from) && sameText(match.to, leg.to) && match.mode === leg.mode;
      return {
        ...leg,
        id: match.id,
        // The line measured on the road stays while the leg goes between the same places.
        path: sameEnds ? match.path : null,
        road: sameEnds ? match.road : null,
        fromLat: leg.fromLat ?? (sameText(match.from, leg.from) ? match.fromLat : null),
        fromLng: leg.fromLng ?? (sameText(match.from, leg.from) ? match.fromLng : null),
        toLat: leg.toLat ?? (sameText(match.to, leg.to) ? match.toLat : null),
        toLng: leg.toLng ?? (sameText(match.to, leg.to) ? match.toLng : null),
      };
    });
    // Other stations, other trains: the timetables read for the old route no longer apply.
    if (legsSignature(out.legs) !== legsSignature(base.legs)) {
      out.timetables = [];
      out.track = [];
    }
  }
  if (input.durationMin !== undefined) out.durationMin = input.durationMin ?? null;
  if (input.priceMin !== undefined) out.priceMin = input.priceMin ?? null;
  if (input.priceMax !== undefined) out.priceMax = input.priceMax ?? null;
  if (input.currency !== undefined) out.currency = upper(input.currency) ?? null;
  if (input.changes !== undefined) out.changes = input.changes ?? null;
  if (input.frequency !== undefined) out.frequency = clean(input.frequency) ?? null;
  if (input.pros !== undefined) out.pros = input.pros.map((p) => p.trim()).filter(Boolean);
  if (input.cons !== undefined) out.cons = input.cons.map((p) => p.trim()).filter(Boolean);
  if (input.booking !== undefined) out.booking = input.booking ? readBooking(input.booking) : null;
  if (input.notes !== undefined) out.notes = clean(input.notes) ?? null;
  if (input.sources !== undefined) out.sources = links(input.sources, 8);
  return out;
}

/** A new option from an input (a reading of the official sites, or the user). */
export function newTripOption(input: TripOptionInput, today: string, addedBy: "AI" | "USER", id: () => string = newId): TripOption {
  const parsed = tripOptionInputSchema.parse(input);
  const blank: TripOption = {
    id: parsed.id ?? id(),
    title: parsed.title,
    summary: null,
    status: parsed.status ?? "IDEA",
    excludedReason: null,
    legs: [],
    durationMin: null,
    priceMin: null,
    priceMax: null,
    currency: null,
    changes: null,
    frequency: null,
    pros: [],
    cons: [],
    booking: null,
    notes: null,
    sources: [],
    checkedAt: addedBy === "AI" ? today : null,
    addedBy,
    timetables: [],
    track: [],
  };
  return applyOptionFields(blank, without(parsed, "status", "id"), id);
}

/** An option changed by the user (or the assistant when the user said so). */
export function patchTripOption(option: TripOption, patch: TripOptionPatch, id: () => string = newId): TripOption {
  const parsed = tripOptionPatchSchema.parse(patch);
  const { status, ...fields } = parsed;
  const next = applyOptionFields(option, fields, id);
  if (status) {
    next.status = status;
    if (status !== "EXCLUDED" && fields.excludedReason === undefined) next.excludedReason = null;
  }
  return next;
}

const sameText = (a: string, b: string) => normalizeText(a) === normalizeText(b);

/**
 * A new reading of the options (the assistant looked again, or the user pasted them) merged with what the user
 * already decided: an option found again (same id, else same title) keeps its status, booking and notes unless the
 * reading says otherwise; options the user added by hand, chose, booked or ruled out stay even when the new reading
 * does not mention them (at the end). Pure.
 */
export function mergeOptions(
  before: TripOption[],
  input: TripOptionInput[],
  options: { today: string; addedBy?: "AI" | "USER"; id?: () => string },
): { options: TripOption[]; added: number; updated: number; kept: number } {
  const parsed = z.array(tripOptionInputSchema).max(MAX_TRIP_OPTIONS).parse(input);
  const addedBy = options.addedBy ?? "AI";
  const id = options.id ?? newId;
  const used = new Set<string>();
  let added = 0;
  let updated = 0;
  const merged = parsed.map((o) => {
    const match = (o.id && before.find((p) => p.id === o.id && !used.has(p.id))) || before.find((p) => !used.has(p.id) && sameText(p.title, o.title));
    if (!match) {
      added++;
      return newTripOption(o, options.today, addedBy, id);
    }
    used.add(match.id);
    updated++;
    const next = applyOptionFields(match, without(o, "status", "id"), id);
    // The same title written differently (case, accents) keeps the one already shown.
    if (sameText(match.title, o.title)) next.title = match.title;
    if (o.status && o.status !== match.status) next.status = o.status;
    if (addedBy === "AI") next.checkedAt = options.today;
    return next;
  });
  const kept = before.filter((p) => !used.has(p.id) && (p.addedBy === "USER" || p.status !== "IDEA" || !!p.notes));
  return { options: [...merged, ...kept].slice(0, MAX_TRIP_OPTIONS), added, updated, kept: kept.length };
}

/** A card from an input. */
export function newTravelCard(input: TravelCardInput, addedBy: "AI" | "USER", id: () => string = newId): TravelCard {
  const c = travelCardInputSchema.parse(input);
  return {
    id: c.id ?? id(),
    name: c.name,
    operator: clean(c.operator) ?? null,
    country: c.country?.toUpperCase() ?? null,
    price: c.price ?? null,
    currency: upper(c.currency) ?? null,
    validity: clean(c.validity) ?? null,
    benefit: clean(c.benefit) ?? null,
    eligibility: clean(c.eligibility) ?? null,
    owned: c.owned ?? false,
    url: c.url ?? null,
    note: clean(c.note) ?? null,
    addedBy,
  };
}

/** A card changed (fields given; `owned` only when given). */
export function patchTravelCard(card: TravelCard, input: Partial<TravelCardInput>): TravelCard {
  const c = travelCardInputSchema.partial().parse(input);
  const out = { ...card };
  if (c.name?.trim()) out.name = c.name.trim();
  if (c.operator !== undefined) out.operator = clean(c.operator) ?? null;
  if (c.country !== undefined) out.country = c.country?.toUpperCase() ?? null;
  if (c.price !== undefined) out.price = c.price ?? null;
  if (c.currency !== undefined) out.currency = upper(c.currency) ?? null;
  if (c.validity !== undefined) out.validity = clean(c.validity) ?? null;
  if (c.benefit !== undefined) out.benefit = clean(c.benefit) ?? null;
  if (c.eligibility !== undefined) out.eligibility = clean(c.eligibility) ?? null;
  if (c.owned !== undefined) out.owned = c.owned;
  if (c.url !== undefined) out.url = c.url ?? null;
  if (c.note !== undefined) out.note = clean(c.note) ?? null;
  return out;
}

/** Cards found again (same id, else same name) keep « owned » unless the reading says so; the others stay. Pure. */
export function mergeCards(before: TravelCard[], input: TravelCardInput[], options: { addedBy?: "AI" | "USER"; id?: () => string } = {}): { cards: TravelCard[]; added: number } {
  const parsed = z.array(travelCardInputSchema).max(MAX_TRIP_CARDS).parse(input);
  const used = new Set<string>();
  let added = 0;
  const merged = parsed.map((c) => {
    const match = (c.id && before.find((p) => p.id === c.id && !used.has(p.id))) || before.find((p) => !used.has(p.id) && sameText(p.name, c.name));
    if (!match) {
      added++;
      return newTravelCard(c, options.addedBy ?? "AI", options.id);
    }
    used.add(match.id);
    return patchTravelCard(match, without(c, "id"));
  });
  return { cards: [...merged, ...before.filter((p) => !used.has(p.id))].slice(0, MAX_TRIP_CARDS), added };
}

/** The other options lose « chosen » when one is chosen or booked (a booked one stays booked). Pure. */
export function withChosen(options: TripOption[], chosenId: string): TripOption[] {
  return options.map((o) => (o.id !== chosenId && o.status === "CHOSEN" ? { ...o, status: "IDEA" as const } : o));
}

/** The option the user goes with: booked first, else chosen. */
export function chosenOption(options: TripOption[]): TripOption | null {
  return options.find((o) => o.status === "BOOKED") ?? options.find((o) => o.status === "CHOSEN") ?? null;
}

// ---------------------------------------------------------------------------
// Totals and comparison
// ---------------------------------------------------------------------------

export interface OptionTotals {
  durationMin: number | null;
  priceMin: number | null;
  priceMax: number | null;
  currency: string | null;
  changes: number | null;
  /** Summed from the legs (the source gave no total). */
  fromLegs: { duration: boolean; price: boolean };
}

/** Legs that are not a change of vehicle worth counting (walking to the platform, a metro between two stations). */
const TRANSFER_MODES: TripMode[] = ["WALK", "LOCAL"];

/** Total time, price and changes of an option: its own totals when the source gives them, else added up from its legs. */
export function optionTotals(o: TripOption): OptionTotals {
  const legs = o.legs;
  const legCurrencies = [...new Set(legs.filter((l) => l.priceMin !== null).map((l) => l.currency ?? o.currency ?? null))];
  const sumDuration = legs.length && legs.every((l) => l.durationMin !== null) ? legs.reduce((s, l) => s + l.durationMin!, 0) : null;
  const priced = legs.length > 0 && legs.every((l) => l.priceMin !== null || l.mode === "WALK") && legCurrencies.length <= 1;
  const sumMin = priced ? legs.reduce((s, l) => s + (l.priceMin ?? 0), 0) : null;
  const sumMax = priced ? legs.reduce((s, l) => s + (l.priceMax ?? l.priceMin ?? 0), 0) : null;
  const ownPrice = o.priceMin !== null;
  const vehicles = legs.filter((l) => !TRANSFER_MODES.includes(l.mode)).length;
  return {
    durationMin: o.durationMin ?? sumDuration,
    priceMin: ownPrice ? o.priceMin : sumMin,
    priceMax: ownPrice ? (o.priceMax ?? o.priceMin) : sumMax,
    currency: o.currency ?? legCurrencies[0] ?? null,
    changes: o.changes ?? (legs.length ? Math.max(0, vehicles - 1) : null),
    fromLegs: { duration: o.durationMin === null && sumDuration !== null, price: !ownPrice && sumMin !== null },
  };
}

export interface TripComparison {
  totals: Record<string, OptionTotals>;
  /** Cheapest, fastest and with the fewest changes among the options still considered (null when it is not clear). */
  cheapestId: string | null;
  fastestId: string | null;
  fewestChangesId: string | null;
  /** Difference with the fastest option (price in its currency, minutes): « 95 € de moins, 1 h 40 de plus ». */
  versusFastest: Record<string, { price: number | null; duration: number | null }>;
}

function uniqueMin<T>(items: T[], value: (x: T) => number | null, tie?: (x: T) => number | null): T | null {
  const scored = items.map((x) => ({ x, v: value(x) })).filter((s): s is { x: T; v: number } => s.v !== null);
  if (scored.length < 2) return null;
  scored.sort((a, b) => a.v - b.v || (tie ? (tie(a.x) ?? Infinity) - (tie(b.x) ?? Infinity) : 0));
  if (scored[0].v === scored[1].v && (!tie || tie(scored[0].x) === tie(scored[1].x))) return null;
  return scored[0].x;
}

/** Compares the options of a trip (excluded ones apart): totals, cheapest, fastest, fewest changes. Pure. */
export function compareTrip(options: TripOption[]): TripComparison {
  const totals = Object.fromEntries(options.map((o) => [o.id, optionTotals(o)]));
  const live = options.filter((o) => o.status !== "EXCLUDED");
  const currencies = new Set(live.map((o) => totals[o.id].currency).filter(Boolean));
  const sameCurrency = currencies.size <= 1;
  const cheapest = sameCurrency ? uniqueMin(live, (o) => totals[o.id].priceMin, (o) => totals[o.id].durationMin) : null;
  const fastest = uniqueMin(live, (o) => totals[o.id].durationMin, (o) => totals[o.id].priceMin);
  const fewest = uniqueMin(live, (o) => totals[o.id].changes);
  const versusFastest: TripComparison["versusFastest"] = {};
  if (fastest) {
    const ref = totals[fastest.id];
    for (const o of live) {
      if (o.id === fastest.id) continue;
      const t = totals[o.id];
      versusFastest[o.id] = {
        price: sameCurrency && t.priceMin !== null && ref.priceMin !== null ? t.priceMin - ref.priceMin : null,
        duration: t.durationMin !== null && ref.durationMin !== null ? t.durationMin - ref.durationMin : null,
      };
    }
  }
  return { totals, cheapestId: cheapest?.id ?? null, fastestId: fastest?.id ?? null, fewestChangesId: fewest?.id ?? null, versusFastest };
}

/** Countries a trip goes through (from its legs), then the extra ones given (the move's country, the user's). */
export function tripCountries(options: TripOption[], extra: (string | null | undefined)[] = []): string[] {
  const out: string[] = [];
  for (const o of options) {
    if (o.status === "EXCLUDED") continue;
    for (const l of o.legs) for (const c of [l.fromCountry, l.toCountry]) if (c && !out.includes(c)) out.push(c);
  }
  for (const c of extra) {
    const v = c?.trim().toUpperCase();
    if (v && /^[A-Z]{2}$/.test(v) && !out.includes(v)) out.push(v);
  }
  return out;
}

/** « 4 h 50 », « 45 min ». */
export function formatDuration(min: number | null, locale: string = "fr"): string | null {
  if (min === null) return null;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (locale.startsWith("fr")) return h ? `${h} h${m ? ` ${String(m).padStart(2, "0")}` : ""}` : `${m} min`;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}

/** « 2 h 30 », « 2h30 », « 150 », « 45 min » → minutes (what the user types in the editors); null when empty or not understood. */
export function parseDuration(text: string): number | null {
  const s = text.trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return null;
  const hm = s.match(/^(\d{1,3})h(?:(\d{1,2})(?:min)?)?$/);
  if (hm) return Number(hm[1]) * 60 + Number(hm[2] ?? 0);
  const m = s.match(/^(\d{1,5})(?:min|mn|m)?$/);
  return m ? Number(m[1]) : null;
}

/** Short reading of the options for the assistant (one line each). */
export function optionLines(options: TripOption[]): string[] {
  return options.map((o, i) => {
    const t = optionTotals(o);
    const price = t.priceMin !== null ? `${t.priceMin}${t.priceMax !== null && t.priceMax !== t.priceMin ? `–${t.priceMax}` : ""}${t.currency ? ` ${t.currency}` : ""}` : null;
    return [
      `${i + 1}. [${o.status}] ${o.title}`,
      o.legs.length ? o.legs.map((l) => `${l.mode}${l.operator ? ` ${l.operator}` : ""} ${l.from}→${l.to}`).join(" + ") : null,
      t.durationMin !== null ? `${t.durationMin} min` : null,
      price,
      t.changes !== null ? `${t.changes} change(s)` : null,
      o.frequency,
      o.booking?.reference ? `ref ${o.booking.reference}` : null,
      ...o.timetables.map((tt) =>
        tt.departures.length
          ? `timetable ${tt.direction === "BACK" ? "back " : ""}${tt.date}: ${tt.departures.length} departure(s) ${tt.departures[0].departure.slice(11)}–${tt.departures[tt.departures.length - 1].departure.slice(11)}, quickest ${Math.min(...tt.departures.map((d) => d.durationMin))} min${tt.otherLines ? " (none of the option's own line: other trains on these tracks)" : ""}`
          : `timetable ${tt.direction === "BACK" ? "back " : ""}${tt.date}: ${tt.status === "NOT_PUBLISHED" ? "not published yet" : "nothing found"}`,
      ),
      `(id ${o.id})`,
    ]
      .filter(Boolean)
      .join(" · ");
  });
}

// ---------------------------------------------------------------------------
// AI research (the assistant reads the operators' own sites)
// ---------------------------------------------------------------------------

const researchLink = z.object({ label: z.string().max(200), url: z.string().max(2048) });

/** What the research returns (every field present, null when unknown: structured output wants them all). */
export const tripResearchSchema = z.object({
  options: z
    .array(
      z.object({
        title: z.string().max(160).describe("« Via Paris (TGV + Eurostar) », « Via Luxembourg (TER + IC) », « Bus direct »"),
        summary: z.string().max(1000).nullable(),
        legs: z
          .array(
            z.object({
              mode: z.enum(TRIP_MODES),
              from: z.string().max(160).describe("Station, airport or city"),
              to: z.string().max(160),
              fromCountry: z.string().max(2).nullable().describe("ISO 3166 alpha-2"),
              toCountry: z.string().max(2).nullable(),
              operator: z.string().max(120).nullable(),
              line: z.string().max(120).nullable(),
              durationMin: z.number().int().nullable(),
              priceMin: z.number().nullable().describe("Only as the operator's own site shows it for this trip; otherwise null"),
              priceMax: z.number().nullable(),
              currency: z.string().max(3).nullable(),
              priceNote: z.string().max(200).nullable().describe("What the price is (fare, card applied, day seen)"),
              frequency: z.string().max(120).nullable(),
              bookingSite: z.string().max(120).nullable().describe("The official site that sells this leg"),
              bookingUrl: z.string().max(2048).nullable().describe("https page of that site, fetched"),
            }),
          )
          .max(MAX_TRIP_LEGS),
        durationMin: z.number().int().nullable().describe("Door to door with the connections, when the source gives it"),
        priceMin: z.number().nullable(),
        priceMax: z.number().nullable(),
        currency: z.string().max(3).nullable(),
        changes: z.number().int().nullable(),
        frequency: z.string().max(120).nullable(),
        pros: z.array(z.string().max(160)).max(6),
        cons: z.array(z.string().max(160)).max(6),
        sources: z.array(researchLink).max(8),
      }),
    )
    .max(MAX_TRIP_OPTIONS),
  cards: z
    .array(
      z.object({
        name: z.string().max(120),
        operator: z.string().max(120).nullable(),
        country: z.string().max(2).nullable(),
        price: z.number().nullable(),
        currency: z.string().max(3).nullable(),
        validity: z.string().max(80).nullable(),
        benefit: z.string().max(300).nullable(),
        eligibility: z.string().max(200).nullable(),
        url: z.string().max(2048).nullable(),
        note: z.string().max(500).nullable(),
      }),
    )
    .max(MAX_TRIP_CARDS),
  caveats: z.array(z.string().max(500)).max(10),
});
export type TripResearch = z.infer<typeof tripResearchSchema>;

/** Days the trip happens (departure, and the return for a round trip), for Today and the calendar. */
export function tripDays(trip: { kind: TripKind; date: string | null; returnDate: string | null }): { date: string; leg: "OUT" | "BACK" }[] {
  const out: { date: string; leg: "OUT" | "BACK" }[] = [];
  if (trip.date) out.push({ date: trip.date, leg: "OUT" });
  if (trip.returnDate && (trip.kind === "ROUND_TRIP" || trip.kind === "OTHER" || trip.kind === "RECURRING")) out.push({ date: trip.returnDate, leg: "BACK" });
  return out;
}
