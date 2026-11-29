"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { Archive, ArchiveRestore, ArrowLeft, Copy, Download, Eye, FileClock, MoreHorizontal, PenLine, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PageContainer } from "@/components/app/page-header";
import { StageBadge, TagList } from "@/components/app/badges";
import { FormField, TagInput } from "@/components/app/fields";
import { useAppData } from "@/components/app/app-data";
import { useConfirm } from "@/components/app/confirm";
import { useAction } from "@/hooks/use-action";
import { archiveDocumentAction, deleteDocumentAction, deleteVersionAction, updateDocumentAction, updateVersionAction } from "@/app/actions/documents";
import { DOCUMENT_KINDS, type DocumentKind } from "@/lib/constants";
import { formatInstant, formatISODate } from "@/lib/dates";
import type { getDocument } from "@/server/services/documents";
import { FILE_STATUS_CLASS } from "./documents-library";
import { NewVersionDialog } from "./document-dialogs";
import { DocumentPreview } from "./document-preview";
import { cvEditorHref } from "@/lib/documents-catalog";
import { cn } from "@/lib/utils";

type DocDetail = Awaited<ReturnType<typeof getDocument>>;

export function DocumentDetailView({ data, cvId, thumbs }: { data: DocDetail; cvId: string | null; thumbs: string[] }) {
  const router = useRouter();
  const t = useTranslations("documents");
  const tl = useTranslations("labels");
  const format = useFormatter();
  const size = (bytes: number | null) => {
    if (!bytes) return "";
    return bytes > 1024 * 1024 ? t("size.mb", { value: format.number(bytes / 1024 / 1024, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }) : t("size.kb", { value: Math.round(bytes / 1024) });
  };
  const confirm = useConfirm();
  const { run } = useAction();
  const { timezone, dateLocale } = useAppData();
  const doc = data.document;
  const [editing, setEditing] = useState(false);
  const [newVersion, setNewVersion] = useState(false);
  const latest = data.versions[0];
  const [shownId, setShownId] = useState<string | null>(latest?.id ?? null);
  const shown = data.versions.find((v) => v.id === shownId) ?? latest ?? null;

  return (
    <PageContainer wide className="space-y-5">
      <Link href="/documents" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> {t("detail.back")}
      </Link>
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-xs text-muted-foreground">{tl(`documentKind.${doc.kind}`)}</p>
          <h1 className="heading-2xl break-words text-foreground">{doc.name}</h1>
          {doc.description && <p className="text-sm text-muted-foreground">{doc.description}</p>}
          <TagList tags={doc.tags} max={10} />
          <p className="text-sm">
            {data.usages.length ? (
              <span>{t.rich("detail.usedBy", { count: new Set(data.usages.map((u) => u.opportunityId)).size, b: (c) => <span className="font-semibold">{c}</span> })}</span>
            ) : (
              <span className="text-muted-foreground">{t("detail.unused")}</span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {cvId && (
            <Button variant="highlight" asChild>
              <Link href={cvEditorHref(cvId)}>
                <PenLine /> {t("detail.editCv")}
              </Link>
            </Button>
          )}
          <Button variant={cvId ? "outline" : "highlight"} onClick={() => setNewVersion(true)}>
            <Plus /> {t("detail.newVersion")}
          </Button>
          <Button variant="outline" onClick={() => setEditing(true)}>
            <Pencil /> {t("detail.edit")}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={t("detail.moreActions")}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => run(() => archiveDocumentAction(doc.id, !doc.archivedAt), { success: doc.archivedAt ? t("detail.unarchived") : t("detail.archived") })}>
                {doc.archivedAt ? <ArchiveRestore /> : <Archive />} {doc.archivedAt ? t("detail.unarchive") : t("detail.archive")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={async () => {
                  if (await confirm({ title: t("detail.trash.title"), description: t("detail.trash.description"), destructive: true, confirmLabel: t("detail.trash.confirm") }))
                    run(() => deleteDocumentAction(doc.id), { success: t("detail.trash.done"), onSuccess: () => router.push("/documents") });
                }}
              >
                <Trash2 /> {t("detail.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(300px,380px)]">
        <div className="min-w-0 space-y-2">
          <DocumentPreview version={shown} name={doc.name} hasThumb={!!shown && thumbs.includes(shown.id)} />
          {shown && latest && shown.id !== latest.id && (
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {t("viewer.olderVersion", { version: shown.version })}
              <button type="button" className="font-medium text-foreground underline-offset-4 hover:underline" onClick={() => setShownId(latest.id)}>
                {t("viewer.backToLatest")}
              </button>
            </p>
          )}
        </div>
        <div className="min-w-0 space-y-5 lg:sticky lg:top-4 lg:self-start">
          <section className="space-y-2">
            <h2 className="heading-sm text-foreground">{t("detail.versions")}</h2>
            <ul className="surface-list">
              {data.versions.map((v) => (
                <li key={v.id} className={cn("space-y-1 px-3 py-2.5", shown?.id === v.id && data.versions.length > 1 && "bg-selected/60")}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-muted px-1.5 text-xs font-semibold tabular-nums">v{v.version}</span>
                    <span className="text-sm">{v.label ?? <span className="text-muted-foreground">{t("detail.noLabel")}</span>}</span>
                    <span className="text-xs text-muted-foreground">{formatInstant(v.createdAt, { timeZone: timezone, locale: dateLocale, withTime: false })}</span>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className={cn("ml-auto text-xs", FILE_STATUS_CLASS[v.fileStatus])}>{t(`fileStatus.${v.fileStatus}.label`)}</span>
                      </TooltipTrigger>
                      <TooltipContent className="max-w-64">{t(`fileStatus.${v.fileStatus}.hint`)}</TooltipContent>
                    </Tooltip>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="max-w-full truncate font-mono" title={v.displayPath ?? ""}>
                      {v.displayPath ?? v.fileName}
                    </span>
                    {v.displayPath && (
                      <button type="button" onClick={() => (navigator.clipboard.writeText(v.displayPath!), toast.success(t("detail.pathCopied")))} aria-label={t("detail.copyPath")}>
                        <Copy className="size-3" />
                      </button>
                    )}
                    <span>{size(v.sizeBytes)}</span>
                    {/* i18n-ignore: name of the checksum algorithm */}
                    {v.checksum && <span className="font-mono">sha256:{v.checksum.slice(0, 10)}</span>}
                    <span>{v.usageCount ? t("detail.versionUsed", { count: v.usageCount }) : t("detail.versionUnused")}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {data.versions.length > 1 && shown?.id !== v.id && (
                      <Button size="xs" variant="outline" onClick={() => setShownId(v.id)}>
                        <Eye /> {t("detail.show")}
                      </Button>
                    )}
                    {v.snapshotKey && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button size="xs" variant="outline" asChild>
                            <a href={`/api/files/versions/${v.id}?source=snapshot`} target="_blank" rel="noopener noreferrer">
                              <FileClock /> {t("detail.asSent")}
                            </a>
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t("detail.asSentHint")}</TooltipContent>
                      </Tooltip>
                    )}
                    {v.storage !== "EXTERNAL" && (
                      <Button size="xs" variant="ghost" asChild>
                        <a href={`/api/files/versions/${v.id}?source=current`} target="_blank" rel="noopener noreferrer">
                          <Eye /> {t("detail.currentFile")}
                        </a>
                      </Button>
                    )}
                    {v.storage !== "EXTERNAL" && (
                      <Button size="xs" variant="ghost" asChild>
                        <a href={`/api/files/versions/${v.id}?download=1`}>
                          <Download /> {t("detail.download")}
                        </a>
                      </Button>
                    )}
                    <VersionLabelButton id={v.id} label={v.label} notes={v.notes} />
                    {v.usageCount === 0 && data.versions.length > 1 && (
                      <Button
                        size="xs"
                        variant="ghost"
                        className="text-destructive"
                        onClick={async () => {
                          if (await confirm({ title: t("detail.deleteVersion.title", { version: v.version }), description: t("detail.deleteVersion.description"), destructive: true, confirmLabel: t("detail.delete") }))
                            run(() => deleteVersionAction(v.id), { success: t("detail.deleteVersion.done") });
                        }}
                      >
                        <Trash2 /> {t("detail.delete")}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
          <section className="space-y-2">
            <h2 className="heading-sm text-foreground">{t("detail.usedIn")}</h2>
            {data.usages.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("detail.usedInEmpty")}</p>
            ) : (
              <ul className="surface-list">
                {data.usages.map((u) => {
                  const version = data.versions.find((v) => v.id === u.versionId);
                  return (
                    <li key={u.linkId}>
                      <Link href={`/applications/${u.opportunityId}?tab=documents`} className="flex flex-wrap items-center gap-2 px-3 py-2 hover:bg-muted-background">
                        <span className="min-w-0 flex-1 truncate text-sm">
                          {u.organizationName ? `${u.organizationName} — ` : ""}
                          {u.opportunityTitle}
                        </span>
                        <span className="rounded bg-muted px-1 text-xs tabular-nums">v{version?.version}</span>
                        <StageBadge label={u.stageLabel} category={u.stageCategory} />
                        {u.appliedAt && <span className="text-xs text-muted-foreground">{t("detail.appliedOn", { date: formatISODate(u.appliedAt, "dayMonth", dateLocale) })}</span>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
      {newVersion && <NewVersionDialog documentId={doc.id} defaultPath={latest?.storage === "LIBRARY" ? latest.relativePath : null} open={newVersion} onOpenChange={setNewVersion} />}
      {editing && <EditDocumentDialog doc={doc} onClose={() => setEditing(false)} />}
    </PageContainer>
  );
}

function VersionLabelButton({ id, label, notes }: { id: string; label: string | null; notes: string | null }) {
  const t = useTranslations("documents");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const [open, setOpen] = useState(false);
  const [l, setL] = useState(label ?? "");
  const [n, setN] = useState(notes ?? "");
  return (
    <>
      <Button size="xs" variant="ghost" onClick={() => setOpen(true)}>
        <Pencil /> {t("versionLabel.button")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("versionLabel.title")}</DialogTitle>
          </DialogHeader>
          <Input value={l} onChange={(e) => setL(e.target.value)} placeholder={t("versionLabel.placeholder")} />
          <Textarea value={n} onChange={(e) => setN(e.target.value)} rows={3} placeholder={t("versionLabel.notes")} />
          <DialogFooter>
            <Button disabled={pending} onClick={() => run(() => updateVersionAction(id, { label: l || null, notes: n || null }), { success: tc("saved"), onSuccess: () => setOpen(false) })}>
              {tc("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function EditDocumentDialog({ doc, onClose }: { doc: DocDetail["document"]; onClose: () => void }) {
  const t = useTranslations("documents");
  const tc = useTranslations("common");
  const tl = useTranslations("labels");
  const { run, pending } = useAction();
  const [name, setName] = useState(doc.name);
  const [kind, setKind] = useState<DocumentKind>(doc.kind);
  const [description, setDescription] = useState(doc.description ?? "");
  const [tags, setTags] = useState(doc.tags);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("editDialog.title")}</DialogTitle>
        </DialogHeader>
        <FormField label={t("editDialog.name")}>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label={t("editDialog.type")}>
          <Select value={kind} onValueChange={(v) => setKind(v as DocumentKind)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DOCUMENT_KINDS.map((k) => (
                <SelectItem key={k} value={k}>
                  {tl(`documentKind.${k}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label={t("editDialog.description")}>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
        </FormField>
        <FormField label={t("editDialog.tags")}>
          <TagInput value={tags} onChange={setTags} />
        </FormField>
        <DialogFooter>
          <Button disabled={pending || !name.trim()} onClick={() => run(() => updateDocumentAction(doc.id, { name: name.trim(), kind, description: description || null, tags }), { success: tc("saved"), onSuccess: onClose })}>
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
