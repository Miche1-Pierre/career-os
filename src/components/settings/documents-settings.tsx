"use client";

import Link from "next/link";
import { CheckCircle2, XCircle } from "lucide-react";
import { SettingsCard } from "./settings-shell";
import { cn } from "@/lib/utils";
import { CodeBlock } from "./code-block";

export function DocumentsSettings({ library, dataDir, maxUploadMb }: { library: { root: string; hostRoot: string; exists: boolean; writable: boolean }; dataDir: string; maxUploadMb: number }) {
  return (
    <SettingsCard title="Bibliothèque de documents" description="Pour des raisons de sécurité, un navigateur ne peut pas ouvrir les chemins C:\… : Career OS lit à la place un dossier monté dans l’application.">
      <div className="space-y-2 text-sm">
        <p>
          Dossier sur votre ordinateur : <code className="rounded-md bg-muted px-1 font-mono text-xs break-all">{library.hostRoot}</code>
        </p>
        <p className={cn("flex items-center gap-1.5", library.exists ? "text-emerald-700 dark:text-emerald-300" : "text-warning-500")}>
          {library.exists ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
          {library.exists ? (library.writable ? "Monté, en lecture et écriture" : "Monté en lecture seule (les fichiers déposés vont dans le dossier de données de l’application)") : "Non monté"}
        </p>
        <p className="text-muted-foreground">
          Copies figées (snapshots) de chaque version : <code className="rounded-md bg-muted px-1 font-mono text-xs break-all">{dataDir}</code> — elles garantissent que vous pourrez toujours rouvrir ce que vous avez réellement envoyé. Taille maximale d’un fichier : {maxUploadMb} Mo.
        </p>
      </div>
      <CodeBlock>{"# .env — changez le dossier, puis : docker compose up -d\nDOCUMENTS_DIR=C:/Users/vous/Documents/CareerOS/documents\nMAX_UPLOAD_MB=25"}</CodeBlock>
      <p className="text-xs text-muted-foreground">
        Organisation suggérée : CV/, Cover Letters/, Academic/, Certificates/. Utilisez <Link href="/documents" className="underline">Documents → Analyser le dossier</Link> pour enregistrer les fichiers et repérer ceux qui ont changé.
      </p>
    </SettingsCard>
  );
}
