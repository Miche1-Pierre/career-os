import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SHOTS, SITE_PAGES, addDays, applyFocus, cvSeed, focusValue, isoDay, outputPaths, sampleData, storeFile } from "../scripts/screens-data.mjs";

const root = path.resolve(__dirname, "..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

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

  it("writes the site's screens and the Store's", () => {
    expect(outputPaths(SHOTS.find((s) => s.name === "home")!)).toEqual({ site: "site/screens/home.webp", crop: null, store: "docs/store/images/01-home.png" });
    expect(outputPaths(SHOTS.find((s) => s.name === "cv-editor")!).crop).toBe("site/screens/cv-crop.webp");
    expect(outputPaths(SHOTS.find((s) => s.name === "contacts")!)).toEqual({ site: "site/screens/contacts.webp", crop: null, store: null });
  });

  it("makes exactly the screens the site shows, one set for both languages", () => {
    const made = new Set(SHOTS.flatMap((s) => [s.name, s.crop].filter(Boolean)));
    const files = fs.readdirSync(path.join(root, "site", "screens"));
    expect(files.filter((f) => !f.endsWith(".webp"))).toEqual([]);
    expect(new Set(files.map((f) => f.replace(/\.webp$/, "")))).toEqual(made);
    for (const page of SITE_PAGES) {
      const shown = [...read(page).matchAll(/(?:src|data-img)="\/screens\/([^"]+)\.webp"/g)].map((m) => m[1]);
      expect(shown.length).toBeGreaterThan(15);
      for (const name of shown) expect(made.has(name)).toBe(true);
    }
  });

  it("gives every feature button of both pages its zoom areas, the same in both languages", () => {
    const zones = (page: string) => Object.fromEntries([...read(page).matchAll(/<button\b[^>]*data-img="\/screens\/([^"]+)\.webp"[^>]*>/g)].map((m) => [m[1], m[0].match(/data-focus="([^"]*)"/)?.[1]]));
    const [fr, en] = SITE_PAGES.map(zones);
    expect(en).toEqual(fr);
    for (const value of Object.values(fr)) expect(value).toMatch(/^\d+,\d+,\d+,\d+(;\d+,\d+,\d+,\d+)*$/);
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

describe("the website, in French and English", () => {
  const pages = { fr: read("site/index.html"), en: read("site/en/index.html") };
  const count = (html: string, re: RegExp) => [...html.matchAll(re)].length;

  for (const [lang, html] of Object.entries(pages)) {
    it(`${lang}: language, alternates, switch and link previews`, () => {
      expect(html).toContain(`<html lang="${lang}">`);
      expect(html).toContain(`hreflang="fr" href="https://get-career-os.vercel.app/"`);
      expect(html).toContain(`hreflang="en" href="https://get-career-os.vercel.app/en"`);
      expect(html).toContain(`hreflang="x-default"`);
      expect(count(html, /<nav class="lang"/g)).toBeGreaterThanOrEqual(1);
      const og = html.match(/property="og:image" content="https:\/\/get-career-os\.vercel\.app(\/[^"]+)"/)?.[1];
      expect(og).toBe(lang === "fr" ? "/og.png" : "/en/og.png");
      expect(fs.existsSync(path.join(root, "site", og!))).toBe(true);
      expect(html).toMatch(/name="twitter:image" content="https:\/\/get-career-os\.vercel\.app\/(en\/)?og\.png"/);
    });

    it(`${lang}: every anchor points to something on the page`, () => {
      const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
      for (const [, anchor] of html.matchAll(/href="#([^"]+)"/g)) expect(ids.has(anchor), anchor).toBe(true);
      for (const [, target] of html.matchAll(/data-goto="([^"]+)"/g)) expect(html).toContain(`data-f="${target}"`);
    });

    it(`${lang}: the video loads only when asked, with its poster and captions`, () => {
      const video = html.match(/<video\b[^>]*>/)?.[0] ?? "";
      expect(video).toContain(`preload="none"`);
      expect(video).toContain("controls");
      expect(video).toMatch(/aria-label="[^"]+"/);
      for (const [, file] of html.matchAll(/(?:poster|src)="(\/media\/[^"]+)"/g)) expect(fs.existsSync(path.join(root, "site", file)), file).toBe(true);
    });

    it(`${lang}: Store, GitHub and documentation links`, () => {
      expect(html).toContain("https://apps.microsoft.com/detail/9NCQ7PFQVM2Q?mode=direct");
      expect(html).toContain("https://github.com/Miche1-Pierre/career-os");
      expect(html).toContain("https://github.com/Miche1-Pierre/career-os/blob/main/docs/README.md");
    });
  }

  it("says the same things in both languages", () => {
    const shape = (html: string) => ({
      features: [...html.matchAll(/data-f="([^"]+)"/g)].map((m) => m[1]),
      faq: count(html, /<details>/g),
      sections: count(html, /<section\b/g),
      steps: count(html, /class="start rv"/g),
    });
    expect(shape(pages.en)).toEqual(shape(pages.fr));
  });

  it("has a privacy page in each language, linked to each other", () => {
    const fr = read("site/confidentialite.html");
    const en = read("site/en/privacy.html");
    expect(fr).toContain(`href="/en/privacy"`);
    expect(en).toContain(`href="/confidentialite"`);
    expect(en).toContain(`<html lang="en">`);
    expect(pages.fr).toContain(`href="/confidentialite"`);
    expect(pages.en).toContain(`href="/en/privacy"`);
  });
});

describe("Microsoft Store package", () => {
  it("declares French first (the default), then English", () => {
    const manifest = fs.readFileSync(path.join(root, "packaging", "windows", "AppxManifest.xml"), "utf8");
    const languages = [...manifest.matchAll(/<Resource Language="([^"]+)"\s*\/>/g)].map((m) => m[1]);
    expect(languages).toEqual(["fr-FR", "en-US"]);
  });
});
