/**
 * Booking a home (« Réservation »): the steps of one listing, from the request to the move-out, with what is paid,
 * to whom and when. Each platform works its own way (a request then a card payment, a lease to sign, a deposit
 * by bank transfer…), so the plan is written per listing, by the assistant from the listing page or by the user.
 * Pure and client-safe: schemas, merge of a new reading with the user's progress, totals. Tested in
 * tests/booking.test.ts. Stored as JSON on the listing (housing_listings.booking).
 */
import { z } from "zod";
import { isISODate } from "./dates";
import { normalizeText } from "./text";
import { PROCEDURE_STATUSES, isResolved, type ProcedureStatus } from "./procedures";

/** What a step is about: decides its icon and whether its amount counts in « à payer avant d'arriver ». */
export const BOOKING_STEP_KINDS = ["REQUEST", "PAYMENT", "DEPOSIT", "CALL", "DOCUMENTS", "SIGNATURE", "MOVE_IN", "RENT", "MOVE_OUT", "OTHER"] as const;
export type BookingStepKind = (typeof BOOKING_STEP_KINDS)[number];

/** Who receives the money of a step. */
export const BOOKING_PAYEES = ["PLATFORM", "LANDLORD", "AGENCY", "OTHER"] as const;
export type BookingPayee = (typeof BOOKING_PAYEES)[number];

/** Same values as the steps of a procedure (WAITING = sent, waiting for an answer). */
export const BOOKING_STATUSES = PROCEDURE_STATUSES;
export type BookingStatus = ProcedureStatus;

export interface BookingStep {
  id: string;
  title: string;
  detail: string | null;
  kind: BookingStepKind;
  status: BookingStatus;
  /** Whole currency units. For a RENT step: each month. */
  amount: number | null;
  /** ISO 4217; null = the currency of the move. */
  currency: string | null;
  payee: BookingPayee | null;
  dueDate: string | null;
  /** When there is no date: « à l'acceptation », « avant l'entrée ». */
  dueText: string | null;
  url: string | null;
  /** Short verbatim quote from the source the step comes from. */
  quote: string | null;
  notes: string | null;
  /** Day the step started waiting for an answer. */
  waitingSince: string | null;
  /** Day it was marked done. */
  doneAt: string | null;
  /** Prepared by the assistant from the listing, or added by hand. */
  addedBy: "AI" | "USER";
}

export interface ListingBooking {
  /** How it is booked: « Coliving.com », « Directement avec le propriétaire »… */
  channel: string | null;
  /** Page where the booking is made. */
  url: string | null;
  summary: string | null;
  /** The cancellation policy, as the source words it. */
  cancellation: string | null;
  /** Last day a cancellation is free, when the source gives one (or it can be dated). */
  freeCancellationUntil: string | null;
  steps: BookingStep[];
  /** Day the plan was last read from the source. */
  checkedAt: string | null;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Schemas (shared by the service, the Server Actions and the MCP tools)
// ---------------------------------------------------------------------------

const isoDate = z.string().refine(isISODate, "Expected YYYY-MM-DD");
const text = (max: number) => z.string().trim().max(max).nullish();
const link = z.string().trim().url().max(2000).refine((u) => /^https?:\/\//i.test(u), "Expected an http(s) link");

export const bookingStepInputSchema = z.object({
  id: z.string().max(80).optional().describe("Id of a step already in the plan (keeps its status and notes)"),
  title: z.string().trim().min(1).max(200),
  detail: text(1000).describe("What happens, in plain words, and what to do"),
  kind: z.enum(BOOKING_STEP_KINDS).optional(),
  status: z.enum(BOOKING_STATUSES).optional(),
  amount: z.number().int().min(0).max(1_000_000).nullish().describe("Whole currency units, as the source states it; RENT: per month"),
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/).nullish(),
  payee: z.enum(BOOKING_PAYEES).nullish(),
  dueDate: isoDate.nullish().describe("Only a date the source gives (or the user)"),
  dueText: text(120).describe("When, without a date: « after the host accepts », « before move-in »"),
  url: link.nullish(),
  quote: text(300).describe("Short verbatim quote from the source"),
  notes: text(2000),
});
export type BookingStepInput = z.input<typeof bookingStepInputSchema>;

export const bookingStepPatchSchema = bookingStepInputSchema.omit({ id: true }).partial();
export type BookingStepPatch = z.input<typeof bookingStepPatchSchema>;

export const bookingInputSchema = z.object({
  channel: text(120).describe("How it is booked: the platform name, or « Direct with the landlord »"),
  url: link.nullish().describe("Page where the booking is made"),
  summary: text(1000),
  cancellation: text(1000).describe("The cancellation policy, quoted or closely paraphrased"),
  freeCancellationUntil: isoDate.nullish().describe("Last day to cancel for free, only when the source dates it"),
  steps: z.array(bookingStepInputSchema).min(1).max(20),
});
export type BookingInput = z.input<typeof bookingInputSchema>;

// ---------------------------------------------------------------------------
// Reading and writing
// ---------------------------------------------------------------------------

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);

