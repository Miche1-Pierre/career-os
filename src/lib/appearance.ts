/**
 * Display preferences (accent colour, font, text size, high contrast, reduced motion). Stored per browser in
 * localStorage, like the light/dark theme: they depend on the screen and the person in front of it, not on the data,
 * and they must be known before the first paint (an inline script in the root layout applies them, see
 * `APPEARANCE_BOOT_SCRIPT`). They become `data-*` attributes on <html>; the CSS in `globals.css` and `accents.css`
 * does the rest. Pure and client-safe.
 */

export const APPEARANCE_STORAGE_KEY = "careeros-appearance";

/** Steps of a Sparkle colour ramp (`--color-<ramp>-<step>` in globals.css). */
export const RAMP_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
export type RampStep = (typeof RAMP_STEPS)[number];

export interface AccentDef {
  key: string;
  label: string;
  /** Primitive palette of globals.css used for the `highlight` ramp. */
  ramp: string;
  /**
   * Light mode only: how many steps darker the strong shades (300 and up) are taken, for palettes whose middle shades
   * are too pale to carry white text (emerald, orange). The pale backgrounds (50 to 200) never move.
   */
  shift: number;
}

export const ACCENTS = [
  { key: "blue", label: "Bleu", ramp: "blue", shift: 0 },
  { key: "violet", label: "Violet", ramp: "violet", shift: 0 },
  { key: "green", label: "Vert", ramp: "emerald", shift: 1 },
  { key: "pink", label: "Rose", ramp: "pink", shift: 0 },
  { key: "orange", label: "Orange", ramp: "orange", shift: 1 },
  { key: "wine", label: "Bordeaux", ramp: "wine", shift: 1 },
  { key: "slate", label: "Ardoise", ramp: "gray", shift: 0 },
] as const satisfies readonly AccentDef[];
export type AccentKey = (typeof ACCENTS)[number]["key"];
export const DEFAULT_ACCENT: AccentKey = "blue";

export const FONTS = [
  { key: "standard", label: "Standard", description: "La police habituelle de l’app." },
  { key: "readable", label: "Lecture facilitée", description: "Des lettres plus distinctes (Atkinson Hyperlegible)." },
  { key: "dyslexic", label: "Dyslexie", description: "Des lettres lestées pour moins les confondre (OpenDyslexic)." },
] as const;
export type FontKey = (typeof FONTS)[number]["key"];

export const TEXT_SIZES = [
  { key: "normal", label: "Standard", scale: 1 },
  { key: "large", label: "Grand", scale: 1.125 },
  { key: "xlarge", label: "Très grand", scale: 1.25 },
] as const;
export type TextSizeKey = (typeof TEXT_SIZES)[number]["key"];

export interface AppearancePrefs {
  accent: AccentKey;
  font: FontKey;
  textSize: TextSizeKey;
  /** true / false when chosen; undefined = follow the system "more contrast" setting. */
  contrast?: boolean;
  /** true = fewer animations. The system "reduce motion" setting always applies on top (CSS media query). */
  reduceMotion?: boolean;
}

export const DEFAULT_APPEARANCE: AppearancePrefs = { accent: DEFAULT_ACCENT, font: "standard", textSize: "normal" };

const has = <T extends { key: string }>(list: readonly T[], key: unknown): key is T["key"] => typeof key === "string" && list.some((x) => x.key === key);

/** Whatever was stored (possibly garbage) → valid preferences. */
export function parseAppearance(raw: unknown): AppearancePrefs {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      value = null;
    }
  }
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    accent: has(ACCENTS, v.accent) ? v.accent : DEFAULT_APPEARANCE.accent,
    font: has(FONTS, v.font) ? v.font : DEFAULT_APPEARANCE.font,
    textSize: has(TEXT_SIZES, v.textSize) ? v.textSize : DEFAULT_APPEARANCE.textSize,
    ...(typeof v.contrast === "boolean" ? { contrast: v.contrast } : {}),
    ...(typeof v.reduceMotion === "boolean" ? { reduceMotion: v.reduceMotion } : {}),
  };
}

export interface SystemPrefs {
  prefersMoreContrast: boolean;
}

/** The attributes to put on <html>. Defaults are left out (except the accent, always set). */
export function appearanceAttributes(prefs: AppearancePrefs, system: SystemPrefs): Record<string, string> {
  const out: Record<string, string> = { "data-accent": prefs.accent };
  if (prefs.font !== "standard") out["data-font"] = prefs.font;
  if (prefs.textSize !== "normal") out["data-text-size"] = prefs.textSize;
  if (prefs.contrast ?? system.prefersMoreContrast) out["data-contrast"] = "high";
  if (prefs.reduceMotion) out["data-motion"] = "reduce";
  return out;
}

export const APPEARANCE_ATTRIBUTES = ["data-accent", "data-font", "data-text-size", "data-contrast", "data-motion"] as const;

