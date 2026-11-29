"use server";

import { USER } from "@/server/context";
import { runAction } from "@/server/action-utils";
import type { OnboardingDraft, OnboardingStep } from "@/lib/onboarding";
import { saveOnboardingProgress } from "@/server/services/onboarding";

/** Saves the welcome as the person goes (step reached + what was typed). Quiet: nothing else on screen changes. */
export async function saveOnboardingProgressAction(input: { step: OnboardingStep; draft?: OnboardingDraft }) {
  return runAction(async () => {
    await saveOnboardingProgress(input, USER);
    return null;
  }, { revalidate: false });
}