const str = (v: unknown, max = 2000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => ((list as readonly unknown[]).includes(v) ? (v as T) : fallback);

/** A booking as stored, read defensively (older or hand-edited rows): null when there is none. */
export function normalizeBooking(raw: unknown): ListingBooking | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  const steps = (Array.isArray(b.steps) ? b.steps : [])
    .filter((s): s is Record<string, unknown> => !!s && typeof s === "object" && !!str((s as Record<string, unknown>).title))
    .map(
      (s): BookingStep => ({
        id: str(s.id, 80) ?? newId(),
        title: str(s.title, 200)!,
        detail: str(s.detail, 1000),
        kind: oneOf(s.kind, BOOKING_STEP_KINDS, "OTHER"),
        status: oneOf(s.status, BOOKING_STATUSES, "TODO"),
        amount: typeof s.amount === "number" && Number.isFinite(s.amount) ? Math.round(s.amount) : null,
        currency: str(s.currency, 3)?.toUpperCase() ?? null,
        payee: (BOOKING_PAYEES as readonly unknown[]).includes(s.payee) ? (s.payee as BookingPayee) : null,
        dueDate: typeof s.dueDate === "string" && isISODate(s.dueDate) ? s.dueDate : null,
        dueText: str(s.dueText, 120),
        url: str(s.url),
        quote: str(s.quote, 300),
        notes: str(s.notes),
        waitingSince: typeof s.waitingSince === "string" && isISODate(s.waitingSince) ? s.waitingSince : null,
        doneAt: typeof s.doneAt === "string" && isISODate(s.doneAt) ? s.doneAt : null,
        addedBy: s.addedBy === "USER" ? "USER" : "AI",
      }),
    );
  if (!steps.length) return null;
  return {
    channel: str(b.channel, 120),
    url: str(b.url),
    summary: str(b.summary, 1000),
    cancellation: str(b.cancellation, 1000),
    freeCancellationUntil: typeof b.freeCancellationUntil === "string" && isISODate(b.freeCancellationUntil) ? b.freeCancellationUntil : null,
    steps,
    checkedAt: typeof b.checkedAt === "string" && isISODate(b.checkedAt) ? b.checkedAt : null,
    updatedAt: typeof b.updatedAt === "string" ? b.updatedAt : new Date(0).toISOString(),
  };
}

/** A step moved to another status: the waiting day is kept while it waits, the done day while it is done. */
export function withStepStatus(step: BookingStep, next: BookingStatus, today: string): BookingStep {
  return {
    ...step,
    status: next,
    waitingSince: next === "WAITING" ? (step.status === "WAITING" && step.waitingSince ? step.waitingSince : today) : null,
    doneAt: next === "DONE" ? (step.status === "DONE" && step.doneAt ? step.doneAt : today) : null,
  };
}

type StepFields = Partial<Omit<BookingStepInput, "id" | "status">>;

