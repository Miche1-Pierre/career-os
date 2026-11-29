/**
 * Texts of the assistant shown to the user (states in Settings → Assistant IA, « Tester » results, errors, quota), in
 * the user's language (messages `server.ai.*`). Prompts stay as they are: they speak to the model, and are only told
 * which language to answer in (`aiOutputLanguage`).
 */
import type { Locale } from "@/i18n/locales";
import type { AppSettings } from "@/lib/settings-schema";
import { serverT, userLocale, type ServerT } from "@/server/i18n";

export type AiT = ServerT<"server.ai">;

/** Translator for `server.ai`, in the given language or the user's. */
export function aiT(locale?: Locale): Promise<AiT> {
  return serverT("server.ai", locale);
}

/**
 * Language the assistant writes in. The setting follows the interface language when the person changes it; until the
 * person has chosen an interface language (the browser's decides), the untouched default follows the interface too.
 */
export async function aiOutputLanguage(settings: Pick<AppSettings, "general" | "ai">): Promise<AppSettings["ai"]["outputLanguage"]> {
  if (!settings.general.language && settings.ai.outputLanguage === "fr") return userLocale();
  return settings.ai.outputLanguage;
}
