/**
 * Booking a home, step by step (« Réservation » of a listing): prepared by the assistant from the listing page or
 * written by the user, then followed step by step. Single business layer for the Server Actions and the MCP tools;
 * the pure logic (schemas, merge, totals) is in src/lib/booking.ts.
 */
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { housingListings, moves, type HousingListing } from "@/server/db/schema";
import {
  bookingInputSchema,
  bookingProgress,
  bookingStepInputSchema,
  bookingStepPatchSchema,
  mergeBooking,
  newBookingStep,
  normalizeBooking,
  patchBookingStep,
  type BookingInput,
  type BookingStepInput,
  type BookingStepPatch,
  type ListingBooking,
} from "@/lib/booking";
import { todayISO } from "@/lib/dates";
import { badRequest, notFound, type Ctx } from "@/server/context";
import { serverT } from "@/server/i18n";
import { logAudit } from "./audit";
import { getSettings } from "./settings";
import { getListing, updateListing } from "./moves";

/** Most steps a plan keeps (a booking rarely has more than a dozen). */
export const MAX_BOOKING_STEPS = 20;

/** Listing statuses a sent booking request moves forward to « Candidature envoyée ». */
const BEFORE_APPLIED = new Set(["NEW", "SHORTLISTED", "CONTACTED", "REPLIED", "VISIT_PLANNED", "VISITED"]);

const requestSent = (booking: ListingBooking | null) => !!booking?.steps.some((s) => s.kind === "REQUEST" && (s.status === "WAITING" || s.status === "DONE"));

async function today() {
  return todayISO((await getSettings()).general.timezone);
}

async function moveCurrency(listing: HousingListing) {
  const [move] = await db.select({ currency: moves.currency }).from(moves).where(eq(moves.id, listing.moveId));
  return move?.currency ?? null;
}

/** The booking of a listing with where it stands (null when there is none yet). */
export async function getListingBooking(listingId: string) {
  const listing = await getListing(listingId);
  const booking = normalizeBooking(listing.booking);
  return { listing, booking, progress: bookingProgress(booking, await today(), await moveCurrency(listing)) };
}

async function write(listing: HousingListing, booking: ListingBooking | null, notes: string[], ctx: Ctx, provenance?: Record<string, unknown>) {
  const history = [...listing.history, ...notes.map((text) => ({ at: new Date().toISOString(), actor: ctx.actor, text }))].slice(-100);
  const values: Partial<typeof housingListings.$inferInsert> = { booking, history };
  if (provenance && Object.keys(provenance).length) values.provenance = { ...(listing.provenance ?? {}), ...provenance };
  const [row] = await db.update(housingListings).set(values).where(eq(housingListings.id, listing.id)).returning();
  await logAudit(db, { entityType: "listing", entityId: listing.id, action: "UPDATE", summary: `${row.title} (booking)` }, ctx);
  return row;
}

/**
 * Writes the booking plan of a listing from a reading of its page (or the user's plan): merged with what the user
 * already did (mergeBooking). `provenance`: per field or step, EXTRACTED with a quote or INFERRED; stored with the
 * listing's provenance under `booking.*`.
 */
export async function setListingBooking(listingId: string, raw: BookingInput & { provenance?: Record<string, unknown> }, ctx: Ctx) {
  const { provenance, ...rest } = raw;
  const input = bookingInputSchema.parse(rest);
  const listing = await getListing(listingId);
  const before = normalizeBooking(listing.booking);
  const day = await today();
  const merged = mergeBooking(before, input, { today: day, addedBy: ctx.actor === "USER" ? "USER" : "AI" });
  if (merged.booking.steps.length > MAX_BOOKING_STEPS) throw badRequest(`At most ${MAX_BOOKING_STEPS} steps`);
  const t = await serverT("server.services.moves");
  const who = ctx.actor === "CLAUDE" ? "Claude" : (await serverT("labels"))(`actor.${ctx.actor}`);
  const note = before
    ? t("bookingUpdated", { count: merged.booking.steps.length })
    : ctx.actor === "USER"
      ? t("bookingPrepared", { count: merged.booking.steps.length })
      : t("bookingPreparedBy", { who, count: merged.booking.steps.length });
  const prov = provenance ? Object.fromEntries(Object.entries(provenance).map(([k, v]) => [k.startsWith("booking.") ? k : `booking.${k}`, v])) : undefined;
  let row = await write(listing, merged.booking, [note], ctx, prov);
  // The plan says the request is already sent (the user booked before asking): same as following the step.
  if (requestSent(merged.booking) && !requestSent(before) && BEFORE_APPLIED.has(row.status)) row = await updateListing(row.id, { status: "APPLIED" }, ctx);
  return { listing: row, booking: merged.booking, progress: bookingProgress(merged.booking, day, await moveCurrency(row)), added: merged.added, updated: merged.updated, kept: merged.kept };
}

async function load(listingId: string) {
  const listing = await getListing(listingId);
  const booking = normalizeBooking(listing.booking);
  return { listing, booking };
}

