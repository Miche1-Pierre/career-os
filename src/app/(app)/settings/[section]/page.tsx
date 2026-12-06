import os from "node:os";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { dateLocaleFor, isLocale } from "@/i18n/locales";
import { getSettings } from "@/server/services/settings";
import { listStages, stageUsageCounts } from "@/server/services/stages";
import { listTags } from "@/server/services/tags";
import { listViews } from "@/server/services/views";
import { listGoals } from "@/server/services/analytics";
import { listBackups } from "@/server/services/data-transfer";
import { listDocumentCards } from "@/server/services/documents";
import { hasDemoData } from "@/server/services/demo";
import { aiOverview } from "@/server/ai/overview";
import { storageConfig } from "@/server/storage";
import { canOpenLibraryFolder, libraryLocation } from "@/server/open-folder";
import { restorableBackups } from "@/lib/backups";
import { accessToken } from "@/server/security";
import { appUrl } from "@/server/mcp/tools";
import { SettingsShell, SETTINGS_NAV } from "@/components/settings/settings-shell";
import { GeneralSettings, AppearanceSettings, FollowUpSettings } from "@/components/settings/basic-settings";
import { ProfileSettings } from "@/components/settings/profile-settings";
import { skillIcons } from "@/server/skill-icons";
import { PipelineSettings, TagSettings, ViewSettings } from "@/components/settings/pipeline-settings";
import { TemplateSettings, EmailTemplateSettings, AutomationSettings, GoalSettings } from "@/components/settings/workflow-settings";
import { AiSettings, DocumentsSettings, DataSettings } from "@/components/settings/system-settings";
import { ConnectionsSettings } from "@/components/settings/connections-settings";
import { connectionsOverview } from "@/server/services/connections";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings");
  return { title: t("metaTitle") };
}

export default async function SettingsSectionPage({ params, searchParams }: { params: Promise<{ section: string }>; searchParams: Promise<{ advanced?: string; connect?: string }> }) {
  const { section } = await params;
  // The developer options moved to the bottom of « Données et sauvegardes ».
  if (section === "integrations") redirect("/settings/data?advanced=1#advanced");
  if (!SETTINGS_NAV.some((n) => n.key === section)) notFound();
  const settings = await getSettings();
  const json = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

  let content: React.ReactNode = null;
  switch (section) {
    case "general": {
      const locale = await getLocale();
      content = <GeneralSettings value={{ ...settings.general, dateLocale: isLocale(locale) ? dateLocaleFor(settings.general, locale) : settings.general.dateLocale }} />;
      break;
    }
    case "profile":
      content = <ProfileSettings value={settings.profile} icons={await skillIcons(settings.profile.skills)} documents={await listDocumentCards()} maxUploadMb={Math.round(storageConfig.maxUploadBytes / 1048576)} />;
      break;
    case "follow-ups":
      content = <FollowUpSettings value={settings.followUp} />;
      break;
    case "pipelines":
      content = <PipelineSettings stages={json(await listStages(undefined, { includeArchived: true }))} usage={await stageUsageCounts()} />;
      break;
    case "tags":
      content = <TagSettings tags={json(await listTags())} />;
      break;
    case "views":
      content = <ViewSettings views={json(await listViews())} />;
      break;
    case "templates":
      content = <TemplateSettings value={settings.templates} />;
      break;
    case "emails":
      content = <EmailTemplateSettings value={settings.emailTemplates} />;
      break;
    case "automation":
      content = <AutomationSettings value={settings.automation} />;
      break;
    case "goals":
      content = <GoalSettings goals={json(await listGoals())} />;
      break;
    case "connections":
      content = <ConnectionsSettings overview={json(connectionsOverview())} connect={(await searchParams).connect ?? null} />;
      break;
    case "ai":
      content = <AiSettings value={settings.ai} overview={json(await aiOverview())} />;
      break;
    case "documents":
      content = <DocumentsSettings location={libraryLocation(storageConfig.documentsRoot, os.homedir())} canOpen={canOpenLibraryFolder((await headers()).get("host"))} />;
      break;
    case "data":
      content = (
        <DataSettings
          backups={json(restorableBackups(await listBackups()))}
          hasDemo={await hasDemoData()}
          autoBackupHours={Number(process.env.AUTO_BACKUP_HOURS ?? 24)}
          keepCount={Math.max(1, Number(process.env.AUTO_BACKUP_KEEP ?? 14))}
          timeZone={settings.general.timezone}
          appUrl={appUrl()}
          protectedByToken={!!accessToken()}
          advancedOpen={(await searchParams).advanced === "1"}
        />
      );
      break;
    case "appearance":
      content = <AppearanceSettings />;
      break;
  }
  return <SettingsShell section={section}>{content}</SettingsShell>;
}
