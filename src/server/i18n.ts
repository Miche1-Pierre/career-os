/**
 * The user's language on the server, inside or outside a request, and a translator for server-produced text (errors
 * shown in toasts, titles built by services, exports, seeded defaults…). See docs/I18N.md.
 *
 *   const t = await serverT("server.errors");   // in a request: the request's language
 *   t("notFound")
 *   const t = await serverT("server.seed", "en"); // a given language (seeding, exports for a chosen language)
 *
 * Inside a request the language comes from next-intl (`src/i18n/request.ts`: settings, then browser). Outside one
 * (background jobs, scheduled research, MCP tools called by an external client) it comes from the settings, then
 * CAREER_OS_LOCALE, then French.
 */
import { createTranslator, type NamespaceKeys, type NestedKeyOf } from "next-intl";
import { getSettings } from "@/server/services/settings";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/locales";
import { loadMessages } from "@/i18n/request";
import type messagesFr from "../../messages/fr/index";

type Messages = typeof messagesFr;

/** Language of the current request if there is one, else the user's saved language. */
export async function userLocale(): Promise<Locale> {
  try {
    const { getLocale } = await import("next-intl/server");
    const locale = await getLocale();
    if (isLocale(locale)) return locale;
  } catch {
    // Not in a request (or next-intl not configured for this call): use the settings below.
  }
  return savedLocale();
}

/** The language saved in the settings (no request needed), then CAREER_OS_LOCALE, then French. */
export async function savedLocale(): Promise<Locale> {
  try {
    const settings = await getSettings();
    if (isLocale(settings.general.language)) return settings.general.language;
  } catch {
    // database not ready
  }
  const fromEnv = process.env.CAREER_OS_LOCALE?.trim().toLowerCase().split(/[-_]/)[0];
  return isLocale(fromEnv) ? fromEnv : DEFAULT_LOCALE;
}

const cache = new Map<Locale, Messages>();
async function messagesFor(locale: Locale): Promise<Messages> {
  let m = cache.get(locale);
  if (!m) {
    m = (await loadMessages(locale)) as Messages;
    // In development the message files change while the server runs: read them again each time.
    if (process.env.NODE_ENV === "production") cache.set(locale, m);
  }
  return m;
}

/**
 * A translator for one namespace ("server.errors", "server.services.today"…), in the given language or the user's.
 * Same API as next-intl's `t` (ICU plurals, placeholders).
 */
export async function serverT<N extends NamespaceKeys<Messages, NestedKeyOf<Messages>>>(namespace: N, locale?: Locale) {
  const lang = locale ?? (await userLocale());
  return createTranslator<Messages, N>({ locale: lang, messages: await messagesFor(lang), namespace });
}

/** The translator `serverT` returns for a namespace (to pass one to a helper). */
export type ServerT<N extends NamespaceKeys<Messages, NestedKeyOf<Messages>>> = Awaited<ReturnType<typeof serverT<N>>>;
