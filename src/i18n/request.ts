/**
 * next-intl request configuration (no locale in the URL: Career OS is a personal app on the user's own computer).
 * The language is the one chosen in Paramètres → Général (or at the first launch); before that choice, the browser's
 * languages decide, then CAREER_OS_LOCALE (set by an installer from the system language), then French.
 */
import { headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { getSettings } from "@/server/services/settings";
import { DEFAULT_LOCALE, isLocale, negotiateLocale, type Locale } from "./locales";

export async function resolveLocale(): Promise<Locale> {
  try {
    const settings = await getSettings();
    if (isLocale(settings.general.language)) return settings.general.language;
  } catch {
    // Database not ready (first start, migrations): fall back to the browser's languages.
  }
  try {
    const fromBrowser = negotiateLocale((await headers()).get("accept-language"));
    if (fromBrowser) return fromBrowser;
  } catch {
    // Outside a request (scripts, background jobs).
  }
  const fromEnv = process.env.CAREER_OS_LOCALE?.trim().toLowerCase().split(/[-_]/)[0];
  return isLocale(fromEnv) ? fromEnv : DEFAULT_LOCALE;
}

export async function loadMessages(locale: Locale) {
  return (await import(`../../messages/${locale}/index.ts`)).default;
}

export default getRequestConfig(async () => {
  const locale = await resolveLocale();
  return { locale, messages: await loadMessages(locale) };
});
