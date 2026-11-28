"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Database, Download, FileArchive, FileJson, FileSpreadsheet, FileUp, Loader2, RotateCcw, Save, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useConfirm } from "@/components/app/confirm";
import { useAction } from "@/hooks/use-action";
import { createBackupAction, deleteDemoAction, importDataAction, restoreBackupAction, seedDemoAction } from "@/app/actions/settings";
import { formatRelativeInstant } from "@/lib/dates";
import { SettingsCard } from "./settings-shell";

const BACKUP_KIND_LABEL: Record<string, string> = { auto: "automatique", manual: "manuelle", pre: "avant restauration", "pre-restore": "avant restauration", pg_dump: "pg_dump" };

export function DataSettings({ backups, hasDemo, backupsDir }: { backups: { name: string; size: number; createdAt: string | Date; kind: string }[]; hasDemo: boolean; backupsDir: string }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"replace" | "merge">("merge");
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const doImport = async () => {
    if (!file) return;
    if (
      !(await confirm({
        title: mode === "replace" ? "Remplacer TOUTES vos données par ce fichier ?" : "Fusionner ce fichier avec vos données ?",
        description: "Une sauvegarde de sécurité des données actuelles est d’abord écrite dans ./backups.",
        destructive: mode === "replace",
        confirmLabel: mode === "replace" ? "Tout remplacer" : "Fusionner",
      }))
    )
      return;
    setImporting(true);
    const form = new FormData();
    form.set("file", file);
    form.set("mode", mode);
    const r = await importDataAction(form);
    setImporting(false);
    if (!r.ok) return void toast.error(r.error);
    const total = Object.values(r.data as Record<string, number>).reduce((a, b) => a + b, 0);
    toast.success(`Import terminé : ${total} ligne${total > 1 ? "s" : ""} ${mode === "merge" ? "ajoutée" : "restaurée"}${total > 1 ? "s" : ""}`);
  };

  return (
    <>
      <SettingsCard title="Exporter toutes les données" description="Vos données vous appartiennent : formats ouverts, versionnés (schemaVersion), restaurables.">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <a href="/api/v1/export?format=json" download>
              <FileJson /> JSON (complet)
            </a>
          </Button>
          <Button variant="outline" asChild>
            <a href="/api/v1/export?format=zip" download>
              <FileArchive /> ZIP (JSON + CSV + fichiers)
            </a>
          </Button>
          {["opportunities", "contacts", "organizations", "interviews", "tasks", "timeline", "document-versions"].map((t) => (
            <Button key={t} variant="ghost" size="sm" asChild>
              <a href={`/api/v1/export?format=csv&table=${t}`}>
                <FileSpreadsheet /> {t}.csv
              </a>
            </Button>
          ))}
        </div>
      </SettingsCard>

      <SettingsCard title="Importer / restaurer" description="Un export JSON de Career OS, une sauvegarde .json.gz ou un export ZIP.">
        <input ref={fileRef} type="file" accept=".json,.gz,.zip" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={importing}>
            <FileUp /> Choisir un fichier
          </Button>
          <span className="min-w-0 truncate text-sm text-muted-foreground" title={file?.name}>
            {file ? file.name : "Aucun fichier choisi"}
          </span>
        </div>
        <RadioGroup value={mode} onValueChange={(m) => setMode(m as "replace" | "merge")} className="gap-2">
          <label className="flex items-center gap-2 text-sm">
            <RadioGroupItem value="merge" /> Fusionner : ajouter ce qui manque, conserver les données existantes
          </label>
          <label className="flex items-center gap-2 text-sm">
            <RadioGroupItem value="replace" /> Remplacer : restaurer exactement le fichier (les données actuelles sont remplacées)
          </label>
        </RadioGroup>
        <div className="flex justify-end">
          <Button onClick={doImport} disabled={!file || importing}>
            {importing ? <Loader2 className="animate-spin" /> : <Upload />} Importer
          </Button>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Sauvegardes"
        description={
          <>
            Sauvegarde JSON automatique toutes les 24 h (réglable avec AUTO_BACKUP_HOURS) dans <code className="font-mono break-all">{backupsDir}</code>. Pour un dump PostgreSQL natif : <code className="font-mono">docker compose run --rm backup</code>
          </>
        }
        footer={
          <Button onClick={() => run(() => createBackupAction(), { success: (b) => `Sauvegarde écrite : ${b.name}` })} disabled={pending}>
            <Save /> Sauvegarder maintenant
          </Button>
        }
      >
        {backups.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune sauvegarde pour l’instant.</p>
        ) : (
          <ul className="surface-list rounded-xl">
            {backups.slice(0, 20).map((b) => (
              <li key={b.name} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <Database className="size-4 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{b.name}</span>
                <span className="text-xs text-muted-foreground">
                  {BACKUP_KIND_LABEL[b.kind] ?? b.kind} · {Math.max(1, Math.round(b.size / 1024))} Ko · {formatRelativeInstant(b.createdAt)}
                </span>
                {b.kind !== "pg_dump" && (
                  <>
                    <Button size="icon-xs" variant="ghost" asChild>
                      <a href={`/api/files/backups/${b.name}`} aria-label="Télécharger">
                        <Download />
                      </a>
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={async () => {
                        if (await confirm({ title: `Restaurer ${b.name} ?`, description: "Toutes les données actuelles sont remplacées (une sauvegarde de sécurité est d’abord écrite).", destructive: true, confirmLabel: "Restaurer" }))
                          run(() => restoreBackupAction(b.name), { success: "Sauvegarde restaurée" });
                      }}
                    >
                      <RotateCcw /> Restaurer
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </SettingsCard>

      <SettingsCard title="Données de démonstration" description="Données d’exemple clairement identifiées (Zefir, Roche, Siemens Healthineers, un master de bio-informatique…). Vos propres données ne sont jamais modifiées.">
        <div className="flex flex-wrap gap-2">
          {hasDemo ? (
            <Button
              variant="destructive"
              onClick={async () => {
                if (await confirm({ title: "Supprimer toutes les données de démonstration ?", description: "Seuls les éléments marqués comme démonstration sont supprimés.", destructive: true, confirmLabel: "Supprimer les données de démo" }))
                  run(() => deleteDemoAction(), { success: "Données de démonstration supprimées" });
              }}
            >
              <Trash2 /> Supprimer les données de démo
            </Button>
          ) : (
            <Button variant="outline" onClick={() => run(() => seedDemoAction(), { success: "Données de démonstration chargées" })} disabled={pending}>
              Charger les données de démo
            </Button>
          )}
          <Button variant="ghost" asChild>
            <Link href="/trash">Corbeille</Link>
          </Button>
          <Button variant="ghost" asChild>
            <Link href="/welcome?again=1">Revoir l’accueil</Link>
          </Button>
        </div>
      </SettingsCard>
    </>
  );
}
