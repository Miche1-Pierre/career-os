/**
 * Trips of a move (« Trajets »): every way to get there and back (train via one hub or another, bus, car, carpool,
 * plane), with the official site that sells each leg, prices, times, frequency, and the cards worth having. Written by
 * the assistant from the operators' own sites (MCP or « Chercher les options ») or by hand, then chosen and booked by
 * the user. Single business layer for the Server Actions, the REST API and the MCP tools; the pure logic (schemas,
 * merge, totals, comparison) is in src/lib/trips.ts.
 */
import { and, asc, eq, gte, isNull, lte, or } from "drizzle-orm";
import { db } from "@/server/db";
import { moves, moveTrips, type Move, type MoveTrip } from "@/server/db/schema";
import {
  chosenOption,
  compareTrip,
  MAX_TRIP_OPTIONS,
  mergeCards,
  mergeOptions,
  newTravelCard,
  newTripOption,
  normalizeCards,
  normalizeOptions,
  optionLines,
  patchTravelCard,
  patchTripOption,
  tripCountries,
  tripInputSchema,
  tripOptionInputSchema,
  tripOptionPatchSchema,
  tripPatchSchema,
  travelCardInputSchema,
  withChosen,
  MAX_TRIP_CARDS,
  type TravelCard,
  type TravelCardInput,
  type TripComparison,
  type TripInput,
  type TripLeg,
  type TripOption,
  type TripOptionInput,
  type TripOptionPatch,
  type TripPatch,
} from "@/lib/trips";
import { countryCode } from "@/lib/procedures";
import { todayISO } from "@/lib/dates";
import { normalizeText } from "@/lib/text";
import { trustedPromptBlock, type TrustedSourceLike } from "@/lib/trusted-sources";
import { badRequest, notFound, type Ctx } from "@/server/context";
import { generateStructured } from "@/server/ai";
import { tripResearchSystemPrompt, tripResearchTask } from "@/server/ai/prompts";
import type { TripResearch } from "@/lib/trips";
import { aiOutputLanguage } from "@/server/ai/text";
import { serverT } from "@/server/i18n";
import { logAudit } from "./audit";
import { getSettings } from "./settings";
import { geocode } from "./geocode";
import { trustedSourcesFor, type TrustedSource } from "./trusted-sources";

/** Country people leave from when nothing else says it (the app's procedures are written for France too). */
const ORIGIN = "FR";
/** Places looked up on the map per write (OpenStreetMap asks for at most one request a second). */
const MAX_LOOKUPS = 12;

export interface TripView extends Omit<MoveTrip, "options" | "cards"> {
  options: TripOption[];
  cards: TravelCard[];
  comparison: TripComparison;
  /** Countries the trip goes through (ISO codes), for « Où réserver ». */
  countries: string[];
}

async function today() {
  return todayISO((await getSettings()).general.timezone);
}

async function loadMove(moveId: string): Promise<Move> {
  const [move] = await db.select().from(moves).where(and(eq(moves.id, moveId), isNull(moves.deletedAt)));
  if (!move) throw notFound("Move");
  return move;
}

async function loadTrip(id: string): Promise<MoveTrip> {
  const [row] = await db.select().from(moveTrips).where(and(eq(moveTrips.id, id), isNull(moveTrips.deletedAt)));
  if (!row) throw notFound("Trip");
  return row;
}

export function tripView(row: MoveTrip, moveCountry: string | null): TripView {
  const options = normalizeOptions(row.options);
  const cards = normalizeCards(row.cards);
  // Countries of the legs; before any leg is known, the user's own (France) and the move's.
  const countries = tripCountries(options).length ? tripCountries(options, [countryCode(moveCountry)]) : tripCountries([], [ORIGIN, countryCode(moveCountry)]);
  return { ...row, options, cards, comparison: compareTrip(options), countries };
}