function findStep(booking: ListingBooking | null, stepId: string) {
  const index = booking?.steps.findIndex((s) => s.id === stepId) ?? -1;
  if (!booking || index < 0) throw notFound("Booking step");
  return index;
}

/**
 * Changes one step (status, amount, date, notes…). A booking request that is sent (waiting for an answer) or
 * accepted moves the listing to « Candidature envoyée » when it was not that far yet.
 */
export async function updateBookingStep(listingId: string, stepId: string, raw: BookingStepPatch, ctx: Ctx) {
  const patch = bookingStepPatchSchema.parse(raw);
  const { listing, booking } = await load(listingId);
  const index = findStep(booking, stepId);
  const before = booking!.steps[index];
  const day = await today();
  const step = patchBookingStep(before, patch, day);
  const steps = booking!.steps.map((s, i) => (i === index ? step : s));
  const next: ListingBooking = { ...booking!, steps, updatedAt: new Date().toISOString() };
  const notes: string[] = [];
  if (step.status !== before.status) {
    const t = await serverT("server.services.moves");
    notes.push(t("bookingStepStatus", { title: step.title, status: t(`bookingStatus.${step.status}`) }));
  }
  let row = await write(listing, next, notes, ctx);
  if (step.kind === "REQUEST" && (step.status === "WAITING" || step.status === "DONE") && BEFORE_APPLIED.has(row.status)) {
    row = await updateListing(row.id, { status: "APPLIED" }, ctx);
  }
  return { listing: row, step, booking: next, progress: bookingProgress(next, day, await moveCurrency(row)) };
}

/** Adds a step by hand (at the end, or after `afterStepId`). Starts a plan when the listing has none. */
export async function addBookingStep(listingId: string, raw: BookingStepInput, ctx: Ctx, options: { afterStepId?: string | null } = {}) {
  const input = bookingStepInputSchema.parse(raw);
  const { listing, booking } = await load(listingId);
  if ((booking?.steps.length ?? 0) >= MAX_BOOKING_STEPS) throw badRequest(`At most ${MAX_BOOKING_STEPS} steps`);
  const day = await today();
  const step = newBookingStep(input, day, ctx.actor === "USER" ? "USER" : "AI");
  const steps = [...(booking?.steps ?? [])];
  const after = options.afterStepId ? steps.findIndex((s) => s.id === options.afterStepId) : -1;
  steps.splice(after >= 0 ? after + 1 : steps.length, 0, step);
  const next: ListingBooking = booking
    ? { ...booking, steps, updatedAt: new Date().toISOString() }
    : { channel: null, url: null, summary: null, cancellation: null, freeCancellationUntil: null, steps, checkedAt: null, updatedAt: new Date().toISOString() };
  const t = await serverT("server.services.moves");
  const row = await write(listing, next, [t("bookingStepAdded", { title: step.title })], ctx);
  return { listing: row, step, booking: next };
}

export async function removeBookingStep(listingId: string, stepId: string, ctx: Ctx) {
  const { listing, booking } = await load(listingId);
  const index = findStep(booking, stepId);
  const removed = booking!.steps[index];
  const steps = booking!.steps.filter((s) => s.id !== stepId);
  const next = steps.length ? { ...booking!, steps, updatedAt: new Date().toISOString() } : null;
  const t = await serverT("server.services.moves");
  const row = await write(listing, next, [t("bookingStepRemoved", { title: removed.title })], ctx);
  return { listing: row, booking: next };
}

export async function moveBookingStep(listingId: string, stepId: string, direction: -1 | 1, ctx: Ctx) {
  const { listing, booking } = await load(listingId);
  const index = findStep(booking, stepId);
  const target = index + direction;
  if (target < 0 || target >= booking!.steps.length) return { listing, booking };
  const steps = [...booking!.steps];
  [steps[index], steps[target]] = [steps[target], steps[index]];
  const next = { ...booking!, steps, updatedAt: new Date().toISOString() };
  return { listing: await write(listing, next, [], ctx), booking: next };
}

/** Changes the plan's own fields (how it is booked, cancellation). */
export async function updateBookingInfo(
  listingId: string,
  raw: Partial<Pick<BookingInput, "channel" | "url" | "summary" | "cancellation" | "freeCancellationUntil">>,
  ctx: Ctx,
) {
  const patch = bookingInputSchema.omit({ steps: true }).partial().parse(raw);
  const { listing, booking } = await load(listingId);
  if (!booking) throw notFound("Booking");
  const next: ListingBooking = { ...booking, updatedAt: new Date().toISOString() };
  for (const key of ["channel", "url", "summary", "cancellation", "freeCancellationUntil"] as const) {
    if (patch[key] !== undefined) next[key] = (patch[key] as string | null) || null;
  }
  return { listing: await write(listing, next, [], ctx), booking: next };
}

/** Removes the whole plan (the listing itself stays). */
export async function clearListingBooking(listingId: string, ctx: Ctx) {
  const { listing, booking } = await load(listingId);
  if (!booking) return { listing };
  const t = await serverT("server.services.moves");
  return { listing: await write(listing, null, [t("bookingCleared")], ctx) };
}
