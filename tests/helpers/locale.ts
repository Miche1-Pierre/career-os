/**
 * Server texts in a chosen language (French by default) without reading the settings, for tests that run without a
 * database:
 *
 *   vi.mock("@/server/i18n", async (importOriginal) => (await import("./helpers/locale")).frenchByDefault(importOriginal));
 *   setTestLocale("en"); // the « user's language » for the next calls
 */
import type { Locale } from "@/i18n/locales";
import type * as I18n from "@/server/i18n";

let current: Locale = "fr";

export function setTestLocale(locale: Locale) {
  current = locale;
}

export async function frenchByDefault(importOriginal: () => Promise<unknown>) {
  const actual = (await importOriginal()) as typeof I18n;
  const serverT = ((namespace: never, locale?: Locale) => actual.serverT(namespace, locale ?? current)) as typeof actual.serverT;
  return { ...actual, serverT, userLocale: async () => current, savedLocale: async () => current };
}