/** Trips of a move, in order, with their options compared. */
export async function listTrips(moveId: string): Promise<TripView[]> {
  const move = await loadMove(moveId);
  const rows = await db
    .select()
    .from(moveTrips)
    .where(and(eq(moveTrips.moveId, moveId), isNull(moveTrips.deletedAt)))
    .orderBy(asc(moveTrips.position), asc(moveTrips.createdAt));
  return rows.map((r) => tripView(r, move.country));
}

export async function getTrip(id: string): Promise<TripView> {
  const row = await loadTrip(id);
  const move = await loadMove(row.moveId);
  return tripView(row, move.country);
}

/** Official sites to book on, for the countries a trip goes through (the user's trusted « Transports » sources). */
export async function bookingSitesFor(trip: Pick<TripView, "countries">): Promise<TrustedSource[]> {
  const countries = trip.countries.length ? trip.countries : [ORIGIN];
  const sites = await trustedSourcesFor({ countries, categories: ["TRANSPORT"] });
  // International operators (Eurostar…) only for a trip that crosses a border.
  return countries.length > 1 ? sites : sites.filter((s) => countries.includes(s.country.toUpperCase()));
}

// ---------------------------------------------------------------------------
// Map coordinates
// ---------------------------------------------------------------------------

type Point = { lat: number; lng: number };
const key = (s: string) => normalizeText(s).trim();

/**
 * Coordinates for the trip's ends and every leg's ends that have none: reused from the trip and from other legs with
 * the same name first, then looked up on OpenStreetMap (a few per write). Best effort, never throws.
 */
