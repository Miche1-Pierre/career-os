import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { createTestDb, useTempStorage } from "./helpers/db";
import * as s from "@/server/db/schema";
import { bootstrapDefaults, relocalizeDefaults } from "@/server/bootstrap";
import { USER } from "@/server/context";
import { patchSettingsSection } from "@/server/services/settings";
import { changeStatus, createOpportunity, getOpportunity } from "@/server/services/opportunities";
import { createInterview } from "@/server/services/interviews";
import { eventsToICS, getCalendarEvents } from "@/server/services/calendar";
import { getToday } from "@/server/services/today";
import { getAnalytics } from "@/server/services/analytics";
import { defaultsFollowLanguage } from "@/server/services/onboarding";

const stageLabel = async (db: Awaited<ReturnType<typeof createTestDb>>["db"], pipeline: "JOB" | "EDUCATION", key: string) =>
  (await db.select().from(s.pipelineStages).where(and(eq(s.pipelineStages.pipeline, pipeline), eq(s.pipelineStages.key, key))))[0]?.label;

describe("defaults created at the first launch", () => {
  it("are created in English for an English-speaking user", async () => {
    const { db } = await createTestDb({ locale: "en" });
    expect(await stageLabel(db, "JOB", "TO_APPLY")).toBe("To apply");
    expect(await stageLabel(db, "JOB", "GHOSTED")).toBe("No reply");
    expect(await stageLabel(db, "EDUCATION", "APPLICATION_SUBMITTED")).toBe("Application submitted");
    const tagNames = (await db.select().from(s.tags)).map((t) => t.name);
    expect(tagNames).toEqual(expect.arrayContaining(["AI", "Remote", "Software", "Large company"]));
    expect(tagNames).not.toContain("Télétravail");
    const views = await db.select().from(s.savedViews);
    expect(views.find((v) => v.name === "Software")?.filters.tags).toEqual(["Software", "Full-stack"]);
    const [state] = await db.select().from(s.settings).where(eq(s.settings.key, "bootstrap"));
    expect((state.value as { locale?: string }).locale).toBe("en");
    // Running again (next start-up) changes nothing and never "translates back" to French.
    const again = await bootstrapDefaults(db as never);
    expect(again).toMatchObject({ stagesCreated: 0, labelsTranslated: 0 });
    expect(await stageLabel(db, "JOB", "TO_APPLY")).toBe("To apply");
  });

  it("follow the language picked during the welcome, without touching what the person changed", async () => {
    useTempStorage();
    const { db } = await createTestDb();
    expect(await stageLabel(db, "JOB", "TO_APPLY")).toBe("À postuler");
    await db.update(s.pipelineStages).set({ label: "Candidature à faire" }).where(and(eq(s.pipelineStages.pipeline, "JOB"), eq(s.pipelineStages.key, "TO_APPLY")));
    await db.insert(s.tags).values({ name: "Mes envies" });

    expect(await defaultsFollowLanguage("en")).toBeGreaterThan(0);
    expect(await stageLabel(db, "JOB", "APPLIED")).toBe("Applied");
    expect(await stageLabel(db, "EDUCATION", "TO_APPLY")).toBe("To apply");
    expect(await stageLabel(db, "JOB", "TO_APPLY")).toBe("Candidature à faire");
    const tagNames = (await db.select().from(s.tags)).map((t) => t.name);
    expect(tagNames).toEqual(expect.arrayContaining(["AI", "Remote", "Mes envies"]));
    const software = (await db.select().from(s.savedViews)).find((v) => v.name === "Software");
    expect(software?.filters.tags).toEqual(["Software", "Full-stack"]);

    // Back to French in the same welcome: the defaults follow again.
    await defaultsFollowLanguage("fr");
    expect(await stageLabel(db, "JOB", "APPLIED")).toBe("Postulé");

    // Once the person has an application of their own, their data is theirs: nothing is renamed any more.
    await createOpportunity({ type: "JOB", title: "Backend engineer", organizationName: "Acme", tags: ["Télétravail"] }, USER);
    expect(await relocalizeDefaults(db as never, "en")).toBe(0);
    expect(await stageLabel(db, "JOB", "APPLIED")).toBe("Postulé");

    // And after the welcome, never.
    await patchSettingsSection("onboarding", { completedAt: new Date().toISOString() }, USER);
    expect(await defaultsFollowLanguage("en")).toBe(0);
  });
});

describe("text written by the services", () => {
  it("follows the user's language outside a request (history, Today, calendar, statistics)", async () => {
    useTempStorage();
    await createTestDb({ locale: "en" });
    await patchSettingsSection("general", { language: "en" }, USER);
    const created = await createOpportunity({ type: "JOB", title: "Data engineer", organizationName: "Zefir", deadline: "2099-01-10" }, USER);
    const id = created.opportunity!.id;
    await changeStatus(id, { status: "APPLIED" }, USER);
    await createInterview({ opportunityId: id, kind: "TECHNICAL", scheduledAt: new Date(Date.now() + 2 * 86_400_000).toISOString() }, USER);

    const opp = await getOpportunity(id);
    const titles = opp.events.map((e) => e.title);
    expect(titles).toEqual(expect.arrayContaining(["Opportunity created", "Application sent", "To apply → Applied"]));
    expect(titles.some((t) => t.startsWith("Technical interview — "))).toBe(true);
    expect(opp.tasks.map((t) => t.title)).toContain("Prepare the technical interview");

    const today = await getToday();
    const interview = [...today.upcoming, ...today.dueToday].find((i) => i.kind === "INTERVIEW");
    expect(interview?.title).toBe("Technical interview — Zefir");
    expect(interview?.due.label).toMatch(/^(In \d+ days|Tomorrow)$/);
    const other = await createOpportunity({ type: "JOB", title: "Analyst", organizationName: "Acme" }, USER);
    await changeStatus(other.opportunity!.id, { status: "APPLIED" }, USER);
    expect((await getToday()).waiting.map((w) => w.title)).toContain("Acme — applied today");

    const events = await getCalendarEvents("2099-01-01", "2099-01-31");
    expect(events.find((e) => e.kind === "DEADLINE")?.title).toBe("Deadline · Zefir — Data engineer");
    const ics = await eventsToICS(events, { appUrl: "http://localhost:3300" });
    expect(ics).toContain("In Career OS: http://localhost:3300/applications/");

    const stats = await getAnalytics({ segment: "remote" });
    expect(stats.segments.map((x) => x.key)).toContain("Unknown");
    expect(stats.funnel[0].label).toBe("Applications sent");
  });

  it("stays in French for a French-speaking user", async () => {
    useTempStorage();
    await createTestDb();
    const created = await createOpportunity({ type: "JOB", title: "Data engineer", organizationName: "Zefir" }, USER);
    const opp = await getOpportunity(created.opportunity!.id);
    expect(opp.events.map((e) => e.title)).toContain("Opportunité créée");
  });
});
