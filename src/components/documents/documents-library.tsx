"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AlertTriangle, Eye, FileText, Plus, RefreshCw, ScanSearch, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { TagList } from "@/components/app/badges";
import { ListIcon, SectionHeader } from "@/components/app/sparkle";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/app/empty-state";
import { useAppData } from "@/components/app/app-data";
import type { DocumentKind } from "@/lib/constants";
import { formatISODate } from "@/lib/dates";
import { normalizeText } from "@/lib/text";
import type { DocumentListItem, FileStatus } from "@/server/services/documents";
import { NewDocumentDialog, NewVersionDialog, ScanLibraryDialog } from "./document-dialogs";
import { cn } from "@/lib/utils";

/** Color of each file status (labels and hints: `documents.fileStatus.<status>`). */
export const FILE_STATUS_CLASS: Record<FileStatus, string> = {
  ok: "text-emerald-700 dark:text-emerald-300",
  modified: "text-info-800",
  missing: "text-warning-600",
  external: "text-muted-foreground",
  snapshot_only: "text-sky-600 dark:text-sky-400",
};

const GROUPS: { key: "cv" | "coverLetters" | "academic" | "certificates" | "portfolio" | "other"; kinds: DocumentKind[] }[] = [
  { key: "cv", kinds: ["CV"] },
  { key: "coverLetters", kinds: ["COVER_LETTER"] },
  { key: "academic", kinds: ["TRANSCRIPT", "DIPLOMA", "RECOMMENDATION"] },
  { key: "certificates", kinds: ["CERTIFICATE", "LANGUAGE_CERT"] },
  { key: "portfolio", kinds: ["PORTFOLIO", "PRESENTATION"] },
  { key: "other", kinds: ["ID_DOCUMENT", "OTHER"] },
];

export function DocumentsLibrary({ docs, library, openNew, showArchived }: { docs: DocumentListItem[]; library: { root: string; hostRoot: string; exists: boolean; writable: boolean }; openNew?: boolean; showArchived: boolean }) {
  const router = useRouter();
  const t = useTranslations("documents");
  const tl = useTranslations("labels");
  const { dateLocale } = useAppData();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(!!openNew);
  const [scanning, setScanning] = useState(false);
  const [versionFor, setVersionFor] = useState<{ id: string; path: string | null } | null>(null);
  const filtered = useMemo(() => {
    const n = normalizeText(q);
    return n ? docs.filter((d) => normalizeText(`${d.name} ${d.tags.join(" ")} ${tl(`documentKind.${d.kind}`)} ${d.latest?.fileName ?? ""}`).includes(n)) : docs;
  }, [docs, q, tl]);

  return (
    <PageContainer>
      <PageHeader
        title={t("library.title")}
        description={t("library.description")}
        actions={
          <>
            <Button variant="outline" onClick={() => setScanning(true)} disabled={!library.exists}>
              <ScanSearch /> {t("library.scan")}
            </Button>
            <Button onClick={() => setAdding(true)}>
              <Plus /> {t("library.add")}
            </Button>
          </>
        }
      />
      {/* Where files live is Career OS's business: only say something when the folder can't be used. */}
      {(!library.exists || !library.writable) && (
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-warning-50 px-3 py-2 text-sm text-warning-700">
          <AlertTriangle className="size-4 shrink-0" />
          {library.exists ? t("library.readOnly") : t("library.folderMissing")}
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("library.filter")} className="h-8 pl-8" />
        </div>
        <div className="flex items-center gap-2">
          <Switch id="arch" size="sm" checked={showArchived} onCheckedChange={(v) => router.push(v ? "/documents?archived=1" : "/documents")} />
          <Label htmlFor="arch" className="text-xs text-muted-foreground">
            {t("library.showArchived")}
          </Label>
        </div>
      </div>
      {docs.length === 0 ? (
        <EmptyState icon={FileText} title={showArchived ? t("library.emptyArchived.title") : t("library.empty.title")} description={showArchived ? t("library.emptyArchived.description") : t("library.empty.description")}>
          {showArchived ? (
            <Button variant="outline" onClick={() => router.push("/documents")}>
              {t("library.emptyArchived.action")}
            </Button>
          ) : (
            <Button variant="outline" onClick={() => setAdding(true)}>
              <Plus /> {t("library.add")}
            </Button>
          )}
        </EmptyState>
      ) : filtered.length === 0 ? (
        <EmptyState icon={FileText} title={t("library.noResults.title")} description={t("library.noResults.description")}>
          <Button variant="outline" onClick={() => setQ("")}>
            {t("library.noResults.action")}
          </Button>
        </EmptyState>
      ) : (
        <div className="space-y-6">
          {GROUPS.map((group) => {
            const items = filtered.filter((d) => group.kinds.includes(d.kind));
            if (!items.length) return null;
            return (
              <section key={group.key} className="space-y-3">
                <SectionHeader title={t(`library.groups.${group.key}`)} count={items.length} />
                <ul className="surface-list">
                  {items.map((d) => {
                    const status = d.latest?.fileStatus ?? "missing";
                    return (
                      <li key={d.id} className="flex flex-wrap items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-muted-background">
                        <ListIcon icon={FileText} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link href={`/documents/${d.id}`} className="text-sm font-medium text-foreground hover:underline">
                              {d.name}
                            </Link>
                            {d.latest && <Badge size="sm" className="tabular-nums">v{d.latest.version}</Badge>}
                            {d.archivedAt && <span className="text-[10px] text-muted-foreground">{t("library.archived")}</span>}
                            {d.isDemo && <span className="rounded-md bg-info-50 px-1 text-[10px] font-medium text-info-800">{t("library.demo")}</span>}
                            <TagList tags={d.tags} max={3} />
                          </div>
                          <p className="truncate text-xs text-muted-foreground">
                            {d.latest ? `${d.latest.fileName ?? ""} · ${formatISODate(String(d.latest.createdAt).slice(0, 10), "medium", dateLocale)}${d.latest.label ? ` · ${d.latest.label}` : ""}` : t("library.noVersion")}
                          </p>
                        </div>
                        <span className="text-sm text-muted-foreground tabular-nums">{d.usageCount ? t("library.usedBy", { count: d.usageCount }) : t("library.unused")}</span>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className={cn("text-xs font-medium", FILE_STATUS_CLASS[status])}>{t(`fileStatus.${status}.label`)}</span>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-64">{t(`fileStatus.${status}.hint`)}</TooltipContent>
                        </Tooltip>
                        {status === "modified" && d.latest && (
                          <Button size="xs" variant="outline" onClick={() => setVersionFor({ id: d.id, path: d.latest!.relativePath })}>
                            <RefreshCw /> {t("library.newVersion")}
                          </Button>
                        )}
                        {d.latest && d.latest.storage !== "EXTERNAL" && (
                          <Button size="icon-xs" variant="ghost-secondary" asChild>
                            <a href={`/api/files/versions/${d.latest.id}?source=current`} target="_blank" rel="noopener noreferrer" aria-label={t("library.open")}>
                              <Eye />
                            </a>
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      {adding && <NewDocumentDialog open={adding} onOpenChange={setAdding} libraryHostRoot={library.hostRoot} />}
      {scanning && <ScanLibraryDialog open={scanning} onOpenChange={setScanning} />}
      {versionFor && <NewVersionDialog documentId={versionFor.id} defaultPath={versionFor.path} open={!!versionFor} onOpenChange={(o) => !o && setVersionFor(null)} />}
    </PageContainer>
  );
}
