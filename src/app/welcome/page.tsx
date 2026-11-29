import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getSettings } from "@/server/services/settings";
import { firstSteps } from "@/server/services/onboarding";
import { ensureLibraryFolders, storageConfig } from "@/server/storage";
import { aiOverview } from "@/server/ai/overview";
import { accessToken } from "@/server/security";
import { DOCUMENT_KIND_META } from "@/lib/constants";
import { nameFields, resumeStepIndex } from "@/lib/onboarding";
import { WelcomeWizard } from "@/components/app/welcome-wizard";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("welcome");
  return { title: t("metaTitle") };
}
export const dynamic = "force-dynamic";

export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ again?: string }> }) {
  const sp = await searchParams;
  const settings = await getSettings();
  const completed = Boolean(settings.onboarding.completedAt);
  if (completed && !sp.again) redirect("/");
  // The documents folder (and its usual sub-folders) is created when missing: nothing for the user to do.
  const kinds = Object.values(DOCUMENT_KIND_META);
  await ensureLibraryFolders([...new Set(kinds.map((k) => k.folder))]);
  const [ai, steps] = await Promise.all([aiOverview(), firstSteps()]);
  const { profile } = settings;
  return (
    <WelcomeWizard
      // Closed midway: reopens at the step reached, with what was already typed (saved as the person goes).
      initialStep={resumeStepIndex(settings.onboarding.step, completed)}
      {...nameFields(settings.general.userName, profile.fullName)}
      email={profile.email}
      phone={profile.phone}
      location={profile.location}
      targetRoles={profile.targetRoles}
      targetDomains={profile.targetDomains}
      preferredLocations={profile.preferredLocations}
      followUpDays={settings.followUp.defaultDays.JOB}
      documentCount={steps.documents}
      // Hosted on a server (access token): the files are not « on this computer ».
      remote={Boolean(accessToken())}
      maxUploadMb={Math.round(storageConfig.maxUploadBytes / 1048576)}
      ai={JSON.parse(JSON.stringify(ai))}
    />
  );
}