async function locate(trip: { origin: string; destination: string; originLat: number | null; originLng: number | null; destinationLat: number | null; destinationLng: number | null }, options: TripOption[]) {
  const known = new Map<string, Point>();
  const remember = (name: string, lat: number | null, lng: number | null) => {
    if (lat !== null && lng !== null && !known.has(key(name))) known.set(key(name), { lat, lng });
  };
  remember(trip.origin, trip.originLat, trip.originLng);
  remember(trip.destination, trip.destinationLat, trip.destinationLng);
  for (const l of options.flatMap((o) => o.legs)) {
    remember(l.from, l.fromLat, l.fromLng);
    remember(l.to, l.toLat, l.toLng);
  }

  const wanted = [trip.origin, trip.destination, ...options.flatMap((o) => o.legs.flatMap((l) => [l.from, l.to]))];
  let lookups = 0;
  for (const name of wanted) {
    const k = key(name);
    if (known.has(k) || lookups >= MAX_LOOKUPS) continue;
    lookups++;
    const hit = await geocode(name);
    if (hit) known.set(k, hit);
  }
  const at = (name: string) => known.get(key(name)) ?? null;
  const fill = (l: TripLeg): TripLeg => ({
    ...l,
    fromLat: l.fromLat ?? at(l.from)?.lat ?? null,
    fromLng: l.fromLng ?? at(l.from)?.lng ?? null,
    toLat: l.toLat ?? at(l.to)?.lat ?? null,
    toLng: l.toLng ?? at(l.to)?.lng ?? null,
  });
  return {
    origin: at(trip.origin),
    destination: at(trip.destination),
    options: options.map((o) => ({ ...o, legs: o.legs.map(fill) })),
  };
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

async function write(row: MoveTrip, values: Partial<typeof moveTrips.$inferInsert>, summary: string, ctx: Ctx) {
  const [next] = await db.update(moveTrips).set(values).where(eq(moveTrips.id, row.id)).returning();
  await logAudit(db, { entityType: "move", entityId: row.moveId, action: "UPDATE", summary }, ctx);
  return next;
}

const chosenIdOf = (options: TripOption[]) => chosenOption(options)?.id ?? null;

/** The trip a new reading is about: the id given, else the same title, else the same ends and kind. */
async function findTrip(moveId: string, input: { tripId?: string; title: string; origin: string; destination: string; kind?: string }) {
  if (input.tripId) {
    const row = await loadTrip(input.tripId);
    if (row.moveId !== moveId) throw badRequest("This trip belongs to another move");
    return row;
  }
  const rows = await db.select().from(moveTrips).where(and(eq(moveTrips.moveId, moveId), isNull(moveTrips.deletedAt)));
  return (
    rows.find((r) => key(r.title) === key(input.title)) ??
    rows.find((r) => key(r.origin) === key(input.origin) && key(r.destination) === key(input.destination) && (!input.kind || r.kind === input.kind)) ??
    null
  );
}

/**
 * Writes a trip from a reading of the official sites (or the user's plan): created, or merged with the trip already
 * there (same id, title or ends) so the user's choices, bookings and notes stay. `provenance`: per field or option,
 * EXTRACTED with a quote or INFERRED, stored under `trip.*`.
 */
export async function upsertTrip(moveId: string, raw: TripInput & { tripId?: string; provenance?: Record<string, unknown> }, ctx: Ctx) {
  const { tripId, provenance, ...rest } = raw;
  const input = tripInputSchema.parse(rest);
  const move = await loadMove(moveId);
  const day = await today();
  const addedBy = ctx.actor === "USER" ? "USER" : "AI";
  const existing = await findTrip(moveId, { tripId, title: input.title, origin: input.origin, destination: input.destination, kind: input.kind });
  const t = await serverT("server.services.trips");

  const before = existing ? normalizeOptions(existing.options) : [];
  const merged = input.options ? mergeOptions(before, input.options as TripOptionInput[], { today: day, addedBy }) : { options: before, added: 0, updated: 0, kept: before.length };
  const cards = input.cards ? mergeCards(existing ? normalizeCards(existing.cards) : [], input.cards as TravelCardInput[], { addedBy }) : { cards: existing ? normalizeCards(existing.cards) : [], added: 0 };

  const ends = {
    origin: input.origin,
    destination: input.destination,
    originLat: input.originLat ?? (existing && key(existing.origin) === key(input.origin) ? existing.originLat : null),
    originLng: input.originLng ?? (existing && key(existing.origin) === key(input.origin) ? existing.originLng : null),
    destinationLat: input.destinationLat ?? (existing && key(existing.destination) === key(input.destination) ? existing.destinationLat : null),
    destinationLng: input.destinationLng ?? (existing && key(existing.destination) === key(input.destination) ? existing.destinationLng : null),
  };
  const located = await locate(ends, merged.options);
  const values = {
    title: existing && key(existing.title) === key(input.title) ? existing.title : input.title,
    kind: input.kind ?? existing?.kind ?? "OUTBOUND",
    ...ends,
    originLat: located.origin?.lat ?? null,
    originLng: located.origin?.lng ?? null,
    destinationLat: located.destination?.lat ?? null,
    destinationLng: located.destination?.lng ?? null,
    date: input.date === undefined ? (existing?.date ?? null) : input.date,
    returnDate: input.returnDate === undefined ? (existing?.returnDate ?? null) : input.returnDate,
    frequencyText: input.frequencyText === undefined ? (existing?.frequencyText ?? null) : input.frequencyText?.trim() || null,
    notes: input.notes === undefined ? (existing?.notes ?? null) : input.notes?.trim() || null,
    sources: input.sources ?? existing?.sources ?? [],
    options: located.options,
    cards: cards.cards,
    chosenOptionId: chosenIdOf(located.options),
    checkedAt: addedBy === "AI" && input.options?.length ? day : (existing?.checkedAt ?? null),
  };
  const prov = provenance && Object.keys(provenance).length ? Object.fromEntries(Object.entries(provenance).map(([k, v]) => [k.startsWith("trip.") ? k : `trip.${k}`, v])) : null;

  let row: MoveTrip;
  if (existing) {
    row = await write(existing, { ...values, ...(prov ? { provenance: { ...(existing.provenance ?? {}), ...prov } } : {}) }, t("updated", { title: values.title }), ctx);
  } else {
    const count = (await db.select({ id: moveTrips.id }).from(moveTrips).where(and(eq(moveTrips.moveId, moveId), isNull(moveTrips.deletedAt)))).length;
    [row] = await db
      .insert(moveTrips)
      .values({ ...values, moveId, position: count, provenance: prov ?? {} })
      .returning();
    await logAudit(db, { entityType: "move", entityId: moveId, action: "UPDATE", summary: t("created", { title: values.title }) }, ctx);
  }
  return { trip: tripView(row, move.country), created: !existing, added: merged.added, updated: merged.updated, kept: merged.kept, cardsAdded: cards.added };
}

/** Changes a trip's own fields (title, ends, dates…). New ends are placed on the map again. */
export async function updateTrip(id: string, raw: TripPatch, ctx: Ctx) {
  const patch = tripPatchSchema.parse(raw);
  const row = await loadTrip(id);
  const move = await loadMove(row.moveId);
  const values: Partial<typeof moveTrips.$inferInsert> = {};
  if (patch.title !== undefined) values.title = patch.title;
  if (patch.kind !== undefined) values.kind = patch.kind;
  if (patch.date !== undefined) values.date = patch.date ?? null;
  if (patch.returnDate !== undefined) values.returnDate = patch.returnDate ?? null;
  if (patch.frequencyText !== undefined) values.frequencyText = patch.frequencyText?.trim() || null;
  if (patch.notes !== undefined) values.notes = patch.notes?.trim() || null;
  if (patch.sources !== undefined) values.sources = patch.sources;
  for (const end of ["origin", "destination"] as const) {
    const text = patch[end];
    const latKey = `${end}Lat` as const;
    const lngKey = `${end}Lng` as const;
    if (text !== undefined && key(text) !== key(row[end])) {
      values[end] = text;
      const given = patch[latKey] != null && patch[lngKey] != null ? { lat: patch[latKey]!, lng: patch[lngKey]! } : await geocode(text);
      values[latKey] = given?.lat ?? null;
      values[lngKey] = given?.lng ?? null;
    } else if (patch[latKey] != null && patch[lngKey] != null) {
      values[latKey] = patch[latKey];
      values[lngKey] = patch[lngKey];
    }
  }
  const t = await serverT("server.services.trips");
  return tripView(await write(row, values, t("updated", { title: values.title ?? row.title }), ctx), move.country);
}

/** Removes a trip (kept in the database, hidden). */
export async function deleteTrip(id: string, ctx: Ctx) {
  const row = await loadTrip(id);
  const t = await serverT("server.services.trips");
  await write(row, { deletedAt: new Date() }, t("removed", { title: row.title }), ctx);
  return { deleted: true };
}

async function writeOptions(row: MoveTrip, options: TripOption[], summary: string, ctx: Ctx) {
  const located = await locate(row, options);
  const move = await loadMove(row.moveId);
  const next = await write(row, { options: located.options, chosenOptionId: chosenIdOf(located.options) }, summary, ctx);
  return tripView(next, move.country);
}

/** Adds an option by hand (or from the assistant, one at a time). */
export async function addTripOption(tripId: string, raw: TripOptionInput, ctx: Ctx) {
  const input = tripOptionInputSchema.parse(raw);
  const row = await loadTrip(tripId);
  const options = normalizeOptions(row.options);
  if (options.length >= MAX_TRIP_OPTIONS) throw badRequest(`At most ${MAX_TRIP_OPTIONS} options`);
  const option = newTripOption(input, await today(), ctx.actor === "USER" ? "USER" : "AI");
  const list = option.status === "CHOSEN" || option.status === "BOOKED" ? withChosen([...options, option], option.id) : [...options, option];
  const t = await serverT("server.services.trips");
  const trip = await writeOptions(row, list, t("optionAdded", { title: option.title, trip: row.title }), ctx);
  return { trip, option: trip.options.find((o) => o.id === option.id)! };
}

/**
 * Changes an option: its legs and figures, or where the user stands (CHOSEN = the one planned, BOOKED = ticket bought
 * with its reference and departure, EXCLUDED with the reason). Choosing one takes « chosen » off the others.
 */
export async function updateTripOption(tripId: string, optionId: string, raw: TripOptionPatch, ctx: Ctx) {
  const patch = tripOptionPatchSchema.parse(raw);
  const row = await loadTrip(tripId);
  const options = normalizeOptions(row.options);
  const index = options.findIndex((o) => o.id === optionId);
  if (index < 0) throw notFound("Trip option");
  const option = patchTripOption(options[index], patch);
  let list = options.map((o, i) => (i === index ? option : o));
  if (option.status === "CHOSEN" || option.status === "BOOKED") list = withChosen(list, option.id);
  const t = await serverT("server.services.trips");
  const summary = patch.status && patch.status !== options[index].status ? t("optionStatus", { title: option.title, status: t(`status.${option.status}`) }) : t("optionUpdated", { title: option.title });
  const trip = await writeOptions(row, list, summary, ctx);
  return { trip, option: trip.options[index] };
}

export async function removeTripOption(tripId: string, optionId: string, ctx: Ctx) {
  const row = await loadTrip(tripId);
  const options = normalizeOptions(row.options);
  const removed = options.find((o) => o.id === optionId);
  if (!removed) throw notFound("Trip option");
  const t = await serverT("server.services.trips");
  return writeOptions(
    row,
    options.filter((o) => o.id !== optionId),
    t("optionRemoved", { title: removed.title }),
    ctx,
  );
}

/** Adds a discount card or subscription, or changes one (by id). */
export async function saveTripCard(tripId: string, raw: TravelCardInput, ctx: Ctx) {
  const input = travelCardInputSchema.parse(raw);
  const row = await loadTrip(tripId);
  const move = await loadMove(row.moveId);
  const cards = normalizeCards(row.cards);
  const index = input.id ? cards.findIndex((c) => c.id === input.id) : -1;
  let next: TravelCard[];
  if (index >= 0) {
    next = cards.map((c, i) => (i === index ? patchTravelCard(c, input) : c));
  } else {
    if (cards.length >= MAX_TRIP_CARDS) throw badRequest(`At most ${MAX_TRIP_CARDS} cards`);
    next = [...cards, newTravelCard(input, ctx.actor === "USER" ? "USER" : "AI")];
  }
  const t = await serverT("server.services.trips");
  return tripView(await write(row, { cards: next }, t("cardSaved", { name: input.name }), ctx), move.country);
}

export async function removeTripCard(tripId: string, cardId: string, ctx: Ctx) {
  const row = await loadTrip(tripId);
  const move = await loadMove(row.moveId);
  const cards = normalizeCards(row.cards);
  const removed = cards.find((c) => c.id === cardId);
  if (!removed) throw notFound("Travel card");
  const t = await serverT("server.services.trips");
  return tripView(await write(row, { cards: cards.filter((c) => c.id !== cardId) }, t("cardRemoved", { name: removed.name }), ctx), move.country);
}

/** Changes the order of a move's trips. */
export async function moveTrip(id: string, direction: -1 | 1, ctx: Ctx) {
  const row = await loadTrip(id);
  const rows = await db
    .select()
    .from(moveTrips)
    .where(and(eq(moveTrips.moveId, row.moveId), isNull(moveTrips.deletedAt)))
    .orderBy(asc(moveTrips.position), asc(moveTrips.createdAt));
  const index = rows.findIndex((r) => r.id === id);
  const target = index + direction;
  if (target < 0 || target >= rows.length) return { moved: false };
  const order = [...rows];
  [order[index], order[target]] = [order[target], order[index]];
  for (const [i, r] of order.entries()) if (r.position !== i) await db.update(moveTrips).set({ position: i }).where(eq(moveTrips.id, r.id));
  void ctx;
  return { moved: true };
}

// ---------------------------------------------------------------------------
// Research (the active assistant reads the operators' sites)
// ---------------------------------------------------------------------------

const httpsUrl = (u: string | null | undefined) => (u && /^https:\/\/\S+$/i.test(u.trim()) ? u.trim() : null);

/** Research results turned into options and cards (non-https links dropped, legs without both ends dropped). Pure. */
export function tripFromResearch(data: TripResearch): { options: TripOptionInput[]; cards: TravelCardInput[] } {
  const options = data.options
    .map((o): TripOptionInput => ({
      title: o.title,
      summary: o.summary,
      legs: o.legs
        .filter((l) => l.from.trim() && l.to.trim())
        .map((l) => ({
          mode: l.mode,
          from: l.from,
          to: l.to,
          fromCountry: l.fromCountry && /^[A-Za-z]{2}$/.test(l.fromCountry) ? l.fromCountry : null,
          toCountry: l.toCountry && /^[A-Za-z]{2}$/.test(l.toCountry) ? l.toCountry : null,
          operator: l.operator,
          line: l.line,
          durationMin: l.durationMin !== null && l.durationMin >= 0 && l.durationMin <= 10_000 ? Math.round(l.durationMin) : null,
          priceMin: l.priceMin !== null && l.priceMin >= 0 && l.priceMin <= 100_000 ? Math.round(l.priceMin) : null,
          priceMax: l.priceMax !== null && l.priceMax >= 0 && l.priceMax <= 100_000 ? Math.round(l.priceMax) : null,
          currency: l.currency && /^[A-Za-z]{3}$/.test(l.currency) ? l.currency : null,
          priceNote: l.priceNote,
          frequency: l.frequency,
          bookingSite: l.bookingSite,
          bookingUrl: httpsUrl(l.bookingUrl),
        })),
      durationMin: o.durationMin !== null && o.durationMin >= 0 && o.durationMin <= 10_000 ? Math.round(o.durationMin) : null,
      priceMin: o.priceMin !== null && o.priceMin >= 0 && o.priceMin <= 100_000 ? Math.round(o.priceMin) : null,
      priceMax: o.priceMax !== null && o.priceMax >= 0 && o.priceMax <= 100_000 ? Math.round(o.priceMax) : null,
      currency: o.currency && /^[A-Za-z]{3}$/.test(o.currency) ? o.currency : null,
      changes: o.changes !== null && o.changes >= 0 && o.changes <= 10 ? Math.round(o.changes) : null,
      frequency: o.frequency,
      pros: o.pros.slice(0, 6),
      cons: o.cons.slice(0, 6),
      sources: o.sources.flatMap((s) => (httpsUrl(s.url) ? [{ label: s.label || httpsUrl(s.url)!, url: httpsUrl(s.url)! }] : [])),
    }))
    .filter((o) => o.legs && o.legs.length > 0)
    .slice(0, MAX_TRIP_OPTIONS);
  const cards = data.cards
    .map((c): TravelCardInput => ({
      name: c.name,
      operator: c.operator,
      country: c.country && /^[A-Za-z]{2}$/.test(c.country) ? c.country : null,
      price: c.price !== null && c.price >= 0 && c.price <= 100_000 ? Math.round(c.price) : null,
      currency: c.currency && /^[A-Za-z]{3}$/.test(c.currency) ? c.currency : null,
      validity: c.validity,
      benefit: c.benefit,
      eligibility: c.eligibility,
      url: httpsUrl(c.url),
      note: c.note,
    }))
    .slice(0, MAX_TRIP_CARDS);
  return { options, cards };
}

/**
 * The active assistant looks up every sensible way to make the trip on the operators' own sites (the user's trusted
 * « Transports » sources first), detours through another hub included, and the cards worth having. Merged with what
 * is there: the user's choices and bookings stay.
 */
export async function researchTrip(tripId: string, ctx: Ctx, options: { agent?: typeof generateStructured; timetables?: boolean } = {}) {
  const row = await loadTrip(tripId);
  const move = await loadMove(row.moveId);
  const settings = await getSettings();
  const view = tripView(row, move.country);
  const trusted = await bookingSitesFor(view);
  const situation = {
    trip: row.title,
    kind: row.kind,
    from: row.origin,
    to: row.destination,
    date: row.date,
    returnDate: row.returnDate,
    frequency: row.frequencyText,
    destinationCity: [move.city, move.country].filter(Boolean).join(", ") || null,
    cardsTheUserHas: view.cards.filter((c) => c.owned).map((c) => c.name),
    today: await today(),
  };
  const prompt = [
    `TRIP:\n${JSON.stringify(situation, null, 1)}`,
    trustedPromptBlock(trusted as TrustedSourceLike[], "official train and transport operators that sell tickets for this trip"),
    `ALREADY LISTED (keep their titles when you find them again):\n${optionLines(view.options).join("\n") || "(none)"}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const agent = options.agent ?? generateStructured;
  const { data } = await agent({ ...tripResearchTask, system: tripResearchSystemPrompt(await aiOutputLanguage(settings)), prompt, timeoutMs: 900_000, webTools: true });
  const found = tripFromResearch(data);
  const r = await upsertTrip(row.moveId, { tripId: row.id, title: row.title, origin: row.origin, destination: row.destination, kind: row.kind, options: found.options, cards: found.cards }, ctx);
  // Then the real departures of that day and the real lines, from the published timetables (best effort).
  let trip = r.trip;
  let timetables = 0;
  if (options.timetables !== false) {
    try {
      const { readTripTimetables } = await import("./timetables");
      const read = await readTripTimetables(row.id, {}, ctx, { budgetMs: 90_000 });
      if (read.enabled) {
        trip = read.trip;
        timetables = read.results.filter((x) => x.outcome === "FOUND" && x.kind === "TIMETABLE").length;
      }
    } catch {
      // The options are saved; the timetables can be read again from the tab.
    }
  }
  return { added: r.added, updated: r.updated, kept: r.kept, cardsAdded: r.cardsAdded, caveats: data.caveats, timetables, trip };
}

// ---------------------------------------------------------------------------
// Today and the calendar
// ---------------------------------------------------------------------------

export interface DatedTrip {
  trip: TripView;
  moveId: string;
  moveTitle: string;
}

/** Trips with a departure or return day between two days (deleted moves and trips apart). */
export async function datedTrips(from: string, to: string): Promise<DatedTrip[]> {
  const rows = await db
    .select({ trip: moveTrips, move: moves })
    .from(moveTrips)
    .innerJoin(moves, eq(moves.id, moveTrips.moveId))
    .where(
      and(
        isNull(moveTrips.deletedAt),
        isNull(moves.deletedAt),
        isNull(moves.archivedAt),
        or(and(gte(moveTrips.date, from), lte(moveTrips.date, to)), and(gte(moveTrips.returnDate, from), lte(moveTrips.returnDate, to))),
      ),
    );
  return rows.map(({ trip, move }) => ({ trip: tripView(trip, move.country), moveId: move.id, moveTitle: move.title }));
}

/** One line per trip for the assistant. */
export function tripForAssistant(trip: TripView) {
  return {
    id: trip.id,
    title: trip.title,
    kind: trip.kind,
    origin: trip.origin,
    destination: trip.destination,
    date: trip.date,
    returnDate: trip.returnDate,
    frequencyText: trip.frequencyText,
    checkedAt: trip.checkedAt,
    options: optionLines(trip.options),
    cheapest: trip.comparison.cheapestId,
    fastest: trip.comparison.fastestId,
    cards: trip.cards.map((c) => `${c.owned ? "[OWNED] " : ""}${c.name}${c.price !== null ? ` · ${c.price}${c.currency ? ` ${c.currency}` : ""}` : ""}${c.benefit ? ` · ${c.benefit}` : ""} (id ${c.id})`),
    notes: trip.notes,
  };
}
