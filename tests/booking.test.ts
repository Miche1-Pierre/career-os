import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, useTempStorage } from "./helpers/db";
import { CLAUDE, USER } from "@/server/context";
import {
  bookingInputSchema,
  bookingLines,
  bookingProgress,
  bookingStepPatchSchema,
  datedBookingSteps,
  mergeBooking,
  newBookingStep,
  normalizeBooking,
  patchBookingStep,
  upfrontSteps,
  withStepStatus,
  type BookingInput,
} from "@/lib/booking";
import { addDays, todayISO } from "@/lib/dates";
import { EXPORT_SCHEMA_VERSION } from "@/lib/constants";
import { createMove, getListing, listListingLines, upsertListing } from "@/server/services/moves";
import {
  addBookingStep,
  clearListingBooking,
  getListingBooking,
  moveBookingStep,
  removeBookingStep,
  setListingBooking,
  updateBookingInfo,
  updateBookingStep,
} from "@/server/services/listing-booking";
import { getToday } from "@/server/services/today";
import { getCalendarEvents } from "@/server/services/calendar";
import { exportAll, importAll, parseExport } from "@/server/services/data-transfer";
import { handleMcpPayload } from "@/server/mcp/server";

const today = todayISO("Europe/Paris");

/** A coliving booked on a platform: request, first payment on acceptance, a call, the rest, the deposit to the owner. */
function colivingPlan(): BookingInput {
  return {
    channel: "Coliving.com",
    url: "https://example.org/coliving/room-4",
    cancellation: "Full refund up to 30 days before move-in, minus the service fee.",
    freeCancellationUntil: addDays(today, 3),
    steps: [
      { title: "Send the booking request", kind: "REQUEST", detail: "Fill in the dates and a short message.", quote: "Send a request to book" },
      { title: "First payment on acceptance", kind: "PAYMENT", amount: 376, currency: "EUR", payee: "PLATFORM", dueText: "when the host accepts" },
      { title: "Call with the host", kind: "CALL" },
      { title: "Second payment", kind: "PAYMENT", amount: 375, currency: "EUR", payee: "PLATFORM", dueDate: addDays(today, 5) },
      { title: "Security deposit", kind: "DEPOSIT", amount: 1501, currency: "EUR", payee: "LANDLORD", dueText: "before move-in" },
      { title: "Move-in", kind: "MOVE_IN", dueDate: addDays(today, 30) },
      { title: "Monthly rent", kind: "RENT", amount: 750, currency: "EUR", payee: "LANDLORD" },
      { title: "Move-out", kind: "MOVE_OUT" },
    ],
  };
}

