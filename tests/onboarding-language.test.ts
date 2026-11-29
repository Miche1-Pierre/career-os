import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/i18n", async (importOriginal) => (await import("./helpers/locale")).frenchByDefault(importOriginal));

import { createTestDb, useTempStorage } from "./helpers/db";
import { setTestLocale } from "./helpers/locale";
import { USER } from "@/server/context";
import { DATE_LOCALE, dateLocaleFor } from "@/i18n/locales";
import { getSettings, patchSettingsSection } from "@/server/services/settings";
import { completeOnboarding } from "@/server/services/onboarding";

describe("date format shown before a language is picked", () => {
  it("follows the interface while the French default is untouched", () => {
    expect(dateLocaleFor({ dateLocale: "fr-FR" }, "en")).toBe("en-GB");
    expect(dateLocaleFor({ dateLocale: "fr-FR" }, "fr")).toBe("fr-FR");
  });

  it("keeps a format chosen by hand, or the one that came with a picked language", () => {
    expect(dateLocaleFor({ dateLocale: "en-US" }, "fr")).toBe("en-US");
    expect(dateLocaleFor({ language: "fr", dateLocale: "fr-FR" }, "en")).toBe("fr-FR");
  });
});

describe("end of the welcome without a language picked", () => {
  beforeEach(async () => {
    useTempStorage();
    await createTestDb();
    setTestLocale("fr");
  });

  it("keeps the language the person saw, with its date format and the assistant's language", async () => {
    setTestLocale("en");
    await completeOnboarding({ firstName: "Sam" }, USER);
    const s = await getSettings();
    expect(s.general.language).toBe("en");
    expect(s.general.dateLocale).toBe(DATE_LOCALE.en);
    expect(s.ai.outputLanguage).toBe("en");
  });

  it("leaves a language already picked, and what was set by hand, as they are", async () => {
    await patchSettingsSection("general", { language: "fr", dateLocale: "de-CH" }, USER);
    setTestLocale("en");
    await completeOnboarding({}, USER);
    let s = await getSettings();
    expect(s.general.language).toBe("fr");
    expect(s.general.dateLocale).toBe("de-CH");

    await createTestDb();
    await patchSettingsSection("general", { dateLocale: "en-US" }, USER);
    await patchSettingsSection("ai", { outputLanguage: "auto" }, USER);
    await completeOnboarding({}, USER);
    s = await getSettings();
    expect(s.general.language).toBe("en");
    expect(s.general.dateLocale).toBe("en-US");
    expect(s.ai.outputLanguage).toBe("auto");
  });
});
