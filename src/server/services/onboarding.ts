/**
 * First launch: saves what the welcome collects as the person goes (closing the window midway loses nothing), finishes
 * it, and tells the home page what a newcomer still has to do.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import { documents, opportunities } from "@/server/db/schema";
import type { Ctx } from "@/server/context";
import type { Profile } from "@/lib/schemas";
import { ONBOARDING_STEPS, type OnboardingDraft, type OnboardingStep } from "@/lib/onboarding";
import { getSettings, patchSettingsSection, updateSettingsSection } from "./settings";
import { hasDemoData, seedDemoData } from "./demo";
import { relocalizeDefaults } from "@/server/bootstrap";
import { userLocale } from "@/server/i18n";
import { DATE_LOCALE, DEFAULT_LOCALE, type Locale } from "@/i18n/locales";

const text = (max: number) => z.string().max(max).optional();
const list = z.array(z.string().max(200)).max(50).optional();

export const onboardingDraftSchema = z.object({
  firstName: text(100),
  lastName: text(100),
  email: text(320),
  phone: text(50),
  location: text(200),
  targetRoles: list,
  targetDomains: list,
  preferredLocations: list,
});

export const onboardingProgressSchema = z.object({
  step: z.enum(ONBOARDING_STEPS),
  draft: onboardingDraftSchema.optional(),
});

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Writes what changed in the profile (and the first name used to greet and sign); untouched fields stay as they are. */
export async function saveOnboardingDraft(input: OnboardingDraft, ctx: Ctx): Promise<void> {
  const draft = onboardingDraftSchema.parse(input);
  const settings = await getSettings();
  const firstName = draft.firstName?.trim();
  if (firstName !== undefined && firstName !== settings.general.userName) await patchSettingsSection("general", { userName: firstName }, ctx);

  const profile: Partial<Profile> = {};
  if (draft.firstName !== undefined || draft.lastName !== undefined) {
    const fullName = [draft.firstName, draft.lastName].map((x) => x?.trim()).filter(Boolean).join(" ");
    if (fullName && fullName !== settings.profile.fullName) profile.fullName = fullName;
  }
  for (const key of ["email", "phone", "location"] as const) {
    const value = draft[key]?.trim();
    if (value !== undefined && value !== settings.profile[key]) profile[key] = value;
  }
  for (const key of ["targetRoles", "targetDomains", "preferredLocations"] as const) {
    const value = draft[key]?.map((v) => v.trim()).filter(Boolean);
    if (value !== undefined && !sameList(value, settings.profile[key])) profile[key] = value;
  }
  if (Object.keys(profile).length) await patchSettingsSection("profile", profile, ctx);
}

/**
 * During the welcome, the defaults created at the first launch (statuses, tags, saved views) follow the language the
 * person sees: the one chosen on the first screen, else the browser's. Nothing changes once the welcome is done.
 */
export async function defaultsFollowLanguage(locale?: Locale): Promise<number> {
  if ((await getSettings()).onboarding.completedAt) return 0;
  return relocalizeDefaults(db, locale ?? (await userLocale()));
}

/** Saves the draft and the step reached, so the next launch reopens the welcome right there. */
export async function saveOnboardingProgress(input: { step: OnboardingStep; draft?: OnboardingDraft }, ctx: Ctx): Promise<void> {
  const { step, draft } = onboardingProgressSchema.parse(input);
  if (draft) await saveOnboardingDraft(draft, ctx);
  const onboarding = (await getSettings()).onboarding;
  if (!onboarding.completedAt && onboarding.step !== step) await updateSettingsSection("onboarding", { ...onboarding, step }, ctx);
  await defaultsFollowLanguage();
}

export interface CompleteOnboardingInput extends OnboardingDraft {
  loadDemo?: boolean;
  /** Older callers: the follow-up delay used to be chosen in the welcome (it now stays at its default, see Settings). */
  followUpDays?: number;
  businessDays?: boolean;
}

/**
 * The welcome finished without a language picked on its first screen: the one the person saw (the browser's) is kept,
 * with the date format and the assistant's language that go with it, as if it had been picked. Without this, an
 * English interface would keep the French date format (« dimanche 29 novembre »). What was set by hand stays.
 */
async function keepLanguageSeen(ctx: Ctx): Promise<void> {
  const settings = await getSettings();
  if (settings.general.language) return;
  const language = await userLocale();
  const untouchedDates = settings.general.dateLocale === DATE_LOCALE[DEFAULT_LOCALE];
  await patchSettingsSection("general", { language, ...(untouchedDates ? { dateLocale: DATE_LOCALE[language] } : {}) }, ctx);
  if (settings.ai.outputLanguage === DEFAULT_LOCALE) await patchSettingsSection("ai", { outputLanguage: language }, ctx);
}

export async function completeOnboarding(input: CompleteOnboardingInput, ctx: Ctx): Promise<void> {
  const { loadDemo, followUpDays, businessDays, ...draft } = input;
  await saveOnboardingDraft(draft, ctx);
  await keepLanguageSeen(ctx);
  if (followUpDays !== undefined || businessDays !== undefined) {
    const settings = await getSettings();
    const days = followUpDays ?? settings.followUp.defaultDays.JOB;
    await patchSettingsSection(
      "followUp",
      {
        businessDays: businessDays ?? settings.followUp.businessDays,
        defaultDays: { ...settings.followUp.defaultDays, JOB: days, INTERNSHIP: days, ALTERNANCE: days, VIE: days, OTHER: days },
      },
      ctx,
    );
  }
  await defaultsFollowLanguage();
  if (loadDemo && !(await hasDemoData())) await seedDemoData(ctx);
  const onboarding = (await getSettings()).onboarding;
  await updateSettingsSection("onboarding", { ...onboarding, step: null, completedAt: new Date().toISOString() }, ctx);
}

/** What a newcomer has in the app: the home page shows « Par où commencer ? » until the first own application. */
export async function firstSteps(): Promise<{ applications: number; documents: number; demo: boolean }> {
  const [[apps], [docs], demo] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(opportunities)
      .where(and(eq(opportunities.isDemo, false), isNull(opportunities.deletedAt))),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(documents)
      .where(and(eq(documents.isDemo, false), isNull(documents.deletedAt))),
    hasDemoData(),
  ]);
  return { applications: apps?.count ?? 0, documents: docs?.count ?? 0, demo };
}