describe("booking steps (pure)", () => {
  it("validates the plan: real dates, no negative amounts, 1 to 20 steps, http links only", () => {
    expect(bookingInputSchema.safeParse(colivingPlan()).success).toBe(true);
    const step = { title: "Pay" };
    expect(bookingInputSchema.safeParse({ steps: [] }).success).toBe(false);
    expect(bookingInputSchema.safeParse({ steps: Array.from({ length: 21 }, (_, i) => ({ title: `Step ${i}` })) }).success).toBe(false);
    expect(bookingInputSchema.safeParse({ steps: [{ ...step, amount: -5 }] }).success).toBe(false);
    expect(bookingInputSchema.safeParse({ steps: [{ ...step, amount: 12.5 }] }).success).toBe(false);
    expect(bookingInputSchema.safeParse({ steps: [{ ...step, dueDate: "02/01/2027" }] }).success).toBe(false);
    expect(bookingInputSchema.safeParse({ steps: [{ ...step, url: "javascript:alert(1)" }] }).success).toBe(false);
    expect(bookingInputSchema.safeParse({ steps: [{ ...step, kind: "BRIBE" }] }).success).toBe(false);
    expect(bookingInputSchema.safeParse({ freeCancellationUntil: "2027-02-30", steps: [step] }).success).toBe(false);
    expect(bookingStepPatchSchema.safeParse({ status: "WAITING" }).success).toBe(true);
    expect(bookingStepPatchSchema.safeParse({ status: "PAID" }).success).toBe(false);
  });

  it("reads stored plans defensively", () => {
    expect(normalizeBooking(null)).toBeNull();
    expect(normalizeBooking("nope")).toBeNull();
    expect(normalizeBooking({ steps: [] })).toBeNull();
    const b = normalizeBooking({
      channel: "  Direct  ",
      freeCancellationUntil: "soon",
      steps: [{ title: "" }, null, { id: "a", title: "Pay", kind: "WIRE", status: "PAID", amount: 12.6, currency: "eur", payee: "BANK", dueDate: "2027-13-01", addedBy: "USER" }],
    })!;
    expect(b.channel).toBe("Direct");
    expect(b.freeCancellationUntil).toBeNull();
    expect(b.steps).toHaveLength(1);
    expect(b.steps[0]).toMatchObject({ id: "a", kind: "OTHER", status: "TODO", amount: 13, currency: "EUR", payee: null, dueDate: null, addedBy: "USER" });
  });

  it("keeps the waiting day while a step waits and the done day while it is done", () => {
    const step = newBookingStep({ title: "Request", kind: "REQUEST" }, "2027-01-01", "AI", () => "r");
    const waiting = withStepStatus(step, "WAITING", "2027-01-02");
    expect(waiting).toMatchObject({ status: "WAITING", waitingSince: "2027-01-02", doneAt: null });
    expect(withStepStatus(waiting, "WAITING", "2027-01-05").waitingSince).toBe("2027-01-02");
    const done = withStepStatus(waiting, "DONE", "2027-01-06");
    expect(done).toMatchObject({ status: "DONE", waitingSince: null, doneAt: "2027-01-06" });
    expect(patchBookingStep(done, { notes: "Receipt in my mail" }, "2027-01-09")).toMatchObject({ doneAt: "2027-01-06", notes: "Receipt in my mail" });
    expect(newBookingStep({ title: "Paid already", status: "DONE" }, "2027-01-01", "USER", () => "p")).toMatchObject({ status: "DONE", doneAt: "2027-01-01", addedBy: "USER" });
  });

  it("merges a new reading with what the user already did", () => {
    let n = 0;
    const id = () => `s${++n}`;
    const first = mergeBooking(null, colivingPlan(), { today: "2027-01-01", id });
    expect(first).toMatchObject({ added: 8, updated: 0, kept: 0 });
    expect(first.booking.checkedAt).toBe("2027-01-01");
    // The user sent the request and added a step of their own.
    const steps = first.booking.steps.map((s) => (s.kind === "REQUEST" ? withStepStatus(s, "WAITING", "2027-01-02") : s));
    steps.push(newBookingStep({ title: "Ask for the inventory", kind: "DOCUMENTS" }, "2027-01-02", "USER", () => "mine"));
    const before = { ...first.booking, steps };

    // A later reading: titles written differently, a new amount, the call is gone, cancellation unchanged (omitted).
    const plan = colivingPlan();
    const again = mergeBooking(
      before,
      {
        channel: plan.channel,
        steps: plan.steps
          .filter((s) => s.kind !== "CALL")
          .map((s) => (s.kind === "REQUEST" ? { ...s, title: "SEND the booking request " } : s.kind === "DEPOSIT" ? { ...s, amount: 1500 } : s)),
      },
      { today: "2027-01-03", id },
    );
    expect(again).toMatchObject({ added: 0, updated: 7, kept: 1 });
    const out = again.booking.steps;
    expect(out[0]).toMatchObject({ id: "s1", status: "WAITING", waitingSince: "2027-01-02", title: "SEND the booking request" });
    expect(out.find((s) => s.kind === "DEPOSIT")).toMatchObject({ amount: 1500 });
    expect(out.some((s) => s.kind === "CALL")).toBe(false);
    expect(out.at(-1)).toMatchObject({ id: "mine", addedBy: "USER" });
    expect(again.booking.cancellation).toBe(plan.cancellation);
    expect(again.booking.freeCancellationUntil).toBe(plan.freeCancellationUntil);
  });

  it("adds up what is paid before moving in, the deposit apart, and the cancellation deadline", () => {
    const { booking } = mergeBooking(null, colivingPlan(), { today });
    booking.steps[1] = withStepStatus(booking.steps[1], "DONE", today);
    expect(upfrontSteps(booking.steps).map((s) => s.amount)).toEqual([376, 375, 1501]);
    const p = bookingProgress(booking, today, "EUR")!;
    expect(p).toMatchObject({ total: 8, done: 1, currentIndex: 0, upfront: 2252, paid: 376, leftToPay: 1876, refundable: 1501, freeCancellationDays: 3, cancellationPassed: false });
    expect(p.nextPayment?.amount).toBe(375);
    expect(bookingProgress({ ...booking, freeCancellationUntil: addDays(today, -1) }, today)).toMatchObject({ freeCancellationDays: null, cancellationPassed: true });
    // Another currency is not added to the total; a step not needed is left out.
    const mixed = { ...booking, steps: booking.steps.map((s, i) => (i === 3 ? { ...s, currency: "USD" } : i === 4 ? { ...s, status: "NOT_NEEDED" as const } : s)) };
    expect(bookingProgress(mixed, today, "EUR")).toMatchObject({ upfront: 376, refundable: 0 });
    expect(bookingProgress(null, today)).toBeNull();
    expect(datedBookingSteps(booking).map((s) => s.title)).toEqual(["Second payment", "Move-in"]);
    const lines = bookingLines(booking);
    expect(lines[1]).toMatch(/^2\. \[DONE\] First payment on acceptance · 376 EUR · to PLATFORM · when the host accepts · \(id .+\)$/);
    expect(lines[6]).toContain("750 EUR/month");
  });
});

