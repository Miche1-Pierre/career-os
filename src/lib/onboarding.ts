/**
 * First launch (« Bienvenue »): the steps, where to resume, and the checks of the first step. Client-safe.
 * Everything typed is saved as the person goes (server/services/onboarding.ts), so closing the window midway loses
 * nothing: the next launch reopens the welcome at the step reached, fields filled.
 */

/** Four steps at most: you, what you look for, your documents, the assistant and how to start. */
export const ONBOARDING_STEPS = ["about", "search", "documents", "start"] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export function isOnboardingStep(value: unknown): value is OnboardingStep {
  return typeof value === "string" && (ONBOARDING_STEPS as readonly string[]).includes(value);
}

/** Index of the step to open: the one saved when the window was closed midway; the first when redoing the welcome. */
export function resumeStepIndex(saved: string | null | undefined, completed: boolean): number {
  if (completed || !isOnboardingStep(saved)) return 0;
  return ONBOARDING_STEPS.indexOf(saved);
}

export function looksLikeEmail(text: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim());
}

export type AboutProblem = "firstNameMissing" | "emailInvalid";

/** What keeps the first step from going on, in the order of the fields (the first one gets the focus). */
export function aboutProblems({ firstName, email }: { firstName: string; email: string }): AboutProblem[] {
  const problems: AboutProblem[] = [];
  if (!firstName.trim()) problems.push("firstNameMissing");
  if (email.trim() && !looksLikeEmail(email)) problems.push("emailInvalid");
  return problems;
}

/** Adds what was typed to a list of chips: trimmed, ignored when empty or already there (whatever the case). */
export function addChip(list: string[], text: string): string[] {
  const item = text.trim().replace(/\s+/g, " ");
  if (!item || list.some((v) => v.toLowerCase() === item.toLowerCase())) return list;
  return [...list, item];
}

/** The list with what is still typed in its field (left without pressing Enter) added. */
export function withDraft(list: string[], draft: string): string[] {
  return draft.split(/[,;\n]/).reduce(addChip, list);
}

/**
 * First and last name fields from what is saved: the first name given at the first launch (general.userName) and the
 * profile's full name. A compound first name stays whole (« Jean Marie » + « Jean Marie Dupont » → « Dupont »).
 */
export function nameFields(userName: string, fullName: string): { firstName: string; lastName: string } {
  const first = userName.trim().replace(/\s+/g, " ");
  const full = fullName.trim().replace(/\s+/g, " ");
  if (first) {
    if (full.toLowerCase() === first.toLowerCase()) return { firstName: first, lastName: "" };
    if (full.toLowerCase().startsWith(`${first.toLowerCase()} `)) return { firstName: first, lastName: full.slice(first.length + 1) };
    return { firstName: first, lastName: full.split(" ").slice(1).join(" ") };
  }
  const [head = "", ...rest] = full ? full.split(" ") : [];
  return { firstName: head, lastName: rest.join(" ") };
}

/** What the welcome collected; absent fields are left as they are. */
export interface OnboardingDraft {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  location?: string;
  targetRoles?: string[];
  targetDomains?: string[];
  preferredLocations?: string[];
}
