"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { FileUp, FolderOpen, Link2, Loader2, ScanSearch } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormField, TagInput } from "@/components/app/fields";
import { useAction } from "@/hooks/use-action";
import { addVersionAction, createDocumentAction, registerLibraryFilesAction, scanLibraryAction } from "@/app/actions/documents";
import { DOCUMENT_KINDS, type DocumentKind } from "@/lib/constants";

type Scan = Awaited<ReturnType<typeof scanLibraryAction>> extends { ok: true; data: infer D } | { ok: false } ? D : never;

function KindSelect({ value, onChange }: { value: DocumentKind; onChange: (v: DocumentKind) => void }) {
  const tl = useTranslations("labels");
  return (
    <Select value={value} onValueChange={(v) => onChange(v as DocumentKind)}>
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
  );
}

function FilePicker({ file, onChange }: { file: File | null; onChange: (f: File | null) => void }) {
  const t = useTranslations("documents");
  return (
    <label className="flex h-28 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed text-sm text-muted-foreground hover:bg-muted-background">
      <FileUp className="size-5" />
      {file ? (
        <span className="text-foreground">
          {file.name} <span className="text-muted-foreground">({t("size.kb", { value: Math.round(file.size / 1024) })})</span>
        </span>
      ) : (
        <span>{t("filePicker.choose")}</span>
      )}
      <input type="file" className="sr-only" onChange={(e) => onChange(e.target.files?.[0] ?? null)} />
    </label>
  );
}

