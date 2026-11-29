import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { createTestDb, useTempStorage } from "./helpers/db";
import { USER } from "@/server/context";
import * as s from "@/server/db/schema";
import { TRUSTED_SEEDS, TRUSTED_SEED_ENTRIES, trustedSeeds, type TrustedSeed } from "@/lib/trusted-sources-seed";
import { forgetTrustedSourcesState, listTrustedSources, prepareTrustedSources, removeTrustedSource, seedTrustedSources } from "@/server/services/trusted-sources";
import { getSettings, patchSettingsSection } from "@/server/services/settings";
import { deleteDemoData, seedDemoData } from "@/server/services/demo";
import { demoContent } from "@/server/services/demo-content";
import { DEFAULT_CHECKLISTS } from "@/lib/settings-schema";

let db: Awaited<ReturnType<typeof createTestDb>>["db"];
async function fresh() {
  forgetTrustedSourcesState();
  ({ db } = await createTestDb());
}
const setLanguage = async (language: "fr" | "en") => patchSettingsSection("general", { ...(await getSettings()).general, language }, USER);

beforeAll(() => {
  useTempStorage();
});

describe("suggested trusted sources in English", () => {
  it("has an English note for every suggestion, same addresses and keys", () => {
    const en = trustedSeeds("en");
    expect(trustedSeeds("fr")).toEqual(TRUSTED_SEEDS);
    expect(en.map(({ key, country, url, categories, nature }) => ({ key, country, url, categories, nature }))).toEqual(
      TRUSTED_SEEDS.map(({ key, country, url, categories, nature }) => ({ key, country, url, categories, nature })),
    );
    for (const [i, seed] of en.entries()) {
      expect(seed.note, seed.key).not.toBe(TRUSTED_SEEDS[i].note);
      expect(seed.note).not.toMatch(/—|’/);
      expect(seed.name.trim().length).toBeGreaterThan(0);
    }
    // Only official English names replace the French ones.
    expect(en.find((x) => x.key === "EU:youreurope")?.name).toBe("Your Europe");
    expect(en.find((x) => x.key === "FR:francetravail")?.name).toBe("France Travail");
    expect(TRUSTED_SEED_ENTRIES).toHaveLength(TRUSTED_SEEDS.length);
    expect(TRUSTED_SEEDS.some((x) => "en" in x)).toBe(false);
  });

  describe("seeding (database)", () => {
    beforeEach(fresh);

    it("writes the suggestions in the user's language, once, and never re-adds a removed one", async () => {
      await setLanguage("en");
      const first = await prepareTrustedSources();
      expect(first.seeded).toBe(TRUSTED_SEEDS.length);
      const fr = await listTrustedSources({ country: "FR" });
      expect(fr.map((x) => x.note)).toEqual(trustedSeeds("en").filter((x) => x.country === "FR").map((x) => x.note));
      const eu = await listTrustedSources({ country: "EU" });
      expect(eu.map((x) => x.name)).toContain("Your Europe");

      await removeTrustedSource(fr[0].id, USER);
      expect(await seedTrustedSources()).toBe(0);
      expect((await listTrustedSources({ country: "FR" })).some((x) => x.id === fr[0].id)).toBe(false);

      // Switching to French later: rows already there keep their text, a new suggestion comes in French.
      await setLanguage("fr");
      expect(await prepareTrustedSources()).toEqual({ seeded: 0, migrated: 0 });
      const extra: TrustedSeed = { key: "FR:test-new", country: "FR", name: "Nouveau", url: "https://www.example.gouv.fr/", categories: ["JOBS"], nature: "OFFICIAL", note: "Une nouvelle source." };
      expect(await seedTrustedSources(db as never, [...trustedSeeds("fr"), extra])).toBe(1);
      const after = await listTrustedSources({ country: "FR" });
      expect(after.at(-1)?.note).toBe("Une nouvelle source.");
      expect(after.find((x) => x.id === fr[1].id)?.note).toBe(fr[1].note);
    });

    it("writes them in French by default", async () => {
      await prepareTrustedSources();
      const [first] = await listTrustedSources({ country: "FR" });
      expect(first.note).toBe(TRUSTED_SEEDS.find((x) => x.country === "FR")!.note);
    });
  });
});

