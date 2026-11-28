"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ChevronDown, FileSpreadsheet, FileUp, History, Loader2, RotateCcw, Save, Sparkles, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useConfirm } from "@/components/app/confirm";
import { useAction } from "@/hooks/use-action";
import { createBackupAction, deleteDemoAction, restoreBackupAction, seedDemoAction } from "@/app/actions/settings";
import { backupDateText, backupLabel, backupScheduleText, type BackupEntry } from "@/lib/backups";
import { formatRelativeInstant } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { SettingsCard } from "./settings-shell";
import { IntegrationSettings } from "./integration-settings";

const KIND_CHIP: Record<string, string> = {
  auto: "bg-muted-background text-muted-foreground",
  manual: "bg-highlight-50 text-highlight-700",
  "pre-restore": "bg-warning-50 text-warning-700",
  pre: "bg-warning-50 text-warning-700",
};

export function DataSettings({
  backups,
  hasDemo,
  autoBackupHours,
  keepCount,
  timeZone,
  appUrl,
  protectedByToken,
  advancedOpen = false,
}: {
  backups: BackupEntry[];
  hasDemo: boolean;
  autoBackupHours: number;
  keepCount: number;
  timeZone: string;
  appUrl: string;
  protectedByToken: boolean;
  advancedOpen?: boolean;
}) {
  const router = useRouter();
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"replace" | "merge">("merge");
  const [importing, setImporting] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const latest = backups[0] ?? null;

  // Arriving from the old « Intégrations et API » page: show the advanced options.
  useEffect(() => {
    if (advancedOpen) document.getElementById("advanced")?.scrollIntoView({ block: "start" });
  }, [advancedOpen]);
  const visible = showAll ? backups : backups.slice(0, 8);

  const restore = async (b: BackupEntry) => {
    const when = backupDateText(b.createdAt, timeZone);
    const ok = await confirm({
      title: `Revenir à la sauvegarde du ${when} ?`,
      description:
        "Tes candidatures, contacts, entretiens, tâches, installations et réglages actuels seront remplacés par ceux de cette sauvegarde. Juste avant, Career OS sauvegarde ce que tu as maintenant : tu pourras revenir en arrière. Les fichiers de tes documents ne sont pas touchés.",
      destructive: true,
      confirmLabel: "Restaurer",
    });
    if (ok) run(() => restoreBackupAction(b.name), { success: "C'est fait : tes données sont revenues à cette sauvegarde." });
  };

  const doImport = async () => {
    if (!file) return;
    const ok = await confirm(
      mode === "replace"
        ? {
            title: "Remplacer toutes tes données par cette sauvegarde ?",
            description: "Tout ce qui est dans Career OS aujourd'hui sera remplacé par le contenu du fichier. Juste avant, Career OS sauvegarde ce que tu as maintenant : tu pourras revenir en arrière.",
            destructive: true,
            confirmLabel: "Tout remplacer",
          }
        : {
            title: "Ajouter le contenu de cette sauvegarde ?",
            description: "Ce qui manque est ajouté, rien de ce que tu as déjà n'est modifié. Juste avant, Career OS sauvegarde ce que tu as maintenant.",
            confirmLabel: "Ajouter",
          },
    );
    if (!ok) return;
    setImporting(true);
    try {
      const form = new FormData();
      form.set("file", file);
      const res = await fetch(`/api/v1/import?mode=${mode}`, { method: "POST", body: form });
      const body = (await res.json().catch(() => null)) as { data?: { counts?: Record<string, number> }; error?: { message?: string } } | null;
      if (!res.ok) {
        toast.error(body?.error?.message ?? "L'import n'a pas fonctionné. Vérifie que c'est bien une sauvegarde de Career OS.");
        return;
      }
      const n = body?.data?.counts?.opportunities ?? 0;
      toast.success(n === 0 ? "Import terminé." : n === 1 ? "Import terminé : 1 candidature." : `Import terminé : ${n} candidatures.`);
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    } catch {
      toast.error("L'import n'a pas fonctionné. Réessaie.");
    } finally {
      setImporting(false);
    }
  };

  return (
    <>
      <SettingsCard title="Sauvegardes" description={backupScheduleText(autoBackupHours)}>
        <div className="flex flex-col gap-3 rounded-xl bg-muted-background p-4 @lg:flex-row @lg:items-center @lg:justify-between">
          <div className="min-w-0 space-y-0.5">
            <p className="label-sm text-foreground">
              {latest ? `Dernière sauvegarde : ${formatRelativeInstant(latest.createdAt)}` : "Aucune sauvegarde pour l'instant"}
            </p>
            <p className="copy-xs text-muted-foreground">
              {latest
                ? autoBackupHours > 0
                  ? `Les ${keepCount} dernières sauvegardes automatiques sont gardées.`
                  : "Pense à sauvegarder de temps en temps."
                : autoBackupHours > 0
                  ? "La première se fera toute seule dès que tu auras ajouté une candidature."
                  : "Pense à sauvegarder de temps en temps."}
            </p>
          </div>
          <Button variant="highlight" className="shrink-0" onClick={() => run(() => createBackupAction(), { success: "Sauvegarde faite" })} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <Save />} Sauvegarder maintenant
          </Button>
        </div>

        {backups.length > 0 && (
          <div className="space-y-2">
            <ul className="surface-list rounded-xl">
              {visible.map((b) => (
                <li key={b.name} className="flex items-center gap-3 border-b border-separator px-3 py-2.5 last:border-b-0">
                  <History className="size-4 shrink-0 text-faint" aria-hidden />
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="copy-sm text-foreground">{backupDateText(b.createdAt, timeZone)}</span>
                    <span className={cn("rounded-full px-2 py-0.5 text-xs whitespace-nowrap", KIND_CHIP[b.kind] ?? KIND_CHIP.auto)}>{backupLabel(b.kind)}</span>
                  </div>
                  <Button size="xs" variant="ghost" onClick={() => restore(b)} disabled={pending}>
                    <RotateCcw /> Restaurer
                  </Button>
                </li>
              ))}
            </ul>
            {backups.length > visible.length && (
              <Button size="sm" variant="ghost" onClick={() => setShowAll(true)}>
                Voir les sauvegardes plus anciennes
              </Button>
            )}
          </div>
        )}
      </SettingsCard>

      <SettingsCard title="Exporter tes données" description="Tes données t'appartiennent : emporte-les quand tu veux.">
        <div className="grid gap-3 @lg:grid-cols-2">
          <a href="/api/v1/export?format=sheets" download className="group flex items-start gap-3 rounded-xl border border-border p-4 transition-colors hover:bg-hover">
            <FileSpreadsheet className="mt-0.5 size-5 shrink-0 text-success-700" aria-hidden />
            <span className="min-w-0">
              <span className="block label-sm text-foreground">Exporter pour Excel</span>
              <span className="mt-0.5 block copy-xs text-muted-foreground">Tes candidatures, contacts, entretiens et tâches en tableaux, à ouvrir dans Excel ou LibreOffice.</span>
            </span>
          </a>
          <a href="/api/v1/export?format=zip" download className="group flex items-start gap-3 rounded-xl border border-border p-4 transition-colors hover:bg-hover">
            <Archive className="mt-0.5 size-5 shrink-0 text-highlight-500" aria-hidden />
            <span className="min-w-0">
              <span className="block label-sm text-foreground">Tout exporter</span>
              <span className="mt-0.5 block copy-xs text-muted-foreground">Un seul fichier avec toutes tes données et tes documents, à garder en lieu sûr ou à importer sur un autre ordinateur.</span>
            </span>
          </a>
        </div>
      </SettingsCard>

      <SettingsCard title="Importer une sauvegarde" description="Un fichier créé avec « Tout exporter », ou une sauvegarde de Career OS venue d'un autre ordinateur.">
        <input ref={fileRef} type="file" accept=".zip,.gz,.json" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={importing}>
            <FileUp /> Choisir le fichier
          </Button>
          <span className="min-w-0 truncate copy-sm text-muted-foreground" title={file?.name}>
            {file ? file.name : "Aucun fichier choisi"}
          </span>
        </div>
        <RadioGroup value={mode} onValueChange={(m) => setMode(m as "replace" | "merge")} className="gap-2">
          <label className="flex items-start gap-2 copy-sm">
            <RadioGroupItem value="merge" className="mt-0.5" />
            <span>
              <span className="text-foreground">Ajouter à mes données</span>
              <span className="block text-xs text-muted-foreground">Ce qui manque est ajouté, rien n&apos;est effacé.</span>
            </span>
          </label>
          <label className="flex items-start gap-2 copy-sm">
            <RadioGroupItem value="replace" className="mt-0.5" />
            <span>
              <span className="text-foreground">Remplacer toutes mes données</span>
              <span className="block text-xs text-muted-foreground">Pour retrouver exactement ce qu&apos;il y avait dans le fichier, par exemple sur un nouvel ordinateur.</span>
            </span>
          </label>
        </RadioGroup>
        <div className="flex justify-end">
          <Button variant="outline" onClick={doImport} disabled={!file || importing}>
            {importing ? <Loader2 className="animate-spin" /> : <Upload />} Importer
          </Button>
        </div>
      </SettingsCard>

      <SettingsCard title="Exemples pour découvrir" description="Des candidatures, entretiens et documents d'exemple pour essayer Career OS sans risque. Ils sont faciles à retirer et tes propres données ne sont jamais touchées.">
        <div className="flex flex-wrap gap-2">
          {hasDemo ? (
            <Button
              variant="destructive"
              onClick={async () => {
                if (await confirm({ title: "Retirer tous les exemples ?", description: "Seuls les exemples sont supprimés. Tes propres candidatures et documents restent là.", destructive: true, confirmLabel: "Retirer les exemples" }))
                  run(() => deleteDemoAction(), { success: "Exemples retirés" });
              }}
              disabled={pending}
            >
              <Trash2 /> Retirer les exemples
            </Button>
          ) : (
            <Button variant="outline" onClick={() => run(() => seedDemoAction(), { success: "Exemples ajoutés" })} disabled={pending}>
              <Sparkles /> Ajouter les exemples
            </Button>
          )}
          <Button variant="ghost" asChild>
            <Link href="/trash">Corbeille</Link>
          </Button>
          <Button variant="ghost" asChild>
            <Link href="/welcome?again=1">Revoir l&apos;accueil</Link>
          </Button>
        </div>
      </SettingsCard>

      <Collapsible defaultOpen={advancedOpen} id="advanced" className="group/advanced">
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" className="text-muted-foreground">
            <ChevronDown className="transition-transform group-data-[state=open]/advanced:rotate-180" /> Options avancées
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-3">
          <IntegrationSettings appUrl={appUrl} protectedByToken={protectedByToken} />
        </CollapsibleContent>
      </Collapsible>
    </>
  );
}
