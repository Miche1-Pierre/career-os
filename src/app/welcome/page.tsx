import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getSettings } from "@/server/services/settings";
import { hasDemoData } from "@/server/services/demo";
import { ensureLibraryFolders, storageConfig } from "@/server/storage";
import { aiOverview } from "@/server/ai/overview";
import { DOCUMENT_KIND_META } from "@/lib/constants";
import { WelcomeWizard } from "@/components/app/welcome-wizard";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("welcome");
  return { title: t("metaTitle") };
}
export const dynamic = "force-dynamic";

export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ again?: string }> }) {
  const sp = await searchParams;
  const settings = await getSettings();
  if (settings.onboarding.completedAt && !sp.again) redirect("/");
  // The documents folder (and its usual sub-folders) is created when missing: nothing for the user to do.
  const kinds = Object.values(DOCUMENT_KIND_META);
  await ensureLibraryFolders([...new Set(kinds.map((k) => k.folder))]);
  const [ai, demo] = await Promise.all([aiOverview(), hasDemoData()]);
  const [first, ...rest] = (settings.profile.fullName || "").split(/\s+/).filter(Boolean);
  return (
    <WelcomeWizard
      firstName={settings.general.userName || first || ""}
      lastName={rest.join(" ")}
      email={settings.profile.email}
      phone={settings.profile.phone}
      location={settings.profile.location}
      followUpDays={settings.followUp.defaultDays.JOB}
      businessDays={settings.followUp.businessDays}
      maxUploadMb={Math.round(storageConfig.maxUploadBytes / 1048576)}
      ai={JSON.parse(JSON.stringify(ai))}
      hasDemo={demo}
    />
  );
}
