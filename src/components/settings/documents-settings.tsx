"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { FolderOpen, Files } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/hooks/use-action";
import { openLibraryFolderAction } from "@/app/actions/documents";
import { SettingsCard } from "./settings-shell";

/** Where the documents are, in plain words, and a button that shows the folder (when the app runs on this computer). */
export function DocumentsSettings({ location, canOpen }: { location: { inDocuments: true; folder: string | null } | { inDocuments: false }; canOpen: boolean }) {
  const t = useTranslations("settings.documents");
  const { run, pending } = useAction();
  return (
    <SettingsCard title={t("title")} description={t("description")}>
      <div className="space-y-3 copy-sm text-foreground">
        <p>{location.inDocuments ? (location.folder ? t("inDocumentsFolder", { folder: location.folder }) : t("inDocuments")) : t("elsewhere")}</p>
        <p className="text-muted-foreground">{t("versions")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {canOpen && (
          <Button variant="outline" onClick={() => run(() => openLibraryFolderAction())} disabled={pending}>
            <FolderOpen /> {t("openFolder")}
          </Button>
        )}
        <Button variant="ghost" asChild>
          <Link href="/documents">
            <Files /> {t("seeAll")}
          </Link>
        </Button>
      </div>
    </SettingsCard>
  );
}