/** New document: upload, pick from the library folder, or reference a path. */
export function NewDocumentDialog({ open, onOpenChange, libraryHostRoot }: { open: boolean; onOpenChange: (o: boolean) => void; libraryHostRoot: string }) {
  const router = useRouter();
  const t = useTranslations("documents");
  const tc = useTranslations("common");
  const [tab, setTab] = useState<"upload" | "library" | "path">("upload");
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<DocumentKind>("CV");
  const [tags, setTags] = useState<string[]>([]);
  const [label, setLabel] = useState("");
  const [path, setPath] = useState("");
  const [libraryFiles, setLibraryFiles] = useState<Scan["newFiles"] | null>(null);
  // A folder that cannot be read is said in the tab itself (no error popping up as soon as the tab opens).
  const [scanFailed, setScanFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (tab !== "library" || libraryFiles || scanFailed) return;
    let alive = true;
    scanLibraryAction()
      .then((r) => {
        if (!alive) return;
        if (r.ok) setLibraryFiles(r.data.newFiles);
        else setScanFailed(true);
      })
      .catch(() => alive && setScanFailed(true));
    return () => {
      alive = false;
    };
  }, [tab, libraryFiles, scanFailed]);

  async function save() {
    setSaving(true);
    const form = new FormData();
    form.set("name", name.trim() || file?.name.replace(/\.[^.]+$/, "") || path.split(/[\\/]/).pop() || t("newDocument.defaultName"));
    form.set("kind", kind);
    form.set("tags", tags.join(","));
    if (label) form.set("label", label);
    if (tab === "upload" && file) form.set("file", file);
    if (tab !== "upload" && path) form.set("path", path);
    const r = await createDocumentAction(form);
    setSaving(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(t("newDocument.added"));
    onOpenChange(false);
    router.push(`/documents/${r.data.id}`);
  }

  const canSave = (tab === "upload" && !!file) || (tab !== "upload" && !!path.trim());
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("newDocument.title")}</DialogTitle>
          <DialogDescription>{t("newDocument.description")}</DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <TabsList>
            <TabsTrigger value="upload">
              <FileUp /> {t("newDocument.tabs.upload")}
            </TabsTrigger>
            <TabsTrigger value="library">
              <FolderOpen /> {t("newDocument.tabs.library")}
            </TabsTrigger>
            <TabsTrigger value="path">
              <Link2 /> {t("newDocument.tabs.path")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="upload" className="pt-2">
            <FilePicker
              file={file}
              onChange={(f) => {
                setFile(f);
                if (f && !name) setName(f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
              }}
            />
            <p className="mt-1 text-xs text-muted-foreground">{t("newDocument.uploadHint", { folder: libraryHostRoot })}</p>
          </TabsContent>
          <TabsContent value="library" className="pt-2">
            {scanFailed ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-warning-50 px-3 py-2 text-sm text-warning-700">
                <span className="min-w-0 flex-1">{t("newDocument.scanFailed")}</span>
                <Button size="xs" variant="outline" onClick={() => setScanFailed(false)}>
                  {tc("retry")}
                </Button>
              </div>
            ) : !libraryFiles ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> {t("newDocument.scanningFolder", { folder: libraryHostRoot })}
              </p>
            ) : libraryFiles.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("newDocument.noNewFiles", { folder: libraryHostRoot })}</p>
            ) : (
              <Select
                value={path || undefined}
                onValueChange={(v) => {
                  setPath(v);
                  const f = libraryFiles.find((x) => x.relativePath === v);
                  if (f) {
                    if (!name) setName(f.suggestedName);
                    setKind(f.suggestedKind);
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t("newDocument.pickFile")} />
                </SelectTrigger>
                <SelectContent>
                  {libraryFiles.map((f) => (
                    <SelectItem key={f.relativePath} value={f.relativePath}>
                      {f.relativePath}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </TabsContent>
          <TabsContent value="path" className="space-y-1 pt-2">
            <Input value={path} onChange={(e) => setPath(e.target.value)} placeholder={`${libraryHostRoot}\\CV\\CV-HealthTech.pdf`} />
            <p className="text-xs text-muted-foreground">{t("newDocument.pathHint")}</p>
          </TabsContent>
        </Tabs>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={t("newDocument.name")}>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("newDocument.namePlaceholder")} />
          </FormField>
          <FormField label={t("newDocument.type")}>
            <KindSelect value={kind} onChange={setKind} />
          </FormField>
          <FormField label={t("newDocument.versionLabel")}>
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t("newDocument.versionLabelPlaceholder")} />
          </FormField>
          <FormField label={t("newDocument.tags")}>
            <TagInput value={tags} onChange={setTags} />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {tc("cancel")}
          </Button>
          <Button onClick={save} disabled={!canSave || saving}>
            {saving && <Loader2 className="animate-spin" />} {t("newDocument.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** New version of an existing document (upload or library path). */
export function NewVersionDialog({ documentId, defaultPath, open, onOpenChange }: { documentId: string; defaultPath?: string | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const t = useTranslations("documents");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const [tab, setTab] = useState<"upload" | "path">(defaultPath ? "path" : "upload");
  const [file, setFile] = useState<File | null>(null);
  const [path, setPath] = useState(defaultPath ?? "");
  const [label, setLabel] = useState("");
  const [notes, setNotes] = useState("");
  const save = () => {
    const form = new FormData();
    if (tab === "upload" && file) form.set("file", file);
    if (tab === "path") form.set("path", path);
    if (label) form.set("label", label);
    if (notes) form.set("notes", notes);
    run(() => addVersionAction(documentId, form), { success: t("newVersion.saved"), onSuccess: () => onOpenChange(false) });
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("newVersion.title")}</DialogTitle>
          <DialogDescription>{t("newVersion.description")}</DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <TabsList>
            <TabsTrigger value="upload">{t("newVersion.tabs.upload")}</TabsTrigger>
            <TabsTrigger value="path">{t("newVersion.tabs.path")}</TabsTrigger>
          </TabsList>
          <TabsContent value="upload" className="pt-2">
            <FilePicker file={file} onChange={setFile} />
          </TabsContent>
          <TabsContent value="path" className="pt-2">
            {/* i18n-ignore: sample file path */}
            <Input value={path} onChange={(e) => setPath(e.target.value)} placeholder="CV/CV-HealthTech.pdf" />
            <p className="mt-1 text-xs text-muted-foreground">{t("newVersion.pathHint")}</p>
          </TabsContent>
        </Tabs>
        <FormField label={t("newVersion.change")}>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t("newVersion.changePlaceholder")} />
        </FormField>
        <FormField label={t("newVersion.notes")}>
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </FormField>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {tc("cancel")}
          </Button>
          <Button onClick={save} disabled={pending || (tab === "upload" ? !file : !path.trim())}>
            {t("newVersion.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Scan the documents folder: register new files, spot modified ones. */
export function ScanLibraryDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const t = useTranslations("documents");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const [scan, setScan] = useState<Scan | null>(null);
  const [selected, setSelected] = useState<Record<string, { enabled: boolean; name: string; kind: DocumentKind }>>({});
  // Said in the dialog (no error popping up as soon as it opens); « Réessayer » scans again.
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    scanLibraryAction().then((r) => {
      if (cancelled) return;
      if (!r.ok) return void setFailed(true);
      setScan(r.data);
      setSelected(Object.fromEntries(r.data.newFiles.map((f) => [f.relativePath, { enabled: true, name: f.suggestedName, kind: f.suggestedKind }])));
    });
    return () => {
      cancelled = true;
      setScan(null); // next opening starts with a fresh scan
    };
  }, [open, attempt]);
  const register = () =>
    run(
      () =>
        registerLibraryFilesAction(
          Object.entries(selected)
            .filter(([, v]) => v.enabled)
            .map(([relativePath, v]) => ({ relativePath, name: v.name, kind: v.kind })),
        ),
      { success: (d) => t("scan.registered", { count: d.length }), onSuccess: () => onOpenChange(false) },
    );
  const versionUp = (documentId: string, relativePath: string) => {
    const form = new FormData();
    form.set("path", relativePath);
    form.set("label", t("scan.updatedLabel"));
    run(() => addVersionAction(documentId, form), { success: t("scan.versionCreated"), onSuccess: () => setScan((s) => (s ? { ...s, modified: s.modified.filter((m) => m.documentId !== documentId) } : s)) });
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScanSearch className="size-5" /> {t("scan.title")}
          </DialogTitle>
        </DialogHeader>
        {failed ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-warning-50 px-3 py-2 text-sm text-warning-700">
            <span className="min-w-0 flex-1">{t("scan.failed")}</span>
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                setFailed(false);
                setAttempt((a) => a + 1);
              }}
            >
              {tc("retry")}
            </Button>
          </div>
        ) : !scan ? (
          <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> {t("scan.scanning")}
          </p>
        ) : (
          <div className="space-y-5">
            <p className="text-sm text-muted-foreground">{t("scan.found", { count: scan.totalFiles })}</p>
            {scan.modified.length > 0 && (
              <section className="space-y-2">
                <h3 className="heading-sm text-foreground">{t("scan.modifiedTitle")}</h3>
                {scan.modified.map((m) => (
                  <div key={m.documentId} className="flex items-center justify-between gap-2 rounded-lg border p-2 text-sm">
                    <span className="min-w-0 truncate">
                      {m.documentName} <span className="text-muted-foreground">(v{m.version}) — {m.relativePath}</span>
                    </span>
                    <Button size="xs" onClick={() => versionUp(m.documentId, m.relativePath)} disabled={pending}>
                      {t("scan.createVersion", { version: m.version + 1 })}
                    </Button>
                  </div>
                ))}
              </section>
            )}
            <section className="space-y-2">
              <h3 className="heading-sm text-foreground">{t("scan.newFiles", { count: scan.newFiles.length })}</h3>
              {scan.newFiles.length === 0 && <p className="text-sm text-muted-foreground">{t("scan.allRegistered")}</p>}
              {scan.newFiles.map((f) => {
                const s = selected[f.relativePath];
                return (
                  <div key={f.relativePath} className="grid items-center gap-2 rounded-lg border p-2 sm:grid-cols-[auto_1fr_1fr_180px]">
                    <Checkbox checked={s?.enabled} onCheckedChange={(v) => setSelected((x) => ({ ...x, [f.relativePath]: { ...x[f.relativePath], enabled: !!v } }))} />
                    <span className="truncate text-xs text-muted-foreground" title={f.displayPath}>
                      {f.relativePath}
                    </span>
                    <Input value={s?.name ?? ""} onChange={(e) => setSelected((x) => ({ ...x, [f.relativePath]: { ...x[f.relativePath], name: e.target.value } }))} className="h-7" />
                    <KindSelect value={s?.kind ?? "OTHER"} onChange={(k) => setSelected((x) => ({ ...x, [f.relativePath]: { ...x[f.relativePath], kind: k } }))} />
                  </div>
                );
              })}
            </section>
            {scan.missing.length > 0 && (
              <section className="space-y-1">
                <h3 className="heading-sm text-foreground">{t("scan.missingTitle")}</h3>
                {scan.missing.map((m) => (
                  <p key={m.relativePath} className="text-xs text-muted-foreground">
                    {m.documentName} v{m.version} — {m.relativePath} {m.hasSnapshot ? t("scan.snapshotKept") : t("scan.noSnapshot")}
                  </p>
                ))}
              </section>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {tc("close")}
          </Button>
          <Button onClick={register} disabled={pending || !scan || !Object.values(selected).some((v) => v.enabled)}>
            {t("scan.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
