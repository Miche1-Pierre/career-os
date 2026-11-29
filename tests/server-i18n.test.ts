import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/services/settings", () => ({ getSettings: vi.fn(async () => ({ general: { language: undefined } })) }));

describe("server translations", () => {
  afterEach(() => {
    delete process.env.CAREER_OS_LOCALE;
    vi.resetModules();
  });

  it("translates in a given language", async () => {
    const { serverT } = await import("@/server/i18n");
    expect((await serverT("common", "en"))("save")).toBe("Save");
    expect((await serverT("common", "fr"))("save")).toBe("Enregistrer");
  });

  it("outside a request, uses the saved language, then CAREER_OS_LOCALE, then French", async () => {
    const { savedLocale } = await import("@/server/i18n");
    expect(await savedLocale()).toBe("fr");
    process.env.CAREER_OS_LOCALE = "en-GB";
    expect(await savedLocale()).toBe("en");
    const settings = await import("@/server/services/settings");
    vi.mocked(settings.getSettings).mockResolvedValueOnce({ general: { language: "fr" } } as never);
    expect(await savedLocale()).toBe("fr");
  });

  it("userLocale falls back to the saved language when there is no request", async () => {
    process.env.CAREER_OS_LOCALE = "en";
    const { userLocale } = await import("@/server/i18n");
    expect(await userLocale()).toBe("en");
  });
});