describe("sample data in the language of the app (database)", () => {
  beforeEach(fresh);

  const demoOpp = async (title: string) => (await db.select().from(s.opportunities).where(and(eq(s.opportunities.isDemo, true), eq(s.opportunities.title, title))))[0];

  it("has the same shape in French and English", () => {
    const shape = (v: unknown): unknown =>
      Array.isArray(v) ? v.map(shape) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v;
    expect(shape(demoContent("en"))).toEqual(shape(demoContent("fr")));
  });

  it("creates English examples when the app is in English", async () => {
    await setLanguage("en");
    // A checklist written in English (same items as the default one).
    const english = ["Read the job posting", "Research the company", "Choose the CV", "Write the cover letter", "Send the application", "Follow up", "Prepare the interview"];
    await patchSettingsSection("templates", { JOB: DEFAULT_CHECKLISTS.JOB.map((item, i) => ({ ...item, title: english[i] })) }, USER);
    const c = demoContent("en");
    const result = await seedDemoData(USER);
    expect(result.opportunities).toBe(10);

    const zefir = await demoOpp("Senior Software Engineer");
    expect(zefir.summary).toBe(c.opps.zefir.summary);
    expect(zefir.tags).toEqual(["Startup", "France", "Software"]);
    expect(zefir.isDemo).toBe(true);
    const master = await demoOpp("Master's in Bioinformatics");
    expect(master.requiredDocuments).toContain("Cover letter");

    const events = await db.select().from(s.timelineEvents).where(eq(s.timelineEvents.opportunityId, zefir.id));
    const titles = events.map((e) => e.title);
    expect(titles).toContain("Imported (AI extraction)");
    expect(titles).toContain("CV: HealthTech CV v3");
    expect(titles).toContain("Cover letter: Zefir cover letter v1");
    expect(titles.some((t) => t.startsWith("Technical interview scheduled: "))).toBe(true);
    // Stage changes use the names of the stages as they are in the app.
    const stages = await db.select().from(s.pipelineStages).where(eq(s.pipelineStages.pipeline, "JOB"));
    const label = (key: string) => stages.find((x) => x.key === key)!.label;
    expect(titles).toContain(`${label("TO_APPLY")} → ${label("APPLIED")}`);
    expect(events.every((e) => e.isDemo)).toBe(true);

    const docs = await db.select().from(s.documents).where(eq(s.documents.isDemo, true));
    expect(docs.map((d) => d.name).sort()).toEqual(["AI Product CV", "First-year master's transcript", "General CV", "Generic HealthTech cover letter", "HealthTech CV", "Zefir cover letter"]);
    expect(docs.every((d) => d.description === "Demo document")).toBe(true);

    const goals = await db.select().from(s.goals).where(eq(s.goals.isDemo, true));
    expect(goals.map((g) => g.title)).toContain("20 applications this month");
    expect(goals.find((g) => g.title === "10 bioinformatics programs explored")?.filters).toEqual({ tags: ["Bioinformatics"] });

    const [posting] = await db.select().from(s.inboxItems).where(and(eq(s.inboxItems.isDemo, true), eq(s.inboxItems.kind, "JOB_POSTING")));
    expect(posting.title).toBe("Withings: Software Engineer, Health Data Platform");
    const capture = posting.result as { language: string; fieldSources: { evidence: string }[] };
    expect(capture.language).toBe("en");
    // Every quote of the capture is in the posting.
    for (const f of capture.fieldSources) expect(posting.rawText.toLowerCase()).toContain(f.evidence.toLowerCase());

    const [analysis] = await db.select({ analysis: s.opportunities.analysis }).from(s.opportunities).where(eq(s.opportunities.id, zefir.id));
    expect((analysis.analysis as { dimensions: { label: string }[] }).dimensions.map((d) => d.label)).toEqual(["Technical match", "Experience", "Domain"]);

    // Checklist progress shows up whatever the language of the checklist.
    const done = await db.select().from(s.tasks).where(and(eq(s.tasks.opportunityId, zefir.id), eq(s.tasks.done, true)));
    expect(done.filter((t) => !t.autoRule || t.autoRule === "interview").map((t) => t.title).sort()).toEqual(["Prepare the interview", "Read the job posting", "Research the company"]);

    expect((await deleteDemoData(USER)).opportunities).toBe(10);
  });

  it("creates French examples by default", async () => {
    const c = demoContent("fr");
    await seedDemoData(USER);
    const zefir = await demoOpp("Senior Software Engineer");
    expect(zefir.summary).toBe(c.opps.zefir.summary);
    expect(zefir.tags).toEqual(["Startup", "France", "Logiciel"]);
    const events = await db.select().from(s.timelineEvents).where(eq(s.timelineEvents.opportunityId, zefir.id));
    expect(events.map((e) => e.title)).toContain("Importée (extraction IA)");
    expect(events.map((e) => e.title)).toContain("CV: CV HealthTech v3");
    const docs = await db.select().from(s.documents).where(eq(s.documents.isDemo, true));
    expect(docs.map((d) => d.name)).toContain("Lettre de motivation Zefir");
    const done = await db.select().from(s.tasks).where(and(eq(s.tasks.opportunityId, zefir.id), eq(s.tasks.done, true)));
    expect(done.filter((t) => !t.autoRule || t.autoRule === "interview").map((t) => t.title).sort()).toEqual(["Lire la fiche de poste", "Préparer l’entretien", "Se renseigner sur l’entreprise"]);
    const [posting] = await db.select().from(s.inboxItems).where(and(eq(s.inboxItems.isDemo, true), eq(s.inboxItems.kind, "JOB_POSTING")));
    expect((posting.result as { language: string }).language).toBe("fr");
    for (const f of (posting.result as { fieldSources: { evidence: string }[] }).fieldSources) expect(posting.rawText.toLowerCase()).toContain(f.evidence.toLowerCase());
  });
});
