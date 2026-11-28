import { beforeAll, describe, expect, it } from "vitest";
import { canonicalCountry, groupMapPlaces, placeApplicationsHref, placeHref, placeKey, placeSummary, type MapOpportunityInput } from "@/lib/map-places";
import { parseListFilters } from "@/lib/filters";
import { createTestDb } from "./helpers/db";
import { USER } from "@/server/context";
import { changeStatus, createOpportunity, listOpportunities } from "@/server/services/opportunities";
import { createMove } from "@/server/services/moves";
import { getMapPlaces, locateMapPlaces } from "@/server/services/map-places";

const opp = (city: string | null, country: string | null, category: MapOpportunityInput["category"]): MapOpportunityInput => ({ city, country, category });

describe("map grouping", () => {
  it("groups concrete applications per city, whatever the accents, case or country spelling", () => {
    const places = groupMapPlaces(
      [
        opp("Genève", "Suisse", "APPLIED"),
        opp("geneve", "CH", "INTERVIEW"),
        opp("Genève ", "Switzerland", "OFFER"),
        opp("Genève", "Suisse", "WON"),
        opp("Paris", "France", "APPLIED"),
        // Not concrete yet, or closed: left out.
        opp("Lyon", "France", "TO_APPLY"),
        opp("Lille", "France", "LOST"),
        opp(null, "France", "APPLIED"),
        opp("  ", null, "APPLIED"),
      ],
      [],
    );
    expect(places.map((p) => [p.city, p.country, p.opportunities])).toEqual([
      ["Genève", "Suisse", 4],
      ["Paris", "France", 1],
    ]);
    expect(places[0]).toMatchObject({ applied: 1, interviews: 1, offers: 2, pending: true, lat: null });
    expect(placeKey("Genève", "CH")).toBe(placeKey("GENEVE", "Suisse"));
    expect(canonicalCountry("switzerland")).toBe("Suisse");
    expect(canonicalCountry("Atlantis")).toBe("Atlantis");
  });

  it("adds installation projects and uses cached or workplace coordinates", () => {
    const moves = [
      { id: "m1", title: "Acme · Bruxelles", city: "Bruxelles", country: "Belgique", workLat: 50.84, workLng: 4.36 },
      { id: "m2", title: "Stage Montréal", city: "Montréal", country: "Canada", workLat: null, workLng: null },
    ];
    const cache = { [placeKey("Paris", "France")]: { lat: 48.85, lng: 2.35 }, [placeKey("Montréal", "Canada")]: null };
    const places = groupMapPlaces([opp("Paris", "France", "APPLIED"), opp("Bruxelles", "BE", "OFFER")], moves, cache);
    const byCity = Object.fromEntries(places.map((p) => [p.city, p]));
    expect(byCity.Bruxelles).toMatchObject({ opportunities: 1, offers: 1, moves: [{ id: "m1", title: "Acme · Bruxelles" }], lat: 50.84, lng: 4.36, pending: false });
    expect(byCity.Paris).toMatchObject({ lat: 48.85, lng: 2.35, pending: false });
    // Looked up and not found: no coordinates, not pending any more.
    expect(byCity["Montréal"]).toMatchObject({ lat: null, pending: false, opportunities: 0 });
    expect(places[0].city).toBe("Bruxelles");
  });

  it("links a place to its applications or its installation, and says what is there", () => {
    const href = placeApplicationsHref({ city: "Genève" });
    expect(parseListFilters(new URLSearchParams(href.split("?")[1]))).toMatchObject({ cities: ["Genève"], categories: ["APPLIED", "INTERVIEW", "OFFER", "WON"] });
    expect(placeHref({ city: "X", opportunities: 0, moves: [{ id: "m1", title: "A" }] })).toBe("/moves/m1");
    expect(placeHref({ city: "X", opportunities: 0, moves: [{ id: "m1", title: "A" }, { id: "m2", title: "B" }] })).toBe("/moves");
    expect(placeSummary({ applied: 2, interviews: 1, offers: 0, moves: [{ id: "m", title: "t" }] })).toBe("2 candidatures envoyées · 1 en entretien · 1 installation");
  });
});

describe("map places (database)", () => {
  beforeAll(async () => {
    await createTestDb();
  });

  it("lists sent applications and moves per city without waiting for geocoding", async () => {
    const a = await createOpportunity({ type: "JOB", title: "PM", organizationName: "Zefir", locationCity: "Bruxelles", locationCountry: "Belgique" }, USER);
    await changeStatus(a.opportunity!.id, { status: "APPLIED" }, USER);
    const b = await createOpportunity({ type: "JOB", title: "Data", organizationName: "Nord", locationCity: "bruxelles", locationCountry: "BE" }, USER);
    await changeStatus(b.opportunity!.id, { status: "HR_INTERVIEW" }, USER);
    await createOpportunity({ type: "JOB", title: "Idée", organizationName: "Sud", locationCity: "Marseille", locationCountry: "France" }, USER);
    await createMove({ title: "Installation Lisbonne", city: "Lisbonne", country: "Portugal" }, USER);

    const result = await getMapPlaces();
    expect(result.canLocate).toBe(false); // geocoding is always off in tests
    expect(result.places.map((p) => [p.city, p.opportunities, p.moves.length])).toEqual([
      ["Bruxelles", 2, 0],
      ["Lisbonne", 0, 1],
    ]);
    expect(result.pending).toBe(2);

    // Offline / disabled: nothing is learned, nothing breaks, places stay listed.
    const again = await locateMapPlaces();
    expect(again).toMatchObject({ progressed: false, pending: 2 });

    // The map's link finds the same applications, accents and case aside.
    const rows = await listOpportunities({ cities: ["BRUXELLES"], categories: ["APPLIED", "INTERVIEW", "OFFER", "WON"] });
    expect(rows.map((r) => r.title).sort()).toEqual(["Data", "PM"]);
  });
});
