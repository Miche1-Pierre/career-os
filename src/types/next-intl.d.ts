// Typed messages: every t("…") key is checked against the French messages (the source language), so a missing or
// misspelled key fails `npm run typecheck`. messages/en must mirror the same keys (tests/i18n.test.ts).
import type messages from "../../messages/fr/index";
import type { Locale } from "@/i18n/locales";

declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof messages;
  }
}