/**
 * Same logic as `parseAppearance` + `appearanceAttributes`, as plain ES5 run in <head> before the first paint.
 * Kept in sync with them by tests/appearance.test.ts.
 */
export const APPEARANCE_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,p={};try{p=JSON.parse(localStorage.getItem(${JSON.stringify(APPEARANCE_STORAGE_KEY)})||"{}")||{}}catch(e){}if(typeof p!=="object")p={};var A=${JSON.stringify(ACCENTS.map((a) => a.key))},F=${JSON.stringify(FONTS.map((f) => f.key))},S=${JSON.stringify(TEXT_SIZES.map((s) => s.key))};d.setAttribute("data-accent",A.indexOf(p.accent)>-1?p.accent:${JSON.stringify(DEFAULT_ACCENT)});if(F.indexOf(p.font)>0)d.setAttribute("data-font",p.font);if(S.indexOf(p.textSize)>0)d.setAttribute("data-text-size",p.textSize);var c=typeof p.contrast==="boolean"?p.contrast:!!(window.matchMedia&&window.matchMedia("(prefers-contrast: more)").matches);if(c)d.setAttribute("data-contrast","high");if(p.reduceMotion===true)d.setAttribute("data-motion","reduce")}catch(e){}})()`;

// ---------------------------------------------------------------------------
// Accent ramps
// ---------------------------------------------------------------------------

export interface AccentMode {
  dark: boolean;
  highContrast: boolean;
}

const LAST = RAMP_STEPS.length - 1;
const clampIndex = (i: number) => Math.min(LAST, Math.max(0, i));

/**
 * Which primitive shade each `highlight-<step>` uses. Light: same step (strong shades darker with `shift`, and two
 * more steps in high contrast). Dark: the ramp is flipped like Sparkle's (50 ↔ 950), and high contrast takes the
 * strong shades two steps lighter so text and icons stand out on the dark background.
 */
export function accentRamp(accent: AccentDef, mode: AccentMode): Record<RampStep, RampStep> {
  const out = {} as Record<RampStep, RampStep>;
  RAMP_STEPS.forEach((step, i) => {
    const pale = i <= 2;
    const index = mode.dark ? (pale ? LAST - i : LAST - i - (mode.highContrast ? 2 : 0)) : pale ? i : i + accent.shift + (mode.highContrast ? 2 : 0);
    out[step] = RAMP_STEPS[clampIndex(index)];
  });
  return out;
}

/** Shades of the filled accent button (`variant="highlight"`, white label): top and bottom of its gradient. */
export function accentSolid(accent: AccentDef, mode: AccentMode): [RampStep, RampStep] {
  const base = mode.highContrast ? 7 : mode.dark ? 5 : 4;
  return [RAMP_STEPS[clampIndex(base + accent.shift)], RAMP_STEPS[clampIndex(base + 1 + accent.shift)]];
}

function accentBlock(selector: string, accent: AccentDef, mode: AccentMode): string {
  const ramp = accentRamp(accent, mode);
  const [from, to] = accentSolid(accent, mode);
  const v = (step: RampStep) => `var(--color-${accent.ramp}-${step})`;
  const lines = RAMP_STEPS.map((step) => `  --sp-highlight-${step}: ${v(ramp[step])};`);
  // The focus ring follows the accent in both themes.
  lines.push(`  --sp-highlight-solid-from: ${v(from)};`, `  --sp-highlight-solid-to: ${v(to)};`, `  --ring: ${v(ramp[500])};`);
  return `${selector} {\n${lines.join("\n")}\n}`;
}

/** Contents of `src/app/accents.css` (regenerate with `npx tsx scripts/gen-accent-css.ts`; a test checks it). */
export function accentStylesheet(): string {
  const blocks = ACCENTS.flatMap((a) => {
    const sel = `[data-accent="${a.key}"]`;
    return [
      accentBlock(`:root${sel}`, a, { dark: false, highContrast: false }),
      accentBlock(`:root.dark${sel}`, a, { dark: true, highContrast: false }),
      accentBlock(`:root${sel}[data-contrast="high"]`, a, { dark: false, highContrast: true }),
      accentBlock(`:root.dark${sel}[data-contrast="high"]`, a, { dark: true, highContrast: true }),
    ];
  });
  return `/* Generated from src/lib/appearance.ts by scripts/gen-accent-css.ts: do not edit by hand. */\n/* Accent colour chosen in Paramètres → Apparence: remaps the \`highlight\` ramp (light, dark, high contrast). */\n\n${blocks.join("\n\n")}\n`;
}

/** Swatch colour of an accent in the settings (its button colour in light mode). */
export function accentSwatch(accent: AccentDef): string {
  return `var(--color-${accent.ramp}-${accentSolid(accent, { dark: false, highContrast: false })[1]})`;
}
