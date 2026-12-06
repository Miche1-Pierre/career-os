import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACCENTS,
  APPEARANCE_BOOT_SCRIPT,
  APPEARANCE_STORAGE_KEY,
  DEFAULT_APPEARANCE,
  accentRamp,
  accentSolid,
  accentStylesheet,
  appearanceAttributes,
  parseAppearance,
  type AccentDef,
  type AppearancePrefs,
  type RampStep,
} from "@/lib/appearance";
import { WHITE, contrastRatio, parseOklch, type Oklch } from "@/lib/contrast";

const root = path.resolve(__dirname, "..");
const globals = readFileSync(path.join(root, "src/app/globals.css"), "utf8");

/** Primitive palettes of globals.css: --color-<ramp>-<step>: oklch(...). */
const palette: Record<string, Record<string, Oklch>> = {};
for (const m of globals.matchAll(/--color-([a-z]+)-(\d+):\s*(oklch\([^)]*\))/g)) {
  const c = parseOklch(m[3]);
  if (c) (palette[m[1]] ??= {})[m[2]] = c;
}
const darkBackground = parseOklch(globals.match(/\.dark \{[\s\S]*?--background:\s*(oklch\([^)]*\))/)![1])!;
const color = (a: AccentDef, step: RampStep) => {
  const c = palette[a.ramp]?.[String(step)];
  if (!c) throw new Error(`Missing --color-${a.ramp}-${step} in globals.css`);
  return c;
};

describe("contrast helpers", () => {
  it("parses oklch and gives WCAG ratios", () => {
    expect(parseOklch("oklch(59.5% 0.1756 252.9)")).toEqual([0.595, 0.1756, 252.9]);
    expect(parseOklch("#fff")).toBeNull();
    expect(contrastRatio(WHITE, [0, 0, 0])).toBeCloseTo(21, 0);
    expect(contrastRatio(WHITE, WHITE)).toBeCloseTo(1, 5);
  });
});

