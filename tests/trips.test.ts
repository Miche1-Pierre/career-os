import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, useTempStorage } from "./helpers/db";
import { CLAUDE, USER } from "@/server/context";
import {
  chosenOption,
  compareTrip,
  formatDuration,
  mergeCards,
  mergeOptions,
  newTravelCard,
  newTripOption,
  normalizeCards,
  normalizeOptions,
  optionTotals,
  parseDuration,
  patchTripOption,
  tripCountries,
  tripDays,
  tripInputSchema,
  withChosen,
  type TripOptionInput,
  type TripResearch,
} from "@/lib/trips";
import { addDays, todayISO } from "@/lib/dates";
import { EXPORT_SCHEMA_VERSION } from "@/lib/constants";
import { createMove } from "@/server/services/moves";
import {
  addTripOption,
  bookingSitesFor,
  deleteTrip,
  getTrip,
  listTrips,
  removeTripCard,
  removeTripOption,
  researchTrip,
  saveTripCard,
  tripFromResearch,
  updateTrip,
  updateTripOption,
  upsertTrip,
} from "@/server/services/trips";
import { getToday } from "@/server/services/today";
import { getCalendarEvents } from "@/server/services/calendar";
import { exportAll, importAll, parseExport } from "@/server/services/data-transfer";
import { handleMcpPayload } from "@/server/mcp/server";

const today = todayISO("Europe/Paris");

/** Nancy → Brussels: through Paris (fast, dear) or through Luxembourg (slower, about 100 € less), and a coach. */
function nancyBrussels(): TripOptionInput[] {
  return [
    {
      title: "Via Paris (TGV + Eurostar)",
      legs: [
        { mode: "TRAIN", from: "Nancy", to: "Paris Est", fromCountry: "FR", toCountry: "FR", operator: "SNCF", durationMin: 90, priceMin: 40, priceMax: 80, currency: "EUR", bookingSite: "SNCF Connect", bookingUrl: "https://www.sncf-connect.com/" },
        { mode: "WALK", from: "Paris Est", to: "Paris Nord", durationMin: 15 },
        { mode: "TRAIN", from: "Paris Nord", to: "Bruxelles-Midi", fromCountry: "FR", toCountry: "BE", operator: "Eurostar", durationMin: 85, priceMin: 50, priceMax: 120, currency: "EUR", bookingSite: "Eurostar", bookingUrl: "https://www.eurostar.com/fr-fr" },
      ],
      durationMin: 220,
      frequency: "toutes les heures",
    },
    {
      title: "Via Luxembourg (TER + IC)",
      legs: [
        { mode: "TRAIN", from: "Nancy", to: "Luxembourg", fromCountry: "FR", toCountry: "LU", operator: "SNCF (TER Grand Est)", durationMin: 95, priceMin: 25, currency: "EUR", bookingSite: "SNCF Connect" },
        { mode: "TRAIN", from: "Luxembourg", to: "Bruxelles-Midi", fromCountry: "LU", toCountry: "BE", operator: "SNCB", durationMin: 200, priceMin: 20, priceMax: 40, currency: "EUR", bookingSite: "SNCB", bookingUrl: "https://www.belgiantrain.be/fr" },
      ],
      frequency: "toutes les deux heures",
    },
    { title: "Bus direct", legs: [{ mode: "BUS", from: "Nancy", to: "Bruxelles-Nord", operator: "FlixBus", durationMin: 330, priceMin: 50, priceMax: 70, currency: "EUR" }] },
  ];
}