describe("booking steps (database)", () => {
  let moveId: string;
  let listingId: string;

  beforeAll(async () => {
    useTempStorage();
    await createTestDb();
    moveId = (await createMove({ title: "Stage · Lyon", city: "Lyon", country: "France", currency: "EUR", arrivalDate: addDays(today, 30) }, USER)).id;
    listingId = (await upsertListing({ moveId, title: "Chambre 4", url: "https://example.org/coliving/room-4", rent: 750 }, USER)).listing.id;
  });

  it("writes the plan with its provenance and a line in the history", async () => {
    const r = await setListingBooking(
      listingId,
      { ...colivingPlan(), provenance: { cancellation: { source: "EXTRACTED", confidence: 0.9, evidence: "Full refund up to 30 days" }, "booking.steps.1.amount": { source: "EXTRACTED", evidence: "376 €" } } },
      CLAUDE,
    );
    expect(r).toMatchObject({ added: 8, updated: 0, kept: 0 });
    expect(r.progress).toMatchObject({ upfront: 2252, refundable: 1501, freeCancellationDays: 3 });
    const l = await getListing(listingId);
    expect(l.booking?.steps).toHaveLength(8);
    expect(l.booking?.checkedAt).toBe(today);
    expect(Object.keys(l.provenance ?? {})).toEqual(expect.arrayContaining(["booking.cancellation", "booking.steps.1.amount"]));
    expect(l.history.at(-1)?.text).toMatch(/Claude/);
    expect((await listListingLines(moveId)).listings.find((x) => x.id === listingId)?.booking).toEqual({ done: 0, total: 8 });
  });

  it("follows the steps: a sent request moves the listing forward", async () => {
    const { booking } = await getListingBooking(listingId);
    const request = booking!.steps[0];
    const r = await updateBookingStep(listingId, request.id, { status: "WAITING" }, USER);
    expect(r.step).toMatchObject({ status: "WAITING", waitingSince: today });
    expect(r.listing.status).toBe("APPLIED");
    expect(r.listing.history.some((h) => h.text.includes("Send the booking request"))).toBe(true);
    // Paid: done, with its day.
    const paid = await updateBookingStep(listingId, booking!.steps[1].id, { status: "DONE" }, USER);
    expect(paid.progress).toMatchObject({ done: 1, paid: 376, leftToPay: 1876 });
    await expect(updateBookingStep(listingId, "nope", { status: "DONE" }, USER)).rejects.toThrow();
  });

  it("adds, moves and removes steps by hand, and keeps them on a new reading", async () => {
    const { booking } = await getListingBooking(listingId);
    const call = booking!.steps[2];
    const added = await addBookingStep(listingId, { title: "Ask for the inventory", kind: "DOCUMENTS" }, USER, { afterStepId: call.id });
    expect(added.booking.steps[3]).toMatchObject({ title: "Ask for the inventory", addedBy: "USER" });
    const moved = await moveBookingStep(listingId, added.step.id, -1, USER);
    expect(moved.booking!.steps[2].id).toBe(added.step.id);

    const again = await setListingBooking(listingId, colivingPlan(), CLAUDE);
    expect(again).toMatchObject({ added: 0, updated: 8, kept: 1 });
    expect(again.booking.steps[0].status).toBe("WAITING");
    expect(again.booking.steps.at(-1)?.id).toBe(added.step.id);

    const removed = await removeBookingStep(listingId, added.step.id, USER);
    expect(removed.booking!.steps).toHaveLength(8);
    const info = await updateBookingInfo(listingId, { channel: "Direct with the landlord" }, USER);
    expect(info.booking.channel).toBe("Direct with the landlord");
    await updateBookingInfo(listingId, { channel: "Coliving.com" }, USER);
  });

  it("moves the listing forward when the plan says the request is already sent", async () => {
    const id = (await upsertListing({ moveId, title: "Chambre 12", url: "https://example.org/coliving/room-12", rent: 700, status: "SHORTLISTED" }, USER)).listing.id;
    const plan = colivingPlan();
    const r = await setListingBooking(id, { ...plan, steps: plan.steps.map((s) => (s.kind === "REQUEST" ? { ...s, status: "WAITING" as const } : s)) }, USER);
    expect(r.listing.status).toBe("APPLIED");
    expect(r.booking.steps[0]).toMatchObject({ status: "WAITING", waitingSince: today, addedBy: "USER" });
    expect(r.booking.checkedAt).toBeNull();
    const other = await setListingBooking((await upsertListing({ moveId, title: "Chambre 13", url: "https://example.org/coliving/room-13", status: "SHORTLISTED" }, USER)).listing.id, colivingPlan(), USER);
    expect(other.listing.status).toBe("SHORTLISTED");
  });

  it("shows dated steps on Today and in the calendar", async () => {
    const data = await getToday({ horizonDays: 7 });
    const item = [...data.overdue, ...data.dueToday, ...data.upcoming].find((i) => i.key.startsWith(`booking:${listingId}:`));
    expect(item).toMatchObject({ kind: "HOUSING", date: addDays(today, 5), href: `/moves/${moveId}?tab=housing&listing=${listingId}` });
    expect(item?.title).toContain("Second payment");

    const events = await getCalendarEvents(today, addDays(today, 40));
    const mine = events.filter((e) => e.id.startsWith(`booking:${listingId}:`));
    expect(mine.map((e) => e.date)).toEqual([addDays(today, 5), addDays(today, 30)]);
    expect(mine[0]).toMatchObject({ kind: "MOVE", subtitle: "Stage · Lyon" });
  });

  it("keeps the plan through an export and an import", async () => {
    const before = (await getListing(listingId)).booking;
    const file = await exportAll();
    expect(file.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    await importAll(JSON.parse(JSON.stringify(file)), "replace", USER);
    expect((await getListing(listingId)).booking).toEqual(before);
    // A v9 export (before booking steps) still imports.
    expect(parseExport({ app: "career-os", schemaVersion: 9, exportedAt: "2026-12-01T00:00:00Z", counts: {}, data: { housingListings: [] } }).schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
  });

  it("exposes the plan to the assistant (MCP)", async () => {
    const list = (await handleMcpPayload({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })) as { result: { tools: { name: string }[] } };
    expect(list.result.tools.map((t) => t.name)).toEqual(expect.arrayContaining(["set_listing_booking", "booking_step_update"]));

    const other = (await upsertListing({ moveId, title: "Studio Croix-Rousse", url: "https://example.org/studio-9", rent: 690 }, USER)).listing.id;
    const call = async (name: string, args: Record<string, unknown>) => {
      const res = (await handleMcpPayload({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } })) as {
        result: { content: { text: string }[]; isError?: boolean };
      };
      return { isError: res.result.isError, body: JSON.parse(res.result.content[0].text) as Record<string, unknown> };
    };

    const set = await call("set_listing_booking", {
      listingId: other,
      channel: "Direct with the landlord",
      steps: [
        { title: "Send the application file", kind: "REQUEST" },
        { title: "Sign the lease", kind: "SIGNATURE", dueDate: addDays(today, 10) },
        { title: "Deposit", kind: "DEPOSIT", amount: 1380, payee: "LANDLORD" },
        { title: "Move-in", kind: "MOVE_IN" },
      ],
      provenance: { "steps.2.amount": { source: "EXTRACTED", evidence: "dépôt de garantie : 1 380 €" } },
    });
    expect(set.isError).toBeFalsy();
    expect(set.body).toMatchObject({ added: 4, beforeMoveIn: 1380, refundable: 1380 });
    expect(String(set.body.url)).toContain(`listing=${other}`);
    expect(Object.keys((await getListing(other)).provenance ?? {})).toContain("booking.steps.2.amount");

    const { booking } = await getListingBooking(other);
    const upd = await call("booking_step_update", {
      listingId: other,
      steps: [{ stepId: booking!.steps[0].id, status: "WAITING" }, { title: "Pay the agency fee", kind: "PAYMENT", payee: "AGENCY" }],
    });
    expect(upd.isError).toBeFalsy();
    expect(upd.body).toMatchObject({ status: "APPLIED", done: 0, total: 5 });
    expect((upd.body.steps as string[])[0]).toContain("[WAITING] Send the application file");
    expect((upd.body.steps as string[])[4]).toContain("Pay the agency fee · to AGENCY");

    const bad = await call("booking_step_update", { listingId: other, steps: [{ status: "DONE" }] }).catch((e: Error) => ({ isError: true, body: { message: e.message } }));
    expect(bad.isError).toBe(true);

    const get = await call("get_listing", { listingId: other });
    const b = get.body.booking as { channel: string; steps: string[] };
    expect(b.channel).toBe("Direct with the landlord");
    expect(b.steps).toHaveLength(5);
    expect(get.body.bookingProgress).toMatchObject({ total: 5, upfront: 1380 });

    await clearListingBooking(other, USER);
    expect((await getListing(other)).booking).toBeNull();
    expect((await call("get_listing", { listingId: other })).body.booking).toBeNull();
  });
});