/** The fields given (undefined = unchanged, null = cleared), with the defaults of a new step. */
function applyFields(base: BookingStep, input: StepFields): BookingStep {
  const out = { ...base };
  const set = <K extends keyof StepFields & keyof BookingStep>(key: K, value: BookingStep[K] | undefined) => {
    if (value !== undefined) out[key] = value;
  };
  set("title", input.title?.trim() || undefined);
  set("detail", input.detail === undefined ? undefined : (input.detail?.trim() || null));
  set("kind", input.kind);
  set("amount", input.amount === undefined ? undefined : (input.amount ?? null));
  set("currency", input.currency === undefined ? undefined : (input.currency?.toUpperCase() ?? null));
  set("payee", input.payee === undefined ? undefined : (input.payee ?? null));
  set("dueDate", input.dueDate === undefined ? undefined : (input.dueDate ?? null));
  set("dueText", input.dueText === undefined ? undefined : (input.dueText?.trim() || null));
  set("url", input.url === undefined ? undefined : (input.url ?? null));
  set("quote", input.quote === undefined ? undefined : (input.quote?.trim() || null));
  set("notes", input.notes === undefined ? undefined : (input.notes?.trim() || null));
  return out;
}

/** A new step from an input (a reading of the listing, or the user). */
export function newBookingStep(input: BookingStepInput, today: string, addedBy: "AI" | "USER", id: () => string = newId): BookingStep {
  const blank: BookingStep = {
    id: id(),
    title: input.title.trim(),
    detail: null,
    kind: "OTHER",
    status: "TODO",
    amount: null,
    currency: null,
    payee: null,
    dueDate: null,
    dueText: null,
    url: null,
    quote: null,
    notes: null,
    waitingSince: null,
    doneAt: null,
    addedBy,
  };
  const step = applyFields(blank, input);
  return input.status && input.status !== "TODO" ? withStepStatus(step, input.status, today) : step;
}

/** A step changed (by the user, or the assistant when the user said so). */
export function patchBookingStep(step: BookingStep, patch: BookingStepPatch, today: string): BookingStep {
  const next = applyFields(step, patch);
  return patch.status && patch.status !== step.status ? withStepStatus(next, patch.status, today) : next;
}

const sameTitle = (a: string, b: string) => normalizeText(a) === normalizeText(b);

/**
 * A new reading of the booking (the assistant read the listing again, or the plan changed) merged with what the
 * user already did: a step found again (same id, else same title) keeps its status, notes and dates unless the
 * reading says otherwise; the steps the user added by hand, or already started, stay even when the new reading
 * does not mention them (at the end). The plan's own fields follow the reading when it gives them. Pure.
 */
export function mergeBooking(
  before: ListingBooking | null,
  raw: BookingInput,
  options: { today: string; now?: string; addedBy?: "AI" | "USER"; id?: () => string },
): { booking: ListingBooking; added: number; updated: number; kept: number } {
  const input = bookingInputSchema.parse(raw);
  const addedBy = options.addedBy ?? "AI";
  const previous = before?.steps ?? [];
  const used = new Set<string>();
  let added = 0;
  let updated = 0;
  const steps = input.steps.map((s) => {
    const match = (s.id && previous.find((p) => p.id === s.id && !used.has(p.id))) || previous.find((p) => !used.has(p.id) && sameTitle(p.title, s.title));
    if (!match) {
      added++;
      return newBookingStep(s, options.today, addedBy, options.id);
    }
    used.add(match.id);
    updated++;
    const { status, ...fields } = s;
    const next = applyFields(match, fields); // the id is not a field: the step keeps the one it had
    return status && status !== match.status ? withStepStatus(next, status, options.today) : next;
  });
  const keptSteps = previous.filter((p) => !used.has(p.id) && (p.addedBy === "USER" || p.status !== "TODO"));
  const pick = <K extends "channel" | "url" | "summary" | "cancellation" | "freeCancellationUntil">(key: K): string | null =>
    input[key] === undefined ? (before?.[key] ?? null) : ((input[key] as string | null | undefined) ?? null);
  return {
    booking: {
      channel: pick("channel"),
      url: pick("url"),
      summary: pick("summary"),
      cancellation: pick("cancellation"),
      freeCancellationUntil: pick("freeCancellationUntil"),
      steps: [...steps, ...keptSteps],
      checkedAt: addedBy === "AI" ? options.today : (before?.checkedAt ?? null),
      updatedAt: options.now ?? new Date().toISOString(),
    },
    added,
    updated,
    kept: keptSteps.length,
  };
}

