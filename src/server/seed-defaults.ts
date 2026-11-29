/**
 * What Career OS creates in the database at first launch (pipeline stages, tags, saved views), in the user's
 * language. Read straight from the message files (`server.seed`), without next-intl: this module also runs in the
 * migration script, outside Next.js. See docs/I18N.md.
 */
import { eq } from "drizzle-orm";
import type { DBOrTx } from "@/server/db";
import { settings } from "@/server/db/schema";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/locales";
import frServer from "../../messages/fr/server.json";
import enServer from "../../messages/en/server.json";

type Seed = (typeof frServer)["seed"];
type TagId = keyof Seed["tags"];

const SEED: Record<Locale, Seed> = { fr: frServer.seed, en: enServer.seed };

const TAG_COLORS: [TagId, string][] = [
  ["healthTech", "teal"],
  ["ai", "violet"],
  ["product", "blue"],
  ["fullStack", "sky"],
  ["international", "amber"],
  ["france", "blue"],
  ["asia", "red"],
  ["remote", "green"],
  ["startup", "orange"],
  ["largeCompany", "slate"],
  ["bioinformatics", "pink"],
  ["master", "violet"],
  ["priority", "red"],
  ["software", "sky"],
];

const VIEW_TAGS: [keyof Seed["views"], TagId[]][] = [
  ["international", ["international"]],
  ["healthTech", ["healthTech"]],
  ["software", ["software", "fullStack"]],
  ["bioinformatics", ["bioinformatics"]],
];

/** Default label of a pipeline stage in a language (null for a key Career OS does not create). */
export function seedStageLabel(key: string, locale: Locale): string | null {
  return (SEED[locale].stages as Record<string, string>)[key] ?? null;
}

/** Default tags: [name, color]. */
export function seedTags(locale: Locale): [string, string][] {
  return TAG_COLORS.map(([id, color]) => [SEED[locale].tags[id], color]);
}

/** Default saved views, their tag filters named in the same language. */
export function seedViews(locale: Locale): { name: string; filters: { tags: string[] } }[] {
  return VIEW_TAGS.map(([id, tagIds]) => ({ name: SEED[locale].views[id], filters: { tags: tagIds.map((t) => SEED[locale].tags[t]) } }));
}

/** The same defaults in two languages, for renaming what the user never changed (`from` name → `to` name). */
export function seedRenames(from: Locale, to: Locale) {
  const pairs = (a: Record<string, string>, b: Record<string, string>) => new Map(Object.keys(a).filter((k) => a[k] !== b[k]).map((k) => [a[k], b[k]]));
  return {
    stages: Object.keys(SEED[from].stages).map((key) => ({ key, from: seedStageLabel(key, from)!, to: seedStageLabel(key, to)! })).filter((s) => s.from !== s.to),
    tags: pairs(SEED[from].tags, SEED[to].tags),
    views: pairs(SEED[from].views, SEED[to].views),
  };
}

/**
 * Language to create the defaults in, outside a request (migration at start-up): the one saved in the settings, else
 * CAREER_OS_LOCALE (set by an installer from the system language), else French. The welcome screen renames the
 * untouched defaults once the person's language is known (see relocalizeDefaults in bootstrap.ts).
 */
export async function seedLocale(tx: DBOrTx): Promise<Locale> {
  try {
    const [row] = await tx.select().from(settings).where(eq(settings.key, "general"));
    const language = (row?.value as { language?: unknown } | undefined)?.language;
    if (isLocale(language)) return language;
  } catch {
    // settings table not there yet
  }
  const fromEnv = process.env.CAREER_OS_LOCALE?.trim().toLowerCase().split(/[-_]/)[0];
  return isLocale(fromEnv) ? fromEnv : DEFAULT_LOCALE;
}

