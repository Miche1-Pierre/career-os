"use client";

import Link from "next/link";
import { FolderOpen, Files } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/hooks/use-action";
import { openLibraryFolderAction } from "@/app/actions/documents";
import { SettingsCard } from "./settings-shell";

/** Where the documents are, in plain words, and a button that shows the folder (when the app runs on this computer). */
export function DocumentsSettings({ location, canOpen }: { location: { inDocuments: true; folder: string | null } | { inDocuments: false }; canOpen: boolean }) {
  const { run, pending } = useAction();
  return (
    <SettingsCard title="Tes documents" description="Tes CV, lettres, diplômes et certificats, rangés par type. Career OS n'écrase ni ne supprime jamais un fichier.">
      <div className="space-y-3 copy-sm text-foreground">
        <p>
          {location.inDocuments
            ? location.folder
              ? `Tes documents sont rangés dans ton dossier Documents, sous ${location.folder}.`
              : "Tes documents sont rangés dans ton dossier Documents."
            : "Tes documents sont rangés dans un dossier de ton ordinateur, classés par type."}
        </p>
        <p className="text-muted-foreground">Chaque version que tu envoies est aussi gardée de côté : tu pourras toujours revoir ce que tu as vraiment envoyé, même si tu modifies le fichier ensuite.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {canOpen && (
          <Button variant="outline" onClick={() => run(() => openLibraryFolderAction())} disabled={pending}>
            <FolderOpen /> Ouvrir le dossier
          </Button>
        )}
        <Button variant="ghost" asChild>
          <Link href="/documents">
            <Files /> Voir mes documents
          </Link>
        </Button>
      </div>
    </SettingsCard>
  );
}