// ---------------------------------------------------------------------------
// Where it stands
// ---------------------------------------------------------------------------

export interface BookingProgress {
  total: number;
  done: number;
  /** First step left (null when everything is done). */
  current: BookingStep | null;
  currentIndex: number;
  /** Paid before moving in (the steps before « Emménagement », rent excluded), in the move's currency. */
  upfront: number;
  /** Part of it already paid (steps done). */
  paid: number;
  leftToPay: number;
  /** Deposits: given back at the end, minus damages. */
  refundable: number;
  /** Next amount to pay that is not done yet. */
  nextPayment: BookingStep | null;
  /** Free cancellation still possible: days left (0 = last day), null when unknown or past. */
  freeCancellationDays: number | null;
  cancellationPassed: boolean;
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Amount of a step in the move's currency (other currencies are not added up). */
const amountIn = (step: BookingStep, currency: string | null) => (step.amount !== null && (!step.currency || !currency || step.currency === currency.toUpperCase()) ? step.amount : 0);

/** Steps whose money is paid before moving in: before the move-in step when there is one, rent and move-out apart. */
export function upfrontSteps(steps: BookingStep[]): BookingStep[] {
  const moveIn = steps.findIndex((s) => s.kind === "MOVE_IN");
  const before = moveIn >= 0 ? steps.slice(0, moveIn) : steps;
  return before.filter((s) => s.kind !== "RENT" && s.kind !== "MOVE_OUT" && s.status !== "NOT_NEEDED" && s.amount !== null);
}

export function bookingProgress(booking: ListingBooking | null, today: string, currency: string | null = null): BookingProgress | null {
  if (!booking || !booking.steps.length) return null;
  const steps = booking.steps;
  const currentIndex = steps.findIndex((s) => !isResolved(s.status));
  const upfront = upfrontSteps(steps);
  const total = upfront.reduce((sum, s) => sum + amountIn(s, currency), 0);
  const paid = upfront.filter((s) => s.status === "DONE").reduce((sum, s) => sum + amountIn(s, currency), 0);
  const refundable = steps.filter((s) => s.kind === "DEPOSIT" && s.status !== "NOT_NEEDED").reduce((sum, s) => sum + amountIn(s, currency), 0);
  const until = booking.freeCancellationUntil;
  const days = until ? daysBetween(today, until) : null;
  return {
    total: steps.length,
    done: steps.filter((s) => isResolved(s.status)).length,
    current: currentIndex >= 0 ? steps[currentIndex] : null,
    currentIndex,
    upfront: total,
    paid,
    leftToPay: Math.max(0, total - paid),
    refundable,
    nextPayment: steps.find((s) => s.amount !== null && s.kind !== "MOVE_OUT" && !isResolved(s.status)) ?? null,
    freeCancellationDays: days !== null && days >= 0 ? days : null,
    cancellationPassed: days !== null && days < 0,
  };
}

/** Open steps with a date (payments, signature…), for Today and the calendar. */
export function datedBookingSteps(booking: ListingBooking | null): BookingStep[] {
  return (booking?.steps ?? []).filter((s) => s.dueDate && !isResolved(s.status));
}

/** Short reading of the plan for the assistant (one line per step). */
export function bookingLines(booking: ListingBooking | null): string[] {
  return (booking?.steps ?? []).map((s, i) =>
    [
      `${i + 1}. [${s.status}] ${s.title}`,
      s.amount !== null ? `${s.amount}${s.currency ? ` ${s.currency}` : ""}${s.kind === "RENT" ? "/month" : ""}` : null,
      s.payee ? `to ${s.payee}` : null,
      s.dueDate ?? s.dueText,
      `(id ${s.id})`,
    ]
      .filter(Boolean)
      .join(" · "),
  );
}
