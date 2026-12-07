import { beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createTestDb, useTempStorage } from "./helpers/db";
import { USER } from "@/server/context";
import * as s from "@/server/db/schema";
import { bookingProgress, normalizeBooking } from "@/lib/booking";
import { addDays, todayISO } from "@/lib/dates";
import { deleteDemoData, hasDemoData, seedDemoData } from "@/server/services/demo";
import { demoContent } from "@/server/services/demo-content";
import { getMove } from "@/server/services/moves";
import { getToday } from "@/server/services/today";
import { getCalendarEvents } from "@/server/services/calendar";
import { listTrips } from "@/server/services/trips";

let db: Awaited<ReturnType<typeof createTestDb>>["db"];
const today = todayISO("Europe/Paris");

/** Rows in every table of the public schema (the migrations' tables). */
async function rowCounts() {
  const rows = await db.execute<{ name: string }>(sql`select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' and table_name not like '%drizzle%' order by 1`);
  const names = (Array.isArray(rows) ? rows : (rows as { rows: { name: string }[] }).rows).map((r) => r.name);
  const counts: Record<string, number> = {};
  for (const name of names) {
    const r = await db.execute<{ n: number }>(sql`select count(*)::int as n from ${sql.identifier(name)}`);
    counts[name] = (Array.isArray(r) ? r : (r as { rows: { n: number }[] }).rows)[0].n;
  }
  return counts;
}

describe("sample data: the move to Paris (database)", () => {
  beforeAll(async () => {
    useTempStorage();
    ({ db } = await createTestDb());
  });

  it("loads a move with places, homes on the map, a booking under way and paperwork, then deletes all of it", async () => {
    const before = await rowCounts();
    const c = demoContent("fr");
    await seedDemoData(USER);

    const [move] = await db.select().from(s.moves).where(eq(s.moves.isDemo, true));
    expect(move).toMatchObject({ title: c.move.title, city: "Paris", workLat: 48.8717, workLng: 2.3433, status: "SEARCHING" });
    const [owkin] = await db.select().from(s.opportunities).where(eq(s.opportunities.id, move.opportunityId!));
    expect(owkin.title).toBe("Machine Learning Engineer");
    expect(move.places.map((p) => p.label)).toEqual([c.move.places.gym, c.move.places.station]);

    const view = await getMove(move.id);
    expect(view.listings).toHaveLength(6);
    expect(view.listings.every((l) => typeof l.lat === "number" && typeof l.lng === "number")).toBe(true);
    expect(new Set(view.listings.map((l) => l.status)).size).toBeGreaterThanOrEqual(5);
    expect(new Set(view.listings.map((l) => l.type)).size).toBeGreaterThanOrEqual(3);
    const listings = await db.select().from(s.housingListings).where(eq(s.housingListings.moveId, move.id));
    expect(listings.every((l) => l.isDemo)).toBe(true);

    const coliving = listings.find((l) => l.booking)!;
    expect(coliving).toMatchObject({ title: c.move.listings.belleville, status: "APPLIED" });
    const booking = normalizeBooking(coliving.booking)!;
    expect(booking.steps.map((st) => st.kind)).toEqual(["REQUEST", "PAYMENT", "CALL", "PAYMENT", "DEPOSIT", "MOVE_IN", "RENT", "MOVE_OUT"]);
    expect(bookingProgress(booking, today, "EUR")).toMatchObject({ done: 2, total: 8, currentIndex: 2, upfront: 2550, paid: 425, refundable: 1700, freeCancellationDays: 28 });

    const procedures = await db.select().from(s.procedures).where(eq(s.procedures.moveId, move.id));
    expect(procedures.map((p) => p.title).sort()).toEqual([c.move.procedures.address.title, c.move.procedures.insurance.title].sort());
    expect(procedures.every((p) => p.isDemo)).toBe(true);

    // Two trips: getting there from Lyon (the fast train booked, a cheaper train via Dijon, OUIGO, the coach,
    // carpooling ruled out) with the youth card the user has, and weekends back in Lyon.
    const trips = await listTrips(move.id);
    expect(trips.map((x) => x.title)).toEqual([c.move.trips.outbound.title, c.move.trips.weekends.title]);
    expect(trips.every((x) => x.isDemo)).toBe(true);
    const out = trips[0];
    expect(out.options.map((o) => o.status)).toEqual(["BOOKED", "IDEA", "IDEA", "IDEA", "EXCLUDED"]);
    expect(out.comparison).toMatchObject({ fastestId: out.options[0].id, cheapestId: out.options[2].id });
    expect(out.options.every((o) => o.legs.length && o.legs.every((l) => l.fromLat !== null && l.toLat !== null))).toBe(true);
    expect(out.cards.filter((x) => x.owned).map((x) => x.name)).toEqual([c.move.trips.cards.avantage.name]);
    expect(trips[1]).toMatchObject({ kind: "RECURRING", frequencyText: c.move.trips.weekends.frequency, chosenOptionId: trips[1].options[0].id });

    // The visit in two days and the next payment show up on Today and in the calendar.
    const data = await getToday({ horizonDays: 7 });
    const items = [...data.overdue, ...data.dueToday, ...data.upcoming];
    expect(items.some((i) => i.key === `booking:${coliving.id}:${booking.steps[3].id}` && i.date === addDays(today, 5))).toBe(true);
    expect(items.some((i) => i.kind === "VISIT" && i.date === addDays(today, 2))).toBe(true);
    const events = await getCalendarEvents(today, addDays(today, 60));
    expect(events.filter((e) => e.id.startsWith(`booking:${coliving.id}:`)).map((e) => e.date)).toEqual([addDays(today, 5), addDays(today, 42)]);
    expect(events.find((e) => e.id === `trip:${out.id}:OUT`)).toMatchObject({ kind: "MOVE", date: addDays(today, 41), time: "10:04" });

    await deleteDemoData(USER);
    expect(await hasDemoData()).toBe(false);
    const after = await rowCounts();
    // Only the settings keep a trace (the welcome screen remembers that the examples were loaded, then removed).
    const changed = Object.keys(after).filter((name) => name !== "settings" && after[name] !== before[name]);
    expect(changed.map((name) => `${name}: ${before[name]} → ${after[name]}`)).toEqual([]);
  });
});
