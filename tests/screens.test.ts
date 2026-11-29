import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SHOTS, SITE_PAGE, addDays, applyFocus, cvSeed, focusValue, isoDay, outputPaths, sampleData, storeFile } from "../scripts/screens-data.mjs";

const root = path.resolve(__dirname, "..");

describe("screens: what is captured and where it goes", () => {
  it("has exactly 10 Store screenshots, numbered 1 to 10, and unique names", () => {
    const store = SHOTS.flatMap((s) => (s.store ? [s.store] : []));
    expect(store.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(SHOTS.map((s) => s.name)).size).toBe(SHOTS.length);
  });

  it("names the Store files like the listing expects", () => {
    expect(storeFile({ name: "home", store: 1 })).toBe("01-home.png");
    expect(storeFile({ name: "inbox-item", store: 4, storeName: "to-sort" })).toBe("04-to-sort.png");
    expect(storeFile({ name: "contacts" })).toBeNull();
  });

  it("writes the site's screens, the Store's and the link preview", () => {
    expect(outputPaths(SHOTS.find((s) => s.name === "home")!)).toEqual({ site: "site/screens/home.webp", crop: null, store: "docs/store/images/01-home.png", og: "site/og.png" });
    expect(outputPaths(SHOTS.find((s) => s.name === "cv-editor")!).crop).toBe("site/screens/cv-crop.webp");
    expect(outputPaths(SHOTS.find((s) => s.name === "contacts")!)).toEqual({ site: "site/screens/contacts.webp", crop: null, store: null, og: null });
  });

  it("makes every screen the site shows, under the same name (drop-in replacements)", () => {
    const html = fs.readFileSync(path.join(root, SITE_PAGE), "utf8");
    const made = new Set(SHOTS.flatMap((s) => [s.name, s.crop].filter(Boolean)));
    const shown = [...html.matchAll(/(?:src|data-img)="\/screens\/([a-z-]+)\.webp"/g)].map((m) => m[1]);
    expect(shown.length).toBeGreaterThan(15);
    // The welcome step's picture is not a screen of the app with its examples.
    for (const name of shown.filter((n) => !n.startsWith("welcome"))) expect(made.has(name)).toBe(true);
  });
});

describe("screens: zoom areas of the site", () => {
  it("formats areas as x,y,w,h joined by ;", () => {
    expect(focusValue([{ x: 280.4, y: 101.6, width: 741, height: 208.2 }, null, { x: -3, y: 10, width: 5, height: 5 }])).toBe("280,102,741,208;0,10,5,5");
  });

  it("updates the buttons of a screen and leaves the others alone", () => {
    const html = [
      `<button class="fx-pill" data-f="tableau" data-img="/screens/board.webp" data-focus="1,2,3,4" data-alt="x">Board</button>`,
      `<button class="fx-pill" data-f="carte" data-img="/screens/move-map.webp" data-alt="y">Map</button>`,
      `<button class="fx-pill" data-f="stats" data-img="/screens/analytics.webp" data-focus="9,9,9,9">Stats</button>`,
    ].join("\n");
    const { html: out, changed } = applyFocus(html, { board: "10,20,30,40", "move-map": "5,6,7,8" });
    expect(out).toContain(`data-img="/screens/board.webp" data-focus="10,20,30,40"`);
    expect(out).toContain(`data-img="/screens/move-map.webp" data-alt="y" data-focus="5,6,7,8">Map`);
    expect(out).toContain(`data-focus="9,9,9,9"`);
    expect(changed.sort()).toEqual(["board", "move-map"]);
    expect(applyFocus(out, { board: "10,20,30,40" }).changed).toEqual([]);
  });
});

describe("screens: sample data", () => {
  it("counts days in the calendar, whatever the time zone", () => {
    expect(addDays("2026-11-29", 42)).toBe("2027-01-10");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(isoDay(new Date("2026-11-29T23:30:00Z"), "Europe/Paris")).toBe("2026-11-30");
  });

  it("dates everything from today, and places every home on the map", () => {
    const data = sampleData("2026-11-29");
    expect(data.paris.move.arrivalDate).toBe("2027-01-10");
    expect(data.offer.decisionDeadline).toBe("2026-12-04");
    expect(data.paris.listings.every((l) => typeof l.lat === "number" && typeof l.lng === "number")).toBe(true);
    expect(sampleData("2027-06-01").paris.move.arrivalDate).toBe("2027-07-13");
  });

  it("builds a CV whose sections only use entries it defines", () => {
    const seed = cvSeed();
    const keys = new Set(seed.entries.map((e) => e.key));
    for (const v of seed.variants) for (const s of v.sections) if (s.kind === "ENTRIES") for (const k of s.entries ?? []) expect(keys.has(k)).toBe(true);
  });
});

describe("Microsoft Store package", () => {
  it("declares French first (the default), then English", () => {
    const manifest = fs.readFileSync(path.join(root, "packaging", "windows", "AppxManifest.xml"), "utf8");
    const languages = [...manifest.matchAll(/<Resource Language="([^"]+)"\s*\/>/g)].map((m) => m[1]);
    expect(languages).toEqual(["fr-FR", "en-US"]);
  });
});
