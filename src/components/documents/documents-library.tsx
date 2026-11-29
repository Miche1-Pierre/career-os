"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, Copy, Download, Eye, FileText, LayoutGrid, List as ListIcon, Loader2, MoreHorizontal, PenLine, Pencil, Plus, RefreshCw, ScanSearch, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { SectionHeader } from "@/components/app/sparkle";
import { EmptyState } from "@/components/app/empty-state";
import { useAppData } from "@/components/app/app-data";
import { useConfirm } from "@/components/app/confirm";
import { useAction } from "@/hooks/use-action";
import { createBlankVariantAction, deleteVariantAction, duplicateVariantAction, exportVariantAction, renameVariantAction, saveDesignAction } from "@/app/actions/cv";
import { buildCatalog, countByGroup, cvEditorHref, DOCUMENT_GROUP_KEYS, groupCatalog, parseKindFilter, type CatalogItem, type KindFilter } from "@/lib/documents-catalog";
import { layoutToFit, type CvDesign } from "@/lib/cv-design";
import type { CvBlock, CvEntryView, CvHeader, CvLang, CvStyle } from "@/lib/cv";
import { formatInstant, formatISODate } from "@/lib/dates";
import { normalizeText } from "@/lib/text";
import type { DocumentListItem, FileStatus } from "@/server/services/documents";
import { createDomMeasure, FitPageThumb, loadCvFonts } from "@/components/cv/design-view";
import { NewDocumentDialog, NewVersionDialog, ScanLibraryDialog } from "./document-dialogs";
import { DocThumb } from "./doc-thumb";
import { cn } from "@/lib/utils";

/** Color of each file status (labels and hints: `documents.fileStatus.<status>`). */
export const FILE_STATUS_CLASS: Record<FileStatus, string> = {
  ok: "text-emerald-700 dark:text-emerald-300",
  modified: "text-info-800",
  missing: "text-warning-600",
  external: "text-muted-foreground",
  snapshot_only: "text-sky-600 dark:text-sky-400",
};

/** A CV made in the editor (its layout, and the PDFs exported from it). */
export interface CvCard {
  id: string;
  name: string;
  lang: CvLang;
  design: CvDesign | null;
  header: CvHeader;
  sections: CvBlock[];
  style: CvStyle;
  documentId: string | null;
  updatedAt: string;
}

type Item = CatalogItem<DocumentListItem, CvCard>;
type View = "grid" | "list";
const VIEW_KEY = "careeros.documents.view";