describe("trips (pure)", () => {
  it("adds up an option from its legs (walking is free, a walk is not a change)", () => {
    const [paris, lux] = nancyBrussels().map((o) => newTripOption(o, today, "AI"));
    expect(optionTotals(paris)).toMatchObject({ durationMin: 220, priceMin: 90, priceMax: 200, currency: "EUR", changes: 1, fromLegs: { duration: false, price: true } });
    // A leg without its upper price counts its lower one.
    expect(optionTotals(lux)).toMatchObject({ durationMin: 295, priceMin: 45, priceMax: 65, changes: 1, fromLegs: { duration: true, price: true } });
    // A leg without a price: no total price rather than a wrong one; mixed currencies neither.
    const partial = newTripOption({ title: "x", legs: [{ mode: "TRAIN", from: "A", to: "B", priceMin: 10 }, { mode: "BUS", from: "B", to: "C" }] }, today, "USER");
    expect(optionTotals(partial).priceMin).toBeNull();
    const mixed = newTripOption({ title: "y", legs: [{ mode: "TRAIN", from: "A", to: "B", priceMin: 10, currency: "EUR" }, { mode: "TRAIN", from: "B", to: "C", priceMin: 20, currency: "CHF" }] }, today, "USER");
    expect(optionTotals(mixed).priceMin).toBeNull();
  });

  it("compares the options: cheapest, fastest, fewest changes, and the gap with the fastest", () => {
    const options = nancyBrussels().map((o) => newTripOption(o, today, "AI"));
    const c = compareTrip(options);
    expect(c.cheapestId).toBe(options[1].id);
    expect(c.fastestId).toBe(options[0].id);
    expect(c.fewestChangesId).toBe(options[2].id);
    expect(c.versusFastest[options[1].id]).toEqual({ price: -45, duration: 75 });
    // A ruled-out option is left out; a tie gives no badge.
    const out = options.map((o, i) => (i === 1 ? { ...o, status: "EXCLUDED" as const } : o));
    expect(compareTrip(out).cheapestId).toBe(options[2].id);
    const tie = [newTripOption({ title: "a", priceMin: 30, currency: "EUR", durationMin: 60 }, today, "USER"), newTripOption({ title: "b", priceMin: 30, currency: "EUR", durationMin: 60 }, today, "USER")];
    expect(compareTrip(tie)).toMatchObject({ cheapestId: null, fastestId: null });
    expect(compareTrip([options[0]]).cheapestId).toBeNull();
  });

  it("merges a new reading with the user's choices", () => {
    const before = nancyBrussels().map((o) => newTripOption(o, "2026-12-01", "AI"));
    before[1] = { ...patchTripOption(before[1], { status: "BOOKED", booking: { reference: "ABC123", date: "2027-01-02", time: "08:12" } }), notes: "Prendre le premier train" };
    before[0].legs[0] = { ...before[0].legs[0], fromLat: 48.69, fromLng: 6.17 };
    const mine = newTripOption({ title: "Covoiturage avec Léa" }, "2026-12-01", "USER");
    const reading: TripOptionInput[] = [
      { ...nancyBrussels()[0], priceMin: 95 },
      { title: "via luxembourg (ter + ic)", priceMin: 40, currency: "EUR" },
      { title: "Train de nuit", legs: [{ mode: "TRAIN", from: "Nancy", to: "Bruxelles" }] },
    ];
    const r = mergeOptions([...before, mine], reading, { today, addedBy: "AI" });
    expect(r).toMatchObject({ added: 1, updated: 2, kept: 1 });
    // The bus, untouched by the user and not in the new reading, goes; the user's own option stays at the end.
    expect(r.options.map((o) => o.title)).toEqual(["Via Paris (TGV + Eurostar)", "Via Luxembourg (TER + IC)", "Train de nuit", "Covoiturage avec Léa"]);
    expect(r.options[1]).toMatchObject({ status: "BOOKED", notes: "Prendre le premier train", priceMin: 40, checkedAt: today, id: before[1].id });
    expect(r.options[1].booking).toEqual({ reference: "ABC123", date: "2027-01-02", time: "08:12", note: null });
    // A leg found again keeps its id and its place on the map.
    expect(r.options[0].legs[0]).toMatchObject({ id: before[0].legs[0].id, fromLat: 48.69, fromLng: 6.17 });
  });

  it("keeps one chosen option, cards the user has, and reads stored rows defensively", () => {
    const [a, b] = nancyBrussels().map((o) => newTripOption(o, today, "AI"));
    const list = withChosen([{ ...a, status: "CHOSEN" }, { ...b, status: "CHOSEN" }], b.id);
    expect(list.map((o) => o.status)).toEqual(["IDEA", "CHOSEN"]);
    expect(chosenOption([{ ...a, status: "CHOSEN" }, { ...b, status: "BOOKED" }])?.id).toBe(b.id);

    const owned = newTravelCard({ name: "Carte Avantage Jeune", price: 49, currency: "EUR", owned: true }, "USER");
    const cards = mergeCards([owned], [{ name: "carte avantage jeune", benefit: "-30 %" }, { name: "Max Jeune", price: 79 }]);
    expect(cards.added).toBe(1);
    expect(cards.cards[0]).toMatchObject({ id: owned.id, owned: true, benefit: "-30 %", price: 49 });

    expect(normalizeOptions([{ title: "ok", status: "WEIRD", legs: [{ from: "A" }, { from: "A", to: "B", mode: "ROCKET", bookingUrl: "javascript:alert(1)" }] }, { nope: 1 }, null])).toMatchObject([
      { title: "ok", status: "IDEA", legs: [{ from: "A", to: "B", mode: "OTHER", bookingUrl: null }] },
    ]);
    expect(normalizeCards([{ name: "Railcard", owned: "yes", url: "ftp://x" }])).toMatchObject([{ name: "Railcard", owned: false, url: null }]);
  });

  it("validates input: real days, https or http links, ISO country codes", () => {
    expect(tripInputSchema.safeParse({ title: "Aller", origin: "Nancy", destination: "Bruxelles", date: "2027-01-02", options: nancyBrussels() }).success).toBe(true);
    expect(tripInputSchema.safeParse({ title: "Aller", origin: "Nancy", destination: "Bruxelles", date: "02/01/2027" }).success).toBe(false);
    expect(tripInputSchema.safeParse({ title: "Aller", origin: "Nancy", destination: "B", options: [{ title: "x", legs: [{ from: "A", to: "B", bookingUrl: "sncf-connect.com" }] }] }).success).toBe(false);
    expect(tripInputSchema.safeParse({ title: "Aller", origin: "Nancy", destination: "B", options: [{ title: "x", legs: [{ from: "A", to: "B", fromCountry: "France" }] }] }).success).toBe(false);
  });

  it("lists the days, the countries crossed, and reads and writes durations", () => {
    expect(tripDays({ kind: "ROUND_TRIP", date: "2027-01-02", returnDate: "2027-01-04" })).toEqual([
      { date: "2027-01-02", leg: "OUT" },
      { date: "2027-01-04", leg: "BACK" },
    ]);
    expect(tripDays({ kind: "OUTBOUND", date: "2027-01-02", returnDate: "2027-01-04" })).toEqual([{ date: "2027-01-02", leg: "OUT" }]);
    expect(tripCountries(nancyBrussels().map((o) => newTripOption(o, today, "AI")), ["be", "DE"])).toEqual(["FR", "BE", "LU", "DE"]);
    expect([formatDuration(290, "fr"), formatDuration(45, "fr"), formatDuration(120, "fr"), formatDuration(290, "en")]).toEqual(["4 h 50", "45 min", "2 h", "4 h 50 min"]);
    expect(["2 h 30", "2h30", "150", "45 min", "3h", "", "deux heures"].map(parseDuration)).toEqual([150, 150, 150, 45, 180, null, null]);
  });

  it("keeps only what the research can back (https links, country codes, legs with both ends)", () => {
    const research: TripResearch = {
      options: [
        {
          title: "Via Luxembourg",
          summary: null,
          legs: [
            { mode: "TRAIN", from: "Nancy", to: "Luxembourg", fromCountry: "FR", toCountry: "LU", operator: "SNCF", line: "TER", durationMin: 95, priceMin: 24.6, priceMax: null, currency: "EUR", priceNote: "tarif normal", frequency: null, bookingSite: "SNCF Connect", bookingUrl: "http://www.sncf-connect.com/" },
            { mode: "TRAIN", from: " ", to: "Bruxelles", fromCountry: "Lux", toCountry: "BE", operator: null, line: null, durationMin: null, priceMin: null, priceMax: null, currency: null, priceNote: null, frequency: null, bookingSite: null, bookingUrl: null },
          ],
          durationMin: null,
          priceMin: null,
          priceMax: null,
          currency: null,
          changes: 1,
          frequency: null,
          pros: ["Moins cher"],
          cons: [],
          sources: [
            { label: "CFL", url: "https://www.cfl.lu/fr-fr" },
            { label: "Blog", url: "http://blog.example" },
          ],
        },
        { title: "Sans tronçon", summary: null, legs: [], durationMin: null, priceMin: null, priceMax: null, currency: null, changes: null, frequency: null, pros: [], cons: [], sources: [] },
      ],
      cards: [{ name: "Carte Avantage Jeune", operator: "SNCF", country: "FR", price: 49, currency: "EUR", validity: "1 an", benefit: "-30 %", eligibility: "12 à 27 ans", url: "javascript:void(0)", note: null }],
      caveats: [],
    };
    const { options, cards } = tripFromResearch(research);
    expect(options).toHaveLength(1);
    expect(options[0].legs).toHaveLength(1);
    expect(options[0].legs![0]).toMatchObject({ priceMin: 25, bookingUrl: null });
    expect(options[0].sources).toEqual([{ label: "CFL", url: "https://www.cfl.lu/fr-fr" }]);
    expect(cards[0]).toMatchObject({ name: "Carte Avantage Jeune", url: null, price: 49 });
  });
});