describe("accent palette", () => {
  it("only uses ramps that exist in globals.css", () => {
    for (const a of ACCENTS) for (const step of [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const) expect(() => color(a, step)).not.toThrow();
  });

  it.each(ACCENTS.map((a) => [a.key, a] as const))("%s stays legible in light and dark mode", (_label, a) => {
    // Normal: the filled button keeps Sparkle's look (≥ 3:1, large/bold UI text), chips and links are readable.
    const light = accentRamp(a, { dark: false, highContrast: false });
    const [from, to] = accentSolid(a, { dark: false, highContrast: false });
    expect(contrastRatio(WHITE, color(a, to))).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(WHITE, color(a, from))).toBeGreaterThanOrEqual(2.4);
    expect(contrastRatio(color(a, light[700]), color(a, light[50]))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(color(a, light[600]), WHITE)).toBeGreaterThanOrEqual(3);

    const dark = accentRamp(a, { dark: true, highContrast: false });
    const [dFrom] = accentSolid(a, { dark: true, highContrast: false });
    expect(contrastRatio(WHITE, color(a, dFrom))).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(color(a, dark[700]), color(a, dark[50]))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(color(a, dark[500]), darkBackground)).toBeGreaterThanOrEqual(3);
  });

  it.each(ACCENTS.map((a) => [a.key, a] as const))("%s reaches WCAG AA (4.5:1) in high contrast", (_label, a) => {
    for (const dark of [false, true]) {
      const ramp = accentRamp(a, { dark, highContrast: true });
      const [from, to] = accentSolid(a, { dark, highContrast: true });
      expect(contrastRatio(WHITE, color(a, from))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(WHITE, color(a, to))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(color(a, ramp[700]), color(a, ramp[50]))).toBeGreaterThanOrEqual(7);
      const background = dark ? darkBackground : WHITE;
      expect(contrastRatio(color(a, ramp[600]), background)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(color(a, ramp[500]), background)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps the pale backgrounds in place and flips the ramp in dark mode", () => {
    const blue = ACCENTS[0];
    expect(accentRamp(blue, { dark: false, highContrast: false })).toMatchObject({ 50: 50, 500: 500, 950: 950 });
    expect(accentRamp(blue, { dark: true, highContrast: false })).toMatchObject({ 50: 950, 500: 500, 950: 50 });
    expect(accentRamp(blue, { dark: false, highContrast: true })).toMatchObject({ 50: 50, 200: 200, 500: 700 });
  });

  it("src/app/accents.css is generated from the palette (run `npx tsx scripts/gen-accent-css.ts`)", () => {
    const file = readFileSync(path.join(root, "src/app/accents.css"), "utf8").replace(/\r\n/g, "\n");
    expect(file).toBe(accentStylesheet());
    expect(globals).toContain('@import "./accents.css";');
  });
});

describe("form fields on tinted cards", () => {
  /** Custom properties of the globals.css block `selector {` that declares `marker` (several `:root {` blocks exist). */
  const block = (selector: string, marker: string): Record<string, string> => {
    for (const m of globals.matchAll(/(?:^|\n)([^\n{]+?)\s*\{([^{}]*)\}/g)) {
      if (m[1].trim() !== selector || !m[2].includes(marker)) continue;
      return Object.fromEntries([...m[2].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((d) => [d[1], d[2].trim()]));
    }
    throw new Error(`No "${selector}" block with ${marker} in globals.css`);
  };
  const root = block(":root", "--input:");
  const dark = block(".dark", "--input:");
  const highContrast = block(':root[data-contrast="high"]', "--input:");
  const darkHighContrast = block(':root.dark[data-contrast="high"]', "--input:");

  /** Value of a token, looked up through `var()` in the given blocks (first wins), down to a palette colour. */
  const resolve = (name: string, ...blocks: Record<string, string>[]): Oklch => {
    const value = blocks.find((b) => name in b)?.[name];
    if (!value) throw new Error(`${name} is not defined`);
    const direct = parseOklch(value);
    if (direct) return direct;
    const ref = value.match(/^var\((--[\w-]+)\)$/)?.[1];
    if (!ref) throw new Error(`${name}: cannot read ${value}`);
    const primitive = ref.match(/^--color-([a-z]+)-(\d+)$/);
    if (primitive && palette[primitive[1]]?.[primitive[2]]) return palette[primitive[1]][primitive[2]];
    return resolve(ref, ...blocks);
  };

  it.each([
    ["light", [root]],
    ["dark", [dark, root]],
  ] as const)("fields and their border stand out on a %s card", (_mode, blocks) => {
    const card = resolve("--card", ...blocks);
    const field = resolve("--field", ...blocks);
    const border = resolve("--input", ...blocks);
    const focus = resolve("--border-form-active", ...blocks);
    // The field border used to be 1.4:1 on the card (light) and the field took the card's tint (dark).
    expect(contrastRatio(border, card)).toBeGreaterThanOrEqual(2.3);
    expect(contrastRatio(border, field)).toBeGreaterThanOrEqual(2.4);
    expect(contrastRatio(field, card)).toBeGreaterThan(1.02);
    // Focus stays clearly darker (light) / lighter (dark) than the idle border.
    expect(contrastRatio(focus, card)).toBeGreaterThan(contrastRatio(border, card) + 1.5);
  });

  it("the light field is the base white background", () => {
    expect(resolve("--field", root)).toEqual(resolve("--background", root));
    expect(resolve("--field", root)).toEqual(WHITE);
  });

  it.each([
    ["light", [highContrast, root]],
    // Both high-contrast blocks match in dark mode (the dark one is more specific), then .dark, then :root.
    ["dark", [darkHighContrast, highContrast, dark, root]],
  ] as const)("high contrast: field borders reach 3:1 on a %s card", (_mode, blocks) => {
    expect(contrastRatio(resolve("--input", ...blocks), resolve("--card", ...blocks))).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(resolve("--input", ...blocks), resolve("--field", ...blocks))).toBeGreaterThanOrEqual(3);
  });
});

describe("display preferences", () => {
  it("parses garbage into valid preferences", () => {
    expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance("not json")).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance({ accent: "neon", font: "comic", textSize: 9, contrast: "yes" })).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance(JSON.stringify({ accent: "violet", font: "readable", textSize: "xlarge", contrast: false, reduceMotion: true }))).toEqual({
      accent: "violet",
      font: "readable",
      textSize: "xlarge",
      contrast: false,
      reduceMotion: true,
    });
  });

  it("turns preferences into attributes, following the system contrast until chosen", () => {
    expect(appearanceAttributes(DEFAULT_APPEARANCE, { prefersMoreContrast: false })).toEqual({ "data-accent": "blue" });
    expect(appearanceAttributes(DEFAULT_APPEARANCE, { prefersMoreContrast: true })).toEqual({ "data-accent": "blue", "data-contrast": "high" });
    expect(appearanceAttributes({ ...DEFAULT_APPEARANCE, contrast: false }, { prefersMoreContrast: true })).toEqual({ "data-accent": "blue" });
    expect(appearanceAttributes({ accent: "green", font: "dyslexic", textSize: "large", contrast: true, reduceMotion: true }, { prefersMoreContrast: false })).toEqual({
      "data-accent": "green",
      "data-font": "dyslexic",
      "data-text-size": "large",
      "data-contrast": "high",
      "data-motion": "reduce",
    });
  });

  /** Runs the inline <head> script against a fake document, like the browser does before the first paint. */
  function runBootScript(stored: string | null, prefersMoreContrast = false, throwOnStorage = false) {
    const attrs: Record<string, string> = {};
    const window = {
      matchMedia: (q: string) => ({ matches: q.includes("contrast") && prefersMoreContrast }),
    };
    const document = { documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) } };
    const localStorage = {
      getItem: (k: string) => {
        if (throwOnStorage) throw new Error("blocked");
        return k === APPEARANCE_STORAGE_KEY ? stored : null;
      },
    };
    new Function("window", "document", "localStorage", APPEARANCE_BOOT_SCRIPT)(window, document, localStorage);
    return attrs;
  }

  const cases: (AppearancePrefs | string | null)[] = [
    null,
    "{broken",
    '"a string"',
    { accent: "pink", font: "standard", textSize: "normal" },
    { accent: "slate", font: "readable", textSize: "xlarge", reduceMotion: true },
    { accent: "orange", font: "dyslexic", textSize: "large", contrast: true },
    { accent: "violet", font: "standard", textSize: "normal", contrast: false },
  ];

  it.each(cases.map((c) => [JSON.stringify(c), c] as const))("boot script matches appearanceAttributes for %s", (_name, c) => {
    const stored = c === null ? null : typeof c === "string" ? c : JSON.stringify(c);
    for (const prefersMoreContrast of [false, true]) {
      expect(runBootScript(stored, prefersMoreContrast)).toEqual(appearanceAttributes(parseAppearance(stored), { prefersMoreContrast }));
    }
  });

  it("boot script survives blocked storage", () => {
    expect(runBootScript(null, false, true)).toEqual({ "data-accent": "blue" });
  });
});
