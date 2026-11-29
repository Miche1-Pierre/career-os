"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertCircle, CheckCircle2, CircleDashed, FileText, FolderUp, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DocumentKind } from "@/lib/constants";
import { extensionOf, isSupportedFile, isSystemFile, unsupportedReason } from "@/lib/document-guess";
import { cn } from "@/lib/utils";

type ItemStatus = "waiting" | "sending" | "added" | "duplicate" | "unsupported" | "failed";

interface Item {
  key: string;
  fileName: string;
  status: ItemStatus;
  /** Name given to the document (added) or of the document already there (duplicate). */
  name?: string;
  kind?: DocumentKind;
  /** Why the file was not added: a reason found here (translated), or the server's own words. */
  reason?: LocalReason | { text: string };
}

/** Reasons the drop zone finds on its own, before sending (same checks as `unsupportedReason`). */
type LocalReason = "noExtension" | "unsupportedType" | "empty" | "tooBig" | "tooLarge" | "sendFailed" | "offline";

function localReason(file: File, maxBytes: number): LocalReason | null {
  if (!unsupportedReason(file, maxBytes)) return null;
  if (!extensionOf(file.name)) return "noExtension";
  if (!isSupportedFile(file.name)) return "unsupportedType";
  if (file.size === 0) return "empty";
  return "tooBig";
}

type ImportResult =
  | { status: "added"; documentId: string; name: string; kind: DocumentKind }
  | { status: "duplicate"; documentId: string; name: string }
  | { status: "unsupported"; reason: string }
  | { status: "failed"; reason: string | LocalReason };

interface Picked {
  file: File;
  /** Path inside the dropped or chosen folder ("Diplômes/licence.pdf"): helps guessing the kind. */
  relativePath: string;
}

/** A batch is capped so a whole "Documents" folder dropped by mistake does not run for an hour. */
const MAX_FILES = 300;

/** Files of a dropped folder, read recursively (browsers only expose them through the entries API). */
async function filesFromEntry(entry: FileSystemEntry, out: Picked[]): Promise<void> {
  if (out.length >= MAX_FILES) return;
  if (entry.isFile) {
    const file = await new Promise<File | null>((resolve) => (entry as FileSystemFileEntry).file(resolve, () => resolve(null)));
    if (file) out.push({ file, relativePath: entry.fullPath.replace(/^\//, "") });
    return;
  }
  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve) => reader.readEntries(resolve, () => resolve([])));
      if (!batch.length) break;
      for (const child of batch) await filesFromEntry(child, out);
    }
  }
}

async function filesFromDrop(data: DataTransfer): Promise<Picked[]> {
  const entries = [...data.items].map((item) => (item.kind === "file" ? item.webkitGetAsEntry?.() : null)).filter((e): e is FileSystemEntry => !!e);
  if (!entries.length) return [...data.files].map((file) => ({ file, relativePath: file.name }));
  const out: Picked[] = [];
  for (const entry of entries) await filesFromEntry(entry, out);
  return out;
}

async function send(picked: Picked): Promise<ImportResult> {
  const form = new FormData();
  form.set("file", picked.file);
  form.set("relativePath", picked.relativePath);
  try {
    const res = await fetch("/api/v1/documents/import", { method: "POST", body: form });
    const body = (await res.json().catch(() => null)) as { data?: ImportResult } | null;
    if (res.ok && body?.data) return body.data;
    return { status: "failed", reason: res.status === 413 ? "tooLarge" : "sendFailed" };
  } catch {
    return { status: "failed", reason: "offline" };
  }
}

/**
 * Big drop zone + « Choisir des fichiers » / « Choisir un dossier ». Each file is sent on its own, saved in the right
 * place of the library, and gets a clear result: ajouté, déjà présent, non pris en charge (with the reason).
 */
const LOCAL_REASONS = new Set<string>(["noExtension", "unsupportedType", "empty", "tooBig", "tooLarge", "sendFailed", "offline"]);

