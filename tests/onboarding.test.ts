import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, useTempStorage } from "./helpers/db";
import { USER } from "@/server/context";
import { ONBOARDING_STEPS, aboutProblems, addChip, looksLikeEmail, nameFields, resumeStepIndex, withDraft } from "@/lib/onboarding";
import { DEFAULT_SETTINGS, settingsSchema } from "@/lib/settings-schema";
import { getSettings, patchSettingsSection } from "@/server/services/settings";
import { completeOnboarding, firstSteps, saveOnboardingProgress } from "@/server/services/onboarding";
import { createOpportunity } from "@/server/services/opportunities";

describe("welcome steps", () => {
  it("has four steps at most", () => {
    expect(ONBOARDING_STEPS.length).toBeLessThanOrEqual(4);
  });

  it("reopens at the step reached when the window was closed midway", () => {
    expect(resumeStepIndex(null, false)).toBe(0);
    expect(resumeStepIndex("search", false)).toBe(1);
    expect(resumeStepIndex("documents", false)).toBe(2);
    expect(resumeStepIndex("start", false)).toBe(3);
  });

  it("starts over when the welcome is redone, or when the saved step no longer exists", () => {
    expect(resumeStepIndex("documents", true)).toBe(0);
    expect(resumeStepIndex("assistant", false)).toBe(0);
    expect(resumeStepIndex("", false)).toBe(0);
  });
});

describe("first step checks", () => {
  it("only asks for the first name", () => {
    expect(aboutProblems({ firstName: "Camille", email: "" })).toEqual([]);
    expect(aboutProblems({ firstName: "  ", email: "" })).toEqual(["firstNameMissing"]);
  });

  it("flags an incomplete e-mail, never an empty one", () => {
    expect(aboutProblems({ firstName: "Camille", email: "camille@gmail" })).toEqual(["emailInvalid"]);
    expect(aboutProblems({ firstName: "", email: "camille@" })).toEqual(["firstNameMissing", "emailInvalid"]);
    expect(aboutProblems({ firstName: "Camille", email: " camille.martin@exemple.fr " })).toEqual([]);
    expect(looksLikeEmail("camille martin@exemple.fr")).toBe(false);
    expect(looksLikeEmail("a@b@c.fr")).toBe(false);
  });
});

describe("chips typed in the welcome", () => {
  it("adds trimmed items once, whatever the case", () => {
    expect(addChip(["Chef de projet"], "  data   analyst ")).toEqual(["Chef de projet", "data analyst"]);
    expect(addChip(["Chef de projet"], "chef de PROJET")).toEqual(["Chef de projet"]);
    expect(addChip(["Chef de projet"], "   ")).toEqual(["Chef de projet"]);
  });

  it("keeps what was left in the field without pressing Enter", () => {
    expect(withDraft(["Paris"], "Bruxelles")).toEqual(["Paris", "Bruxelles"]);
    expect(withDraft([], "Santé, énergie ; luxe")).toEqual(["Santé", "énergie", "luxe"]);
    expect(withDraft(["Paris"], "")).toEqual(["Paris"]);
  });
});

describe("name fields", () => {
  it("splits the saved names", () => {
    expect(nameFields("", "")).toEqual({ firstName: "", lastName: "" });
    expect(nameFields("Camille", "Camille Martin")).toEqual({ firstName: "Camille", lastName: "Martin" });
    expect(nameFields("", "Camille Martin Dupont")).toEqual({ firstName: "Camille", lastName: "Martin Dupont" });
    expect(nameFields("Camille", "")).toEqual({ firstName: "Camille", lastName: "" });
  });

  it("keeps a compound first name whole", () => {
    expect(nameFields("Jean Marie", "Jean Marie Dupont")).toEqual({ firstName: "Jean Marie", lastName: "Dupont" });
    expect(nameFields("Jean Marie", "Jean Marie")).toEqual({ firstName: "Jean Marie", lastName: "" });
  });
});

describe("saved welcome progress", () => {
  it("reads older settings without a saved step", () => {
    expect(DEFAULT_SETTINGS.onboarding.step).toBeNull();
    expect(settingsSchema.shape.onboarding.parse({ completedAt: null, demoLoaded: false }).step).toBeNull();
  });
});

describe("welcome saved as the person goes", () => {
  beforeAll(async () => {
    useTempStorage();
    await createTestDb();
  });

  it("saves the step reached and what was typed", async () => {
    await saveOnboardingProgress({ step: "search", draft: { firstName: " Camille ", lastName: "Martin", email: "camille@exemple.fr", targetRoles: ["Chef de projet"] } }, USER);
    const s = await getSettings();
    expect(s.onboarding.step).toBe("search");
    expect(s.onboarding.completedAt).toBeNull();
    expect(s.general.userName).toBe("Camille");
    expect(s.profile.fullName).toBe("Camille Martin");
    expect(s.profile.email).toBe("camille@exemple.fr");
    expect(s.profile.targetRoles).toEqual(["Chef de projet"]);
    expect(resumeStepIndex(s.onboarding.step, false)).toBe(1);
  });

  it("leaves untouched what the draft does not mention, and clears a list emptied on purpose", async () => {
    await patchSettingsSection("profile", { headline: "Ingénieure", targetDomains: ["Santé"] }, USER);
    await saveOnboardingProgress({ step: "documents", draft: { targetDomains: [] } }, USER);
    const s = await getSettings();
    expect(s.onboarding.step).toBe("documents");
    expect(s.profile.headline).toBe("Ingénieure");
    expect(s.profile.email).toBe("camille@exemple.fr");
    expect(s.profile.targetRoles).toEqual(["Chef de projet"]);
    expect(s.profile.targetDomains).toEqual([]);
  });

  it("refuses an unknown step", async () => {
    await expect(saveOnboardingProgress({ step: "nowhere" as never }, USER)).rejects.toThrow();
  });

  it("finishes the welcome: no step to resume any more, the app opens", async () => {
    await completeOnboarding({ firstName: "Camille", lastName: "Martin", preferredLocations: ["Lyon"] }, USER);
    const s = await getSettings();
    expect(s.onboarding.completedAt).not.toBeNull();
    expect(s.onboarding.step).toBeNull();
    expect(s.profile.preferredLocations).toEqual(["Lyon"]);
    // A late save (a pending one when the window closed) does not bring a step back.
    await saveOnboardingProgress({ step: "start" }, USER);
    expect((await getSettings()).onboarding.step).toBeNull();
  });

  it("keeps the follow-up delay unless an older caller still sends it", async () => {
    const before = (await getSettings()).followUp.defaultDays.JOB;
    await completeOnboarding({}, USER);
    expect((await getSettings()).followUp.defaultDays.JOB).toBe(before);
    await completeOnboarding({ followUpDays: 10 }, USER);
    expect((await getSettings()).followUp.defaultDays.JOB).toBe(10);
  });

  it("tells the home page what a newcomer still has to do", async () => {
    expect(await firstSteps()).toEqual({ applications: 0, documents: 0, demo: false });
    await createOpportunity({ type: "JOB", title: "Chef de projet" } as never, USER, { force: true });
    expect((await firstSteps()).applications).toBe(1);
  });
});
