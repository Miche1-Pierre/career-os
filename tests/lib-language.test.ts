import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb } from "./helpers/db";
import { settings } from "@/server/db/schema";
import { getSettings, invalidateSettingsCache, updateSettingsSection } from "@/server/services/settings";
import { relocalizeDefaults } from "@/server/bootstrap";
import { serverT } from "@/server/i18n";
import { USER } from "@/server/context";
import { defaultBudget, fitIssueText, listingFit } from "@/lib/relocation";
import { moveFromOffer } from "@/lib/offer";
import { countryLabel } from "@/lib/trusted-sources";
import { icsFileName } from "@/lib/ics";

describe("defaults the person never saved follow the language of the first launch", () => {
  it("English checklists and email templates for a database created in English", async () => {
    await createTestDb({ locale: "en" });
    const s = await getSettings();
    expect(s.templates.JOB[0].title).toBe("Read the job posting");
    expect(s.emailTemplates.every((t) => t.language === "en")).toBe(true);
    expect(s.emailTemplates.map((t) => t.id)).toContain("program-follow-up-en");
  });

  it("French ones for a French database, and the welcome's language switch moves them along", async () => {
    const { db } = await createTestDb();
    expect((await getSettings()).templates.JOB[0].title).toBe("Lire la fiche de poste");
    await relocalizeDefaults(db as never, "en");
    invalidateSettingsCache();
    expect((await getSettings()).templates.JOB[0].title).toBe("Read the job posting");
  });

  it("never rewrites what the person saved", async () => {
    const { db } = await createTestDb({ locale: "en" });
    const mine = { ...(await getSettings()).templates, JOB: [{ title: "Ma propre étape", kind: "CHECKLIST" as const, autoRule: null, when: null }] };
    await updateSettingsSection("templates", mine, USER);
    const saved = await getSettings();
    expect(saved.templates.JOB).toEqual([{ title: "Ma propre étape", kind: "CHECKLIST", autoRule: null, when: null }]);
    const [row] = await db.select().from(settings).where(eq(settings.key, "emailTemplates"));
    expect(row).toBeUndefined();
  });
});

describe("texts made by src/lib, in the user's language", () => {
  it("budget lines, income note, fit issues, country names and the calendar file", async () => {
    expect(defaultBudget(0, "en").lines.map((l) => l.label)).toEqual(["Phone", "Sport", "Leisure and extras"]);
    expect(defaultBudget(0).lines[0].label).toBe("Téléphone");
    expect(moveFromOffer({ salaryNet: 1800, period: "MONTH" }, {}, "en").budget?.incomeNote).toBe("Monthly net pay from the offer");
    const issues = listingFit(
      { rent: 900, charges: 100, allInclusive: false, availableFrom: "2027-02-01", minLeaseMonths: 12, furnished: "NO", distanceKm: 1 },
      { arrivalDate: "2027-01-04", departureDate: "2027-07-02", housingTarget: 800, walkThresholdKm: 2 },
    );
    const en = await serverT("moves.issues", "en");
    const fr = await serverT("moves.issues", "fr");
    expect(issues.map((i) => fitIssueText(i, en))).toEqual(["Available on 2027-02-01, after you arrive", "Minimum lease 12 months (6-month stay)", "Unfurnished", "Over budget (+200)"]);
    expect(issues.map((i) => fitIssueText(i, fr))).toEqual(issues.map((i) => i.label));
    expect(countryLabel("EU", "en")).toBe("European Union");
    expect(countryLabel("GB", "en")).toBe("United Kingdom");
    expect(icsFileName("fr")).toBe("career-os-agenda.ics");
  });
});
