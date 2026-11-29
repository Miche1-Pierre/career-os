/**
 * Languages of the interface. Client-safe (no server import): used by the language pickers, the settings schema and the
 * server-side resolution in `request.ts`. French is the source language: every text is written in French first and
 * `messages/en` mirrors `messages/fr` key for key (see docs/I18N.md).
 */
export const LOCALES = ["fr", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "fr";

/** Each language named in itself, as the pickers show it. */
export const LOCALE_LABEL: Record<Locale, string> = { fr: "Français", en: "English" };

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** Date and number formatting that goes with each language (the user can still change it in Paramètres → Général). */
export const DATE_LOCALE: Record<Locale, string> = { fr: "fr-FR", en: "en-GB" };

/**
 * The date format to show: the saved one, except the untouched default (French) while no language was ever picked,
 * which follows the interface (an English browser gets English dates).
 */
export function dateLocaleFor(general: { language?: string; dateLocale: string }, interfaceLocale: Locale): string {
  if (general.language || general.dateLocale !== DATE_LOCALE[DEFAULT_LOCALE]) return general.dateLocale;
  return DATE_LOCALE[interfaceLocale];
}

/**
 * Best supported language for an Accept-Language header ("en-US,en;q=0.9,fr;q=0.8"), or null. Used only until the
 * person picks a language (first launch).
 */
export function negotiateLocale(acceptLanguage: string | null | undefined): Locale | null {
  if (!acceptLanguage) return null;
  const ranked = acceptLanguage
    .split(",")
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      return { base: tag.trim().toLowerCase().split("-")[0], q: q ? Number(q.slice(2)) || 0 : 1, index };
    })
    .filter((x) => x.base && x.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);
  for (const { base } of ranked) if (isLocale(base)) return base;
  return null;
}