describe("trips (database)", () => {
  let moveId: string;
  let tripId: string;

  beforeAll(async () => {
    useTempStorage();
    await createTestDb();
    moveId = (await createMove({ title: "Stage · Bruxelles", city: "Bruxelles", country: "Belgique", currency: "EUR", arrivalDate: addDays(today, 30) }, USER)).id;
  });

  it("writes a trip with its options, cards and provenance, compared", async () => {
    const r = await upsertTrip(
      moveId,
      {
        title: "Aller",
        kind: "OUTBOUND",
        origin: "Nancy",
        destination: "Bruxelles",
        destinationLat: 50.8466,
        destinationLng: 4.3528,
        date: addDays(today, 3),
        options: nancyBrussels(),
        cards: [{ name: "Carte Avantage Jeune", operator: "SNCF", price: 49, currency: "EUR", benefit: "-30 % sur les TGV INOUI" }],
        provenance: { "options.1.priceMin": { source: "EXTRACTED", confidence: 0.9, evidence: "dès 25 €" } },
      },
      CLAUDE,
    );
    tripId = r.trip.id;
    expect(r).toMatchObject({ created: true, added: 3, updated: 0, kept: 0, cardsAdded: 1 });
    expect(r.trip).toMatchObject({ title: "Aller", kind: "OUTBOUND", destinationLat: 50.8466, originLat: null, checkedAt: today, position: 0 });
    expect(r.trip.options.every((o) => o.addedBy === "AI" && o.checkedAt === today)).toBe(true);
    expect(r.trip.comparison).toMatchObject({ cheapestId: r.trip.options[1].id, fastestId: r.trip.options[0].id });
    expect(r.trip.countries).toEqual(["FR", "BE", "LU"]);
    expect(Object.keys(r.trip.provenance ?? {})).toEqual(["trip.options.1.priceMin"]);
  });

  it("follows the user's choice: chosen, booked with its reference, ruled out with a reason", async () => {
    const trip = await getTrip(tripId);
    const [paris, lux, bus] = trip.options;
    await updateTripOption(tripId, paris.id, { status: "CHOSEN" }, USER);
    const booked = await updateTripOption(tripId, lux.id, { status: "BOOKED", booking: { reference: "QX7K2P", date: addDays(today, 3), time: "07:42" } }, USER);
    expect(booked.trip.chosenOptionId).toBe(lux.id);
    expect(booked.trip.options.map((o) => o.status)).toEqual(["IDEA", "BOOKED", "IDEA"]);
    const out = await updateTripOption(tripId, bus.id, { status: "EXCLUDED", excludedReason: "Trop long" }, USER);
    expect(out.option).toMatchObject({ status: "EXCLUDED", excludedReason: "Trop long" });
    const back = await updateTripOption(tripId, bus.id, { status: "IDEA" }, USER);
    expect(back.option.excludedReason).toBeNull();
    await updateTripOption(tripId, bus.id, { status: "EXCLUDED", excludedReason: "Trop long" }, USER);
    await expect(updateTripOption(tripId, "nope", { status: "CHOSEN" }, USER)).rejects.toThrow();
  });

  it("completes the same trip on a new reading (same title, or same ends) and keeps the user's choices", async () => {
    const again = await upsertTrip(moveId, { title: "aller", origin: "Nancy", destination: "Bruxelles", options: nancyBrussels().slice(0, 2) }, CLAUDE);
    expect(again).toMatchObject({ created: false, added: 0, updated: 2, kept: 1 });
    expect(again.trip.id).toBe(tripId);
    expect(again.trip.title).toBe("Aller");
    expect(again.trip.date).toBe(addDays(today, 3));
    expect(again.trip.options[1]).toMatchObject({ status: "BOOKED", booking: { reference: "QX7K2P", date: addDays(today, 3), time: "07:42", note: null } });
    expect(again.trip.options[2]).toMatchObject({ title: "Bus direct", status: "EXCLUDED" });
    expect(again.trip.cards).toHaveLength(1);
    const byEnds = await upsertTrip(moveId, { title: "Aller en train", kind: "OUTBOUND", origin: "nancy", destination: "Bruxelles" }, CLAUDE);
    expect(byEnds.trip.id).toBe(tripId);
    await updateTrip(tripId, { title: "Aller" }, USER);
  });

  it("edits by hand: options, cards, the trip itself, then removes", async () => {
    const added = await addTripOption(tripId, { title: "Covoiturage", legs: [{ mode: "CARPOOL", from: "Nancy", to: "Bruxelles", priceMin: 30, currency: "EUR" }] }, USER);
    expect(added.option).toMatchObject({ addedBy: "USER", checkedAt: null });
    expect((await removeTripOption(tripId, added.option.id, USER)).options).toHaveLength(3);

    const withCard = await saveTripCard(tripId, { name: "Max Jeune", price: 79, currency: "EUR" }, USER);
    const card = withCard.cards.find((c) => c.name === "Max Jeune")!;
    const owned = await saveTripCard(tripId, { id: card.id, name: card.name, owned: true }, USER);
    expect(owned.cards.find((c) => c.id === card.id)).toMatchObject({ owned: true, price: 79 });
    expect((await removeTripCard(tripId, card.id, USER)).cards).toHaveLength(1);

    const second = await upsertTrip(moveId, { title: "Week-ends à Nancy", kind: "RECURRING", origin: "Bruxelles", destination: "Nancy", frequencyText: "un week-end sur deux" }, USER);
    expect(second.trip.position).toBe(1);
    const moved = await updateTrip(second.trip.id, { kind: "ROUND_TRIP", date: addDays(today, 10), returnDate: addDays(today, 12) }, USER);
    expect(moved).toMatchObject({ kind: "ROUND_TRIP", date: addDays(today, 10) });
    expect((await listTrips(moveId)).map((x) => x.title)).toEqual(["Aller", "Week-ends à Nancy"]);
    await deleteTrip(second.trip.id, USER);
    expect((await listTrips(moveId)).map((x) => x.title)).toEqual(["Aller"]);
  });

  it("lists the official sites to book on for the countries crossed", async () => {
    const sites = await bookingSitesFor(await getTrip(tripId));
    expect(sites.map((s) => s.name)).toEqual(expect.arrayContaining(["SNCF Connect", "Eurostar", "CFL"]));
    expect(sites.every((s) => s.categories.includes("TRANSPORT"))).toBe(true);
    // A trip inside one country: its national operator only, not the international ones.
    const domestic = await bookingSitesFor({ countries: ["FR"] });
    expect(domestic.map((s) => s.name)).toEqual(["SNCF Connect"]);
  });

  it("shows the trip on Today and in the calendar, with the time of the ticket", async () => {
    const data = await getToday({ horizonDays: 7 });
    const item = [...data.overdue, ...data.dueToday, ...data.upcoming].find((i) => i.key === `trip:${tripId}:OUT`);
    expect(item).toMatchObject({ kind: "TRIP", date: addDays(today, 3), time: "07:42", href: `/moves/${moveId}?tab=travel&trip=${tripId}` });
    expect(item?.subtitle).toContain("Via Luxembourg");
    const events = await getCalendarEvents(today, addDays(today, 10));
    expect(events.find((e) => e.id === `trip:${tripId}:OUT`)).toMatchObject({ kind: "MOVE", date: addDays(today, 3), time: "07:42", subtitle: "Via Luxembourg (TER + IC) · Stage · Bruxelles" });
  });

  it("looks up the options with the active assistant and keeps only what it can back", async () => {
    let prompt = "";
    const agent = (async (req: { prompt: string }) => {
      prompt = req.prompt;
      return {
        data: {
          options: [
            { title: "Via Luxembourg (TER + IC)", summary: "Moins cher", legs: [], durationMin: 300, priceMin: 45, priceMax: 70, currency: "EUR", changes: 1, frequency: null, pros: [], cons: [], sources: [] },
            {
              title: "Via Metz et Luxembourg",
              summary: null,
              legs: [{ mode: "TRAIN", from: "Nancy", to: "Metz", fromCountry: "FR", toCountry: "FR", operator: "SNCF", line: "TER", durationMin: 40, priceMin: 12, priceMax: null, currency: "EUR", priceNote: null, frequency: null, bookingSite: "SNCF Connect", bookingUrl: "https://www.sncf-connect.com/" }],
              durationMin: null,
              priceMin: null,
              priceMax: null,
              currency: null,
              changes: null,
              frequency: null,
              pros: [],
              cons: [],
              sources: [{ label: "x", url: "http://not-secure.example" }],
            },
          ],
          cards: [],
          caveats: ["Travaux entre Luxembourg et Arlon en janvier"],
        } satisfies TripResearch,
        meta: {},
      };
    }) as never;
    const r = await researchTrip(tripId, CLAUDE, { agent });
    expect(prompt).toContain("Via Luxembourg (TER + IC)");
    expect(prompt).toContain("SNCF Connect");
    expect(r).toMatchObject({ added: 1, updated: 0, caveats: ["Travaux entre Luxembourg et Arlon en janvier"] });
    // The option without legs is dropped; the booked one stays booked; the new one comes without its insecure link.
    const trip = await getTrip(tripId);
    expect(trip.options.find((o) => o.status === "BOOKED")?.title).toBe("Via Luxembourg (TER + IC)");
    expect(trip.options.find((o) => o.title === "Via Metz et Luxembourg")?.sources).toEqual([]);
  });

  it("keeps the trips through an export and an import, and reads older files", async () => {
    const before = await getTrip(tripId);
    const file = await exportAll();
    expect(file.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    expect(file.data.moveTrips.length).toBeGreaterThan(0);
    await importAll(JSON.parse(JSON.stringify(file)), "replace", USER);
    const after = await getTrip(tripId);
    expect(after.options).toEqual(before.options);
    expect(after.cards).toEqual(before.cards);
    // A v10 export (before trips) still imports.
    const v10 = parseExport({ app: "career-os", schemaVersion: 10, exportedAt: "2026-12-01T00:00:00Z", counts: {}, data: { moves: [] } });
    expect(v10.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    expect(v10.data.moveTrips).toEqual([]);
  });

  it("exposes the trips to the assistant (MCP)", async () => {
    const list = (await handleMcpPayload({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })) as { result: { tools: { name: string; description: string }[] } };
    const tools = list.result.tools;
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(["trips_list", "upsert_trip", "trip_update"]));
    expect(tools.find((t) => t.name === "upsert_trip")?.description).toMatch(/Luxembourg/);
    const call = async (name: string, args: Record<string, unknown>) => {
      const res = (await handleMcpPayload({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } })) as { result: { content: { text: string }[]; isError?: boolean } };
      return { isError: res.result.isError, body: JSON.parse(res.result.content[0].text) as Record<string, unknown> };
    };
    const created = await call("upsert_trip", { moveId, title: "Retour", kind: "RETURN", origin: "Bruxelles", destination: "Nancy", options: nancyBrussels().slice(0, 2) });
    expect(created.isError).toBeFalsy();
    const id = created.body.id as string;
    expect(created.body.url).toMatch(new RegExp(`/moves/${moveId}\\?tab=travel&trip=${id}$`));
    const trip = await getTrip(id);
    const updated = await call("trip_update", { tripId: id, chosenOptionId: trip.options[1].id, cards: [{ name: "Carte Avantage Jeune", owned: true }], date: addDays(today, 60) });
    expect(updated.isError).toBeFalsy();
    expect(updated.body.chosenOptionId).toBe(trip.options[1].id);
    const listed = await call("trips_list", { moveId });
    expect((listed.body.trips as { id: string }[]).map((t) => t.id)).toEqual(expect.arrayContaining([tripId, id]));
    expect((listed.body.whereToBook as { name: string }[]).map((s) => s.name)).toEqual(expect.arrayContaining(["SNCF Connect", "SNCB"]));
    expect((await getTrip(id)).cards[0]).toMatchObject({ name: "Carte Avantage Jeune", owned: true });
  });
});
