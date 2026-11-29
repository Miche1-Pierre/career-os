"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Archive, ChevronDown, FileSpreadsheet, FileUp, History, Loader2, RotateCcw, Save, Sparkles, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useConfirm } from "@/components/app/confirm";
import { useAction } from "@/hooks/use-action";
import { createBackupAction, deleteDemoAction, restoreBackupAction, seedDemoAction } from "@/app/actions/settings";
import type { BackupEntry } from "@/lib/backups";
import { formatRelativeInstant } from "@/lib/dates";
import { DATE_LOCALE } from "@/i18n/locales";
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
  const t = useTranslations("settings.data");
  const locale = useLocale();
  const router = useRouter();
  const { run, pending } = useAction();
  const confirm = useConfirm();
  /** « 28 novembre 2026 à 14:05 », "28 November 2026 at 14:05". */
  const backupDateText = (date: string | Date) => {
    const d = typeof date === "string" ? new Date(date) : date;
    if (Number.isNaN(d.getTime())) return "";
    const day = new Intl.DateTimeFormat(DATE_LOCALE[locale], { day: "numeric", month: "long", year: "numeric", timeZone }).format(d);
    const time = new Intl.DateTimeFormat(DATE_LOCALE[locale], { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(d);
    return t("backups.date", { day, time });
  };
  const backupLabel = (kind: string) =>
    kind === "auto" ? t("backups.kind.auto") : kind === "manual" ? t("backups.kind.manual") : kind === "pre-restore" || kind === "pre" ? t("backups.kind.preRestore") : t("backups.kind.other");
  const schedule =
    !Number.isFinite(autoBackupHours) || autoBackupHours <= 0
      ? t("backups.scheduleOff")
      : autoBackupHours === 24
        ? t("backups.scheduleDaily")
        : autoBackupHours > 24 && autoBackupHours % 24 === 0
          ? t("backups.scheduleDays", { days: autoBackupHours / 24 })
          : t("backups.scheduleHours", { hours: autoBackupHours });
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
    const when = backupDateText(b.createdAt);
    const ok = await confirm({
      title: t("backups.restoreTitle", { when }),
      description: t("backups.restoreDescription"),
      destructive: true,
      confirmLabel: t("backups.restore"),
    });
    if (ok) run(() => restoreBackupAction(b.name), { success: t("backups.restored") });
  };

  const doImport = async () => {
    if (!file) return;
    const ok = await confirm(
      mode === "replace"
        ? {
            title: t("import.replaceTitle"),
            description: t("import.replaceDescription"),
            destructive: true,
            confirmLabel: t("import.replaceConfirm"),
          }
        : {
            title: t("import.mergeTitle"),
            description: t("import.mergeDescription"),
            confirmLabel: t("import.mergeConfirm"),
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
        toast.error(body?.error?.message ?? t("import.failed"));
        return;
      }
      const n = body?.data?.counts?.opportunities ?? 0;
      toast.success(n === 0 ? t("import.done") : t("import.doneCount", { count: n }));
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    } catch {
      toast.error(t("import.failedRetry"));
    } finally {
      setImporting(false);
    }
  };

  return (
    <>
      <SettingsCard title={t("backups.title")} description={schedule}>
        <div className="flex flex-col gap-3 rounded-xl bg-muted-background p-4 @lg:flex-row @lg:items-center @lg:justify-between">
          <div className="min-w-0 space-y-0.5">
            <p className="label-sm text-foreground">
              {latest ? t("backups.latest", { when: formatRelativeInstant(latest.createdAt, new Date(), locale) }) : t("backups.none")}
            </p>
            <p className="copy-xs text-muted-foreground">
              {latest
                ? autoBackupHours > 0
                  ? t("backups.kept", { count: keepCount })
                  : t("backups.remember")
                : autoBackupHours > 0
                  ? t("backups.firstAuto")
                  : t("backups.remember")}
            </p>
          </div>
          <Button variant="highlight" className="shrink-0" onClick={() => run(() => createBackupAction(), { success: t("backups.saved") })} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <Save />} {t("backups.saveNow")}
          </Button>
        </div>

        {backups.length > 0 && (
          <div className="space-y-2">
            <ul className="surface-list rounded-xl">
              {visible.map((b) => (
                <li key={b.name} className="flex items-center gap-3 border-b border-separator px-3 py-2.5 last:border-b-0">
                  <History className="size-4 shrink-0 text-faint" aria-hidden />
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="copy-sm text-foreground">{backupDateText(b.createdAt)}</span>
                    <span className={cn("rounded-full px-2 py-0.5 text-xs whitespace-nowrap", KIND_CHIP[b.kind] ?? KIND_CHIP.auto)}>{backupLabel(b.kind)}</span>
                  </div>
                  <Button size="xs" variant="ghost" onClick={() => restore(b)} disabled={pending}>
                    <RotateCcw /> {t("backups.restore")}
                  </Button>
                </li>
              ))}
            </ul>
            {backups.length > visible.length && (
              <Button size="sm" variant="ghost" onClick={() => setShowAll(true)}>
                {t("backups.older")}
              </Button>
            )}
          </div>
        )}
      </SettingsCard>

      <SettingsCard title={t("export.title")} description={t("export.description")}>
        <div className="grid gap-3 @lg:grid-cols-2">
          <a href="/api/v1/export?format=sheets" download className="group flex items-start gap-3 rounded-xl border border-border p-4 transition-colors hover:bg-hover">
            <FileSpreadsheet className="mt-0.5 size-5 shrink-0 text-success-700" aria-hidden />
            <span className="min-w-0">
              <span className="block label-sm text-foreground">{t("export.sheets")}</span>
              <span className="mt-0.5 block copy-xs text-muted-foreground">{t("export.sheetsHint")}</span>
            </span>
          </a>
          <a href="/api/v1/export?format=zip" download className="group flex items-start gap-3 rounded-xl border border-border p-4 transition-colors hover:bg-hover">
            <Archive className="mt-0.5 size-5 shrink-0 text-highlight-500" aria-hidden />
            <span className="min-w-0">
              <span className="block label-sm text-foreground">{t("export.zip")}</span>
              <span className="mt-0.5 block copy-xs text-muted-foreground">{t("export.zipHint")}</span>
            </span>
          </a>
        </div>
      </SettingsCard>

      <SettingsCard title={t("import.title")} description={t("import.description")}>
        <input ref={fileRef} type="file" accept=".zip,.gz,.json" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={importing}>
            <FileUp /> {t("import.choose")}
          </Button>
          <span className="min-w-0 truncate copy-sm text-muted-foreground" title={file?.name}>
            {file ? file.name : t("import.none")}
          </span>
        </div>
        <RadioGroup value={mode} onValueChange={(m) => setMode(m as "replace" | "merge")} className="gap-2">
          <label className="flex items-start gap-2 copy-sm">
            <RadioGroupItem value="merge" className="mt-0.5" />
            <span>
              <span className="text-foreground">{t("import.merge")}</span>
              <span className="block text-xs text-muted-foreground">{t("import.mergeHint")}</span>
            </span>
          </label>
          <label className="flex items-start gap-2 copy-sm">
            <RadioGroupItem value="replace" className="mt-0.5" />
            <span>
              <span className="text-foreground">{t("import.replace")}</span>
              <span className="block text-xs text-muted-foreground">{t("import.replaceHint")}</span>
            </span>
          </label>
        </RadioGroup>
        <div className="flex justify-end">
          <Button variant="outline" onClick={doImport} disabled={!file || importing}>
            {importing ? <Loader2 className="animate-spin" /> : <Upload />} {t("import.button")}
          </Button>
        </div>
      </SettingsCard>

      <SettingsCard title={t("demo.title")} description={t("demo.description")}>
        <div className="flex flex-wrap gap-2">
          {hasDemo ? (
            <Button
              variant="destructive"
              onClick={async () => {
                if (await confirm({ title: t("demo.removeTitle"), description: t("demo.removeDescription"), destructive: true, confirmLabel: t("demo.remove") }))
                  run(() => deleteDemoAction(), { success: t("demo.removed") });
              }}
              disabled={pending}
            >
              <Trash2 /> {t("demo.remove")}
            </Button>
          ) : (
            <Button variant="outline" onClick={() => run(() => seedDemoAction(), { success: t("demo.added") })} disabled={pending}>
              <Sparkles /> {t("demo.add")}
            </Button>
          )}
          <Button variant="ghost" asChild>
            <Link href="/trash">{t("demo.trash")}</Link>
          </Button>
          <Button variant="ghost" asChild>
            <Link href="/welcome?again=1">{t("demo.welcome")}</Link>
          </Button>
        </div>
      </SettingsCard>

      <Collapsible defaultOpen={advancedOpen} id="advanced" className="group/advanced">
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" className="text-muted-foreground">
            <ChevronDown className="transition-transform group-data-[state=open]/advanced:rotate-180" /> {t("advanced")}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-3">
          <IntegrationSettings appUrl={appUrl} protectedByToken={protectedByToken} />
        </CollapsibleContent>
      </Collapsible>
    </>
  );
}