export function DocumentDropImport({ maxUploadMb, onAdded, className }: { maxUploadMb: number; onAdded?: (count: number) => void; className?: string }) {
  const t = useTranslations("documents");
  const tl = useTranslations("labels");
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [capped, setCapped] = useState(false);
  const filesRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const counter = useRef(0);
  const maxBytes = maxUploadMb * 1048576;

  // Folder picker: a non-standard attribute React does not know.
  useEffect(() => {
    folderRef.current?.setAttribute("webkitdirectory", "");
    folderRef.current?.setAttribute("directory", "");
  }, []);

  const update = (key: string, patch: Partial<Item>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  const add = (picked: Picked[]) => {
    const kept = picked.filter((p) => !isSystemFile(p.file.name));
    setCapped(kept.length > MAX_FILES);
    const batch = kept.slice(0, MAX_FILES).map((p) => {
      const reason = localReason(p.file, maxBytes);
      const item: Item = { key: `f${counter.current++}`, fileName: p.file.name, status: reason ? "unsupported" : "waiting", reason: reason ?? undefined };
      return { item, picked: p };
    });
    if (!batch.length) return;
    setItems((list) => [...batch.map((b) => b.item), ...list]);
    const toSend = batch.filter((b) => b.item.status === "waiting");
    if (!toSend.length) return;
    // One file after another: the server checks each one against what is already there.
    queue.current = queue.current.then(async () => {
      setBusy(true);
      let added = 0;
      for (const { item, picked: p } of toSend) {
        update(item.key, { status: "sending" });
        const r = await send(p);
        if (r.status === "added") {
          added++;
          update(item.key, { status: "added", name: r.name, kind: r.kind });
        } else if (r.status === "duplicate") update(item.key, { status: "duplicate", name: r.name });
        else update(item.key, { status: r.status, reason: LOCAL_REASONS.has(r.reason) ? (r.reason as LocalReason) : { text: r.reason } });
      }
      setBusy(false);
      if (added) onAdded?.(added);
    });
  };

  const counts = {
    added: items.filter((i) => i.status === "added").length,
    duplicate: items.filter((i) => i.status === "duplicate").length,
    other: items.filter((i) => i.status === "unsupported" || i.status === "failed").length,
  };

  return (
    <div className={cn("space-y-3", className)}>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={async (e) => {
          e.preventDefault();
          setDragging(false);
          add(await filesFromDrop(e.dataTransfer));
        }}
        className={cn(
          "flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-5 py-7 text-center transition-colors",
          dragging ? "border-highlight-500 bg-highlight-50/60 dark:bg-highlight-950/30" : "border-border bg-muted-background/60",
        )}
      >
        <span className="flex size-11 items-center justify-center rounded-full bg-background text-highlight-500 shadow-xs">
          <Upload className="size-5" aria-hidden />
        </span>
        <p className="max-w-md copy-sm text-foreground">{t("drop.prompt")}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => filesRef.current?.click()}>
            <FileText /> {t("drop.chooseFiles")}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => folderRef.current?.click()}>
            <FolderUp /> {t("drop.chooseFolder")}
          </Button>
        </div>
        <p className="copy-xs text-muted-foreground">{t("drop.hint")}</p>
        <input
          ref={filesRef}
          type="file"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            add([...(e.target.files ?? [])].map((file) => ({ file, relativePath: file.name })));
            e.target.value = "";
          }}
        />
        <input
          ref={folderRef}
          type="file"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            add([...(e.target.files ?? [])].map((file) => ({ file, relativePath: file.webkitRelativePath || file.name })));
            e.target.value = "";
          }}
        />
      </div>

      {items.length > 0 && (
        <div className="space-y-2">
          <p className="flex items-center gap-2 copy-xs text-muted-foreground" aria-live="polite">
            {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
            {busy ? t("drop.adding") : counts.added === 0 ? t("drop.noneAdded") : t("drop.added", { count: counts.added })}
          </p>
          {capped && <p className="copy-xs text-warning-700">{t("drop.capped", { max: MAX_FILES })}</p>}
          <ul className="max-h-64 overflow-y-auto rounded-xl surface-list">
            {items.map((i) => (
              <li key={i.key} className="flex items-start gap-2.5 border-b border-separator px-3 py-2 last:border-b-0">
                <StatusIcon status={i.status} />
                <div className="min-w-0 flex-1">
                  <p className="truncate copy-sm text-foreground" title={i.fileName}>
                    {i.fileName}
                  </p>
                  {i.status === "added" && i.kind && <p className="truncate copy-xs text-muted-foreground">{t("drop.filedIn", { kind: tl(`documentKindPlural.${i.kind}`) })}</p>}
                  {i.status === "duplicate" && i.name && <p className="truncate copy-xs text-muted-foreground">{t("drop.duplicateOf", { name: i.name })}</p>}
                  {(i.status === "unsupported" || i.status === "failed") && i.reason && <p className="copy-xs text-muted-foreground">{typeof i.reason === "string" ? t(`drop.reasons.${i.reason}`, { max: maxUploadMb }) : i.reason.text}</p>}
                </div>
                <StatusLabel status={i.status} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function StatusIcon({ status }: { status: ItemStatus }) {
  const cls = "mt-0.5 size-4 shrink-0";
  if (status === "sending") return <Loader2 className={cn(cls, "animate-spin text-highlight-500")} aria-hidden />;
  if (status === "added") return <CheckCircle2 className={cn(cls, "text-success-700")} aria-hidden />;
  if (status === "duplicate") return <CheckCircle2 className={cn(cls, "text-faint")} aria-hidden />;
  if (status === "unsupported" || status === "failed") return <AlertCircle className={cn(cls, "text-warning-700")} aria-hidden />;
  return <CircleDashed className={cn(cls, "text-faint")} aria-hidden />;
}

function StatusLabel({ status }: { status: ItemStatus }) {
  const t = useTranslations("documents");
  const tone: Record<ItemStatus, string> = {
    waiting: "bg-muted-background text-muted-foreground",
    sending: "bg-highlight-50 text-highlight-700",
    added: "bg-success-50 text-success-700",
    duplicate: "bg-muted-background text-muted-foreground",
    unsupported: "bg-warning-50 text-warning-700",
    failed: "bg-warning-50 text-warning-700",
  };
  return <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs whitespace-nowrap", tone[status])}>{t(`drop.status.${status}`)}</span>;
}