export function DocumentsLibrary({
  docs,
  cvs,
  entries,
  thumbs,
  library,
  openNew,
  showArchived,
  initialKind,
}: {
  docs: DocumentListItem[];
  cvs: CvCard[];
  entries: CvEntryView[];
  thumbs: string[];
  library: { root: string; hostRoot: string; exists: boolean; writable: boolean };
  openNew?: boolean;
  showArchived: boolean;
  initialKind?: string;
}) {
  const router = useRouter();
  const t = useTranslations("documents");
  const tl = useTranslations("labels");
  const locale = useLocale();
  const { run, pending } = useAction();
  const [q, setQ] = useState("");
  const [filter, setFilterState] = useState<KindFilter>(() => parseKindFilter(initialKind));
  const [view, setViewState] = useState<View>("grid");
  const [adding, setAdding] = useState(!!openNew);
  const [scanning, setScanning] = useState(false);
  const [versionFor, setVersionFor] = useState<{ id: string; path: string | null } | null>(null);
  const [renaming, setRenaming] = useState<CvCard | null>(null);
  const hasThumb = useMemo(() => new Set(thumbs), [thumbs]);

  // The chosen view is remembered on this computer.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after hydration (the server has no storage)
      if (saved === "list" || saved === "grid") setViewState(saved);
    } catch {
      // storage unavailable: grid
    }
  }, []);
  const setView = (v: View) => {
    setViewState(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      // not remembered, still applied
    }
  };
  // The filter is in the address (shareable, survives a reload) without asking the server again.
  const setFilter = (f: KindFilter) => {
    setFilterState(f);
    const url = new URL(window.location.href);
    if (f === "all") url.searchParams.delete("kind");
    else url.searchParams.set("kind", f);
    window.history.replaceState(null, "", url);
  };

  // CVs never opened in the editor (no layout yet): laid out once like their PDF (measured with the real fonts), then
  // saved. A CV that has a layout (edited, duplicated) is always shown as it is.
  const [laidOut, setLaidOut] = useState<Record<string, CvDesign>>({});
  const designOf = (c: CvCard) => c.design ?? laidOut[c.id] ?? null;
  const missing = cvs.filter((c) => !c.design && !laidOut[c.id]);
  useEffect(() => {
    if (!missing.length) return;
    let alive = true;
    void loadCvFonts().then(async () => {
      if (!alive) return;
      const { measure, dispose } = createDomMeasure();
      const map = new Map(entries.map((e) => [e.id, e]));
      const made: Record<string, CvDesign> = {};
      try {
        for (const c of missing) made[c.id] = layoutToFit({ header: c.header, sections: c.sections, entries: map, style: c.style }, measure);
      } finally {
        dispose();
      }
      if (!alive) return;
      setLaidOut((d) => ({ ...d, ...made }));
      for (const [id, design] of Object.entries(made)) await saveDesignAction(id, design);
    });
    return () => {
      alive = false;
    };
    // Runs once per set of CVs to convert.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing.map((c) => c.id).join()]);

  const items = useMemo(() => buildCatalog(docs, cvs), [docs, cvs]);
  const searched = useMemo(() => {
    const n = normalizeText(q);
    if (!n) return items;
    return items.filter((i) => {
      const d = i.doc;
      const name = i.type === "cv" ? i.cv.name : (d?.name ?? "");
      return normalizeText(`${name} ${d?.tags.join(" ") ?? ""} ${tl(`documentKind.${d?.kind ?? "CV"}`)} ${d?.latest?.fileName ?? ""}`).includes(n);
    });
  }, [items, q, tl]);
  const counts = useMemo(() => countByGroup(items), [items]);
  // The CV section is always there (it is where CVs are created), unless the person searches or filters elsewhere.
  const groups = useMemo(() => {
    const g = groupCatalog(searched, filter);
    if (!q && (filter === "all" || filter === "cv") && !g.some((x) => x.key === "cv")) g.unshift({ key: "cv", items: [] });
    return g;
  }, [searched, filter, q]);

  // A new CV is written in the interface's language (both are CV languages).
  const createCv = () => run(() => createBlankVariantAction("CV", locale), { onSuccess: (d) => router.push(cvEditorHref(d.id)) });

  return (
    <PageContainer>
      <PageHeader
        title={t("library.title")}
        description={t("library.description")}
        actions={
          <>
            <Button variant="outline" onClick={createCv} disabled={pending}>
              <PenLine /> {t("library.createCv")}
            </Button>
            <Button variant="highlight" onClick={() => setAdding(true)}>
              <Plus /> {t("library.add")}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={t("library.more")}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setScanning(true)} disabled={!library.exists}>
                  <ScanSearch /> {t("library.scan")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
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

      <div className="mb-5 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("library.filter")} className="h-8 pl-8" aria-label={t("library.filter")} />
          </div>
          <div className="flex items-center gap-2">
            <Switch id="arch" size="sm" checked={showArchived} onCheckedChange={(v) => router.push(v ? "/documents?archived=1" : "/documents")} />
            <Label htmlFor="arch" className="text-xs text-muted-foreground">
              {t("library.showArchived")}
            </Label>
          </div>
          <ToggleGroup type="single" value={view} onValueChange={(v) => v && setView(v as View)} variant="outline" size="sm" className="ml-auto" aria-label={t("library.view.label")}>
            <ToggleGroupItem value="grid" aria-label={t("library.view.grid")} title={t("library.view.grid")}>
              <LayoutGrid />
            </ToggleGroupItem>
            <ToggleGroupItem value="list" aria-label={t("library.view.list")} title={t("library.view.list")}>
              <ListIcon />
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
        <div role="tablist" aria-label={t("library.kindFilter")} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden">
          <FilterChip active={filter === "all"} onClick={() => setFilter("all")} label={t("library.all")} count={items.length} />
          {DOCUMENT_GROUP_KEYS.filter((k) => counts[k] > 0 || k === "cv" || filter === k).map((k) => (
            <FilterChip key={k} active={filter === k} onClick={() => setFilter(k)} label={t(`library.groups.${k}`)} count={counts[k]} />
          ))}
        </div>
      </div>

      {items.length === 0 && showArchived ? (
        <EmptyState icon={FileText} title={t("library.emptyArchived.title")} description={t("library.emptyArchived.description")}>
          <Button variant="outline" onClick={() => router.push("/documents")}>
            {t("library.emptyArchived.action")}
          </Button>
        </EmptyState>
      ) : q && searched.length === 0 ? (
        <EmptyState icon={FileText} title={t("library.noResults.title")} description={t("library.noResults.description")}>
          <Button variant="outline" onClick={() => setQ("")}>
            {t("library.noResults.action")}
          </Button>
        </EmptyState>
      ) : groups.length === 0 ? (
        <EmptyState icon={FileText} title={t("library.emptyGroup.title")} description={t("library.emptyGroup.description")}>
          <Button variant="outline" onClick={() => setAdding(true)}>
            <Plus /> {t("library.add")}
          </Button>
        </EmptyState>
      ) : (
        <div className="space-y-8">
          {groups.map((group) => (
            <section key={group.key} className="space-y-3">
              <SectionHeader
                title={t(`library.groups.${group.key}`)}
                count={group.items.length}
                action={
                  group.key === "cv" && group.items.length > 0 ? (
                    <Button size="sm" variant="ghost" onClick={createCv} disabled={pending}>
                      <Plus /> {t("library.createCv")}
                    </Button>
                  ) : undefined
                }
              />
              {view === "grid" ? (
                <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] sm:gap-x-5">
                  {group.key === "cv" && group.items.length === 0 && (
                    <li>
                      <NewCvTile onClick={createCv} disabled={pending} />
                    </li>
                  )}
                  {group.items.map((item) => (
                    <li key={item.key} className="min-w-0">
                      {item.type === "cv" ? (
                        <CvTile item={item} design={designOf(item.cv)} onRename={() => setRenaming(item.cv)} />
                      ) : (
                        <DocTile doc={item.doc} hasThumb={!!item.doc.latest && hasThumb.has(item.doc.latest.id)} onNewVersion={() => setVersionFor({ id: item.doc.id, path: item.doc.latest?.relativePath ?? null })} />
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <ul className="surface-list">
                  {group.key === "cv" && group.items.length === 0 && (
                    <li>
                      <button type="button" onClick={createCv} disabled={pending} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-muted-foreground transition-colors hover:bg-muted-background hover:text-foreground">
                        <span className="flex h-14 w-10 shrink-0 items-center justify-center rounded-md border border-dashed border-border">
                          <Plus className="size-4" />
                        </span>
                        {t("library.newCvTile.title")}
                      </button>
                    </li>
                  )}
                  {group.items.map((item) => (
                    <Row key={item.key} item={item} design={item.type === "cv" ? designOf(item.cv) : null} hasThumb={!!item.doc?.latest && hasThumb.has(item.doc.latest.id)} onNewVersion={(doc) => setVersionFor({ id: doc.id, path: doc.latest?.relativePath ?? null })} onRename={(cv) => setRenaming(cv)} />
                  ))}
                </ul>
              )}
            </section>
          ))}
          {filter === "all" && !q && !items.some((i) => i.type === "doc") && (
            <EmptyState icon={FileText} title={t("library.empty.title")} description={t("library.empty.description")}>
              <Button variant="outline" onClick={() => setAdding(true)}>
                <Plus /> {t("library.add")}
              </Button>
            </EmptyState>
          )}
        </div>
      )}
      {adding && <NewDocumentDialog open={adding} onOpenChange={setAdding} libraryHostRoot={library.hostRoot} />}
      {scanning && <ScanLibraryDialog open={scanning} onOpenChange={setScanning} />}
      {versionFor && <NewVersionDialog documentId={versionFor.id} defaultPath={versionFor.path} open={!!versionFor} onOpenChange={(o) => !o && setVersionFor(null)} />}
      {renaming && <RenameCvDialog cv={renaming} onClose={() => setRenaming(null)} />}
    </PageContainer>
  );
}

function FilterChip({ active, onClick, label, count }: { active: boolean; onClick: () => void; label: string; count: number }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm whitespace-nowrap transition-colors",
        active ? "border-transparent bg-primary-800 text-primary-50 dark:bg-stone-100 dark:text-stone-900" : "border-border bg-background text-muted-foreground hover:bg-hover hover:text-foreground",
      )}
    >
      {label}
      <span className={cn("text-xs tabular-nums", active ? "opacity-70" : "text-faint")}>{count}</span>
    </button>
  );
}

/** The paper look of a preview (A4 proportions, white, light shadow). */
function Paper({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("relative aspect-[1/1.4142] w-full overflow-hidden rounded-lg border border-border bg-white shadow-card transition-[transform,box-shadow] duration-150 group-hover:-translate-y-0.5 group-hover:shadow-md motion-reduce:transition-none motion-reduce:group-hover:translate-y-0", className)}>{children}</div>;
}

function NewCvTile({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  const t = useTranslations("documents");
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="group block w-full text-left">
      <div className="flex aspect-[1/1.4142] w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted-background px-3 text-center transition-colors group-hover:border-highlight-300 group-hover:bg-highlight-50">
        <span className="flex size-10 items-center justify-center rounded-full bg-background text-highlight-600 shadow-card">
          <Plus className="size-5" />
        </span>
        <span className="copy-xs text-muted-foreground">{t("library.newCvTile.description")}</span>
      </div>
      <p className="mt-2 truncate text-sm font-medium text-foreground">{t("library.newCvTile.title")}</p>
    </button>
  );
}

function useCvActions(cv: CvCard) {
  const t = useTranslations("cv");
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [exporting, setExporting] = useState(false);
  const exportPdf = () => {
    setExporting(true);
    run(() => exportVariantAction(cv.id), {
      success: (d) => t("editor.exported", { fileName: d.fileName ?? "" }),
      onSuccess: (d) => {
        setExporting(false);
        window.open(`/api/files/versions/${d.versionId}?download=1`, "_blank");
      },
      onError: () => setExporting(false),
    });
  };
  const duplicate = () => run(() => duplicateVariantAction(cv.id), { success: t("list.duplicated") });
  const remove = async () => {
    if (await confirm({ title: t("list.deleteConfirm.title", { name: cv.name }), description: t("list.deleteConfirm.description"), confirmLabel: t("list.delete"), destructive: true }))
      run(() => deleteVariantAction(cv.id), { success: t("list.deleted") });
  };
  return { exportPdf, exporting, duplicate, remove, pending };
}

function CvMenu({ item, onRename, triggerClassName }: { item: Extract<Item, { type: "cv" }>; onRename: () => void; triggerClassName?: string }) {
  const t = useTranslations("cv");
  const td = useTranslations("documents");
  const { exportPdf, exporting, duplicate, remove, pending } = useCvActions(item.cv);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-xs" aria-label={t("list.moreActions")} className={triggerClassName}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link href={cvEditorHref(item.cv.id)}>
            <PenLine /> {t("list.openEditor")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={exportPdf} disabled={exporting}>
          {exporting ? <Loader2 className="animate-spin" /> : <Download />} {t("list.exportPdf")}
        </DropdownMenuItem>
        {item.doc && (
          <DropdownMenuItem asChild>
            <Link href={`/documents/${item.doc.id}`}>
              <Eye /> {td("card.versions")}
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={onRename}>
          <Pencil /> {t("list.rename")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={duplicate} disabled={pending}>
          <Copy /> {t("list.duplicate")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => void remove()}>
          <Trash2 /> {t("list.delete")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function CvTile({ item, design, onRename }: { item: Extract<Item, { type: "cv" }>; design: CvDesign | null; onRename: () => void }) {
  const t = useTranslations("documents");
  const tc = useTranslations("cv");
  const { cv, doc } = item;
  return (
    <div className="group relative">
      <Link href={cvEditorHref(cv.id)} className="block rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" aria-label={tc("list.openAria", { name: cv.name })}>
        <Paper>
          {design ? (
            <FitPageThumb page={design.pages[0]} className="w-full" />
          ) : (
            <div className="flex size-full items-center justify-center text-xs text-muted-foreground">
              <Loader2 className="mr-1.5 size-3.5 animate-spin" /> {tc("list.layingOut")}
            </div>
          )}
          {design && design.pages.length > 1 && <span className="absolute top-2 right-2 rounded-md bg-background/90 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">{tc("list.pages", { count: design.pages.length })}</span>}
          <span className="pointer-events-none absolute inset-x-0 bottom-3 hidden justify-center group-hover:flex">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-800 px-3 py-1 text-xs font-medium text-primary-50 shadow-md dark:bg-stone-100 dark:text-stone-900">
              <PenLine className="size-3.5" /> {t("card.edit")}
            </span>
          </span>
        </Paper>
      </Link>
      <TileFooter
        title={cv.name}
        meta={<CvMeta cv={cv} />}
        usage={<Usage count={doc?.usageCount ?? 0} exported={!!doc?.latest} />}
        badges={<EditableChip />}
        menu={<CvMenu item={item} onRename={onRename} />}
      />
    </div>
  );
}

/** Marks the CVs that open in the editor (the other documents are files). */
function EditableChip() {
  const t = useTranslations("documents");
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-highlight-50 px-1.5 text-[11px] font-medium text-highlight-700">
      <PenLine className="size-3" /> {t("card.editable")}
    </span>
  );
}

function CvMeta({ cv }: { cv: CvCard }) {
  const tc = useTranslations("cv");
  const { dateLocale, timezone } = useAppData();
  return <>{tc("list.updated", { lang: cv.lang.toUpperCase(), date: formatInstant(cv.updatedAt, { timeZone: timezone, locale: dateLocale, withTime: false }) })}</>;
}

function Usage({ count, exported = true }: { count: number; exported?: boolean }) {
  const t = useTranslations("documents");
  const tc = useTranslations("cv");
  if (!exported) return <span className="text-faint">{tc("list.notExported")}</span>;
  return count ? <span className="text-foreground">{t("library.usedBy", { count })}</span> : <span className="text-faint">{t("library.unused")}</span>;
}

function TileFooter({ title, meta, usage, menu, badges }: { title: string; meta: React.ReactNode; usage: React.ReactNode; menu?: React.ReactNode; badges?: React.ReactNode }) {
  return (
    <div className="mt-2 flex items-start gap-1">
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="truncate text-sm font-medium text-foreground" title={title}>
          {title}
        </p>
        <p className="truncate text-xs text-muted-foreground">{meta}</p>
        <p className="flex min-w-0 items-center gap-1.5 truncate text-xs">
          {usage}
          {badges}
        </p>
      </div>
      {menu}
    </div>
  );
}

function DocMeta({ doc }: { doc: DocumentListItem }) {
  const t = useTranslations("documents");
  const tl = useTranslations("labels");
  const { dateLocale } = useAppData();
  if (!doc.latest) return <>{t("card.metaNoVersion", { kind: tl(`documentKind.${doc.kind}`) })}</>;
  return <>{t("card.meta", { kind: tl(`documentKind.${doc.kind}`), version: doc.latest.version, date: formatISODate(String(doc.latest.createdAt).slice(0, 10), "medium", dateLocale) })}</>;
}

function StatusBadge({ status }: { status: FileStatus }) {
  const t = useTranslations("documents");
  if (status === "ok") return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn("shrink-0 text-xs font-medium", FILE_STATUS_CLASS[status])}>{t(`fileStatus.${status}.label`)}</span>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">{t(`fileStatus.${status}.hint`)}</TooltipContent>
    </Tooltip>
  );
}

function DocMenu({ doc, onNewVersion }: { doc: DocumentListItem; onNewVersion: () => void }) {
  const t = useTranslations("documents");
  const latest = doc.latest;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-xs" aria-label={t("detail.moreActions")}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link href={`/documents/${doc.id}`}>
            <Eye /> {t("card.details")}
          </Link>
        </DropdownMenuItem>
        {latest && latest.storage !== "EXTERNAL" && (
          <DropdownMenuItem asChild>
            <a href={`/api/files/versions/${latest.id}?download=1`}>
              <Download /> {t("detail.download")}
            </a>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={onNewVersion}>
          <RefreshCw /> {t("library.newVersion")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DocChips({ doc }: { doc: DocumentListItem }) {
  const t = useTranslations("documents");
  return (
    <>
      {doc.archivedAt && <span className="shrink-0 rounded-md bg-muted px-1 text-[10px] text-muted-foreground">{t("library.archived")}</span>}
      {doc.isDemo && <span className="shrink-0 rounded-md bg-info-50 px-1 text-[10px] font-medium text-info-800">{t("library.demo")}</span>}
    </>
  );
}

function DocTile({ doc, hasThumb, onNewVersion }: { doc: DocumentListItem; hasThumb: boolean; onNewVersion: () => void }) {
  const t = useTranslations("documents");
  const status = doc.latest?.fileStatus ?? "missing";
  return (
    <div className="group relative">
      <Link href={`/documents/${doc.id}`} className="block rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" aria-label={t("card.openAria", { name: doc.name })}>
        <Paper>
          <DocThumb version={doc.latest} hasThumb={hasThumb} alt="" />
          {status === "modified" && <span className="absolute top-2 right-2 size-2.5 rounded-full bg-info-500 ring-2 ring-white" aria-hidden />}
        </Paper>
      </Link>
      <TileFooter
        title={doc.name}
        meta={<DocMeta doc={doc} />}
        usage={<Usage count={doc.usageCount} />}
        badges={
          <>
            <StatusBadge status={status} />
            <DocChips doc={doc} />
          </>
        }
        menu={<DocMenu doc={doc} onNewVersion={onNewVersion} />}
      />
    </div>
  );
}

function Row({ item, design, hasThumb, onNewVersion, onRename }: { item: Item; design: CvDesign | null; hasThumb: boolean; onNewVersion: (doc: DocumentListItem) => void; onRename: (cv: CvCard) => void }) {
  const t = useTranslations("documents");
  const doc = item.doc;
  const href = item.type === "cv" ? cvEditorHref(item.cv.id) : `/documents/${item.doc.id}`;
  const status = doc?.latest?.fileStatus ?? "missing";
  return (
    <li className="flex items-center gap-3 px-4 py-2.5 transition-colors duration-150 hover:bg-muted-background">
      <Link href={href} className="block h-14 w-10 shrink-0 overflow-hidden rounded-md border border-border bg-white" tabIndex={-1} aria-hidden>
        {item.type === "cv" ? design ? <FitPageThumb page={design.pages[0]} className="w-full" /> : null : <DocThumb version={item.doc.latest} hasThumb={hasThumb} compact alt="" />}
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <Link href={href} className="truncate text-sm font-medium text-foreground hover:underline">
            {item.type === "cv" ? item.cv.name : item.doc.name}
          </Link>
          {item.type === "cv" && <EditableChip />}
          {doc && <DocChips doc={doc} />}
        </div>
        <p className="truncate text-xs text-muted-foreground">{item.type === "cv" ? <CvMeta cv={item.cv} /> : <DocMeta doc={item.doc} />}</p>
      </div>
      <span className="hidden text-xs tabular-nums sm:inline">{item.type === "cv" ? <Usage count={doc?.usageCount ?? 0} exported={!!doc?.latest} /> : <Usage count={item.doc.usageCount} />}</span>
      {item.type === "doc" && <StatusBadge status={status} />}
      {item.type === "cv" ? (
        <>
          <Button size="xs" variant="outline" asChild className="hidden sm:inline-flex">
            <Link href={href}>
              <PenLine /> {t("card.edit")}
            </Link>
          </Button>
          <CvMenu item={item} onRename={() => onRename(item.cv)} />
        </>
      ) : (
        <>
          {status === "modified" && item.doc.latest && (
            <Button size="xs" variant="outline" className="hidden sm:inline-flex" onClick={() => onNewVersion(item.doc)}>
              <RefreshCw /> {t("library.newVersion")}
            </Button>
          )}
          <DocMenu doc={item.doc} onNewVersion={() => onNewVersion(item.doc)} />
        </>
      )}
    </li>
  );
}

function RenameCvDialog({ cv, onClose }: { cv: CvCard; onClose: () => void }) {
  const t = useTranslations("cv");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const [name, setName] = useState(cv.name);
  const submit = () => {
    const n = name.trim();
    if (!n || n === cv.name) return onClose();
    run(() => renameVariantAction(cv.id, n), { onSuccess: onClose });
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("list.renameTitle")}</DialogTitle>
        </DialogHeader>
        <Input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} aria-label={t("nameAria")} autoFocus />
        <p className="copy-xs text-muted-foreground">{t("list.renameHint")}</p>
        <DialogFooter>
          <Button disabled={pending || !name.trim()} onClick={submit}>
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
