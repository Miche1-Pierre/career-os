"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { Download, Eye, FileText, Paperclip, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormField } from "@/components/app/fields";
import { EmptyState } from "@/components/app/empty-state";
import { useAppData } from "@/components/app/app-data";
import { useConfirm } from "@/components/app/confirm";
import { useAction } from "@/hooks/use-action";
import { attachDocumentAction, detachDocumentAction } from "@/app/actions/opportunities";
import { DOCUMENT_KINDS, type DocumentKind } from "@/lib/constants";
import { formatISODate } from "@/lib/dates";
import type { OpportunityDetail } from "@/server/services/opportunities";

export interface VersionOption {
  versionId: string;
  documentId: string;
  documentName: string;
  kind: DocumentKind;
  version: number;
  label: string | null;
  fileName: string | null;
  createdAt: string;
}

export function DetailDocuments({ opp, versions }: { opp: OpportunityDetail; versions: VersionOption[] }) {
  const t = useTranslations();
  const { dateLocale } = useAppData();
  const { run } = useAction();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const required = opp.tasks.filter((task) => task.kind === "DOCUMENT" && !task.done);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{t("applications.documents.intro")}</p>
        <Button size="sm" onClick={() => setOpen(true)}>
          <Paperclip /> {t("applications.documents.attach")}
        </Button>
      </div>
      {opp.documents.length === 0 ? (
        <EmptyState icon={FileText} title={t("applications.documents.emptyTitle")} description={t("applications.documents.emptyDescription")}>
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
            <Plus /> {t("applications.documents.attachOne")}
          </Button>
        </EmptyState>
      ) : (
        <ul className="surface-list">
          {opp.documents.map((link) => (
            <li key={link.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
              <FileText className="size-4 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <div className="text-sm">
                  <span className="text-muted-foreground">{t(`labels.documentKind.${link.role}`)} → </span>
                  <Link href={`/documents/${link.document.id}`} className="font-medium hover:underline">
                    {link.document.name}
                  </Link>{" "}
                  <span className="rounded bg-muted px-1 text-xs tabular-nums">v{link.version.version}</span>
                  {link.version.label && <span className="ml-1 text-xs text-muted-foreground">— {link.version.label}</span>}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {t("applications.documents.attachedOn", { file: link.version.displayPath ?? link.version.fileName ?? "", date: formatISODate(String(link.attachedAt).slice(0, 10), "medium", dateLocale) })}
                </div>
              </div>
              {link.version.storage !== "EXTERNAL" && (
                <>
                  <Button size="xs" variant="outline" asChild>
                    <a href={`/api/files/versions/${link.version.id}`} target="_blank" rel="noopener noreferrer">
                      <Eye /> {t("common.open")}
                    </a>
                  </Button>
                  <Button size="icon-xs" variant="ghost" asChild>
                    <a href={`/api/files/versions/${link.version.id}?download=1`} aria-label={t("applications.documents.download")}>
                      <Download />
                    </a>
                  </Button>
                </>
              )}
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={t("common.remove")}
                onClick={async () => {
                  if (await confirm({ title: t("applications.documents.removeTitle"), description: t("applications.documents.removeDescription") })) run(() => detachDocumentAction(link.id), { success: t("applications.documents.removed") });
                }}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {required.length > 0 && (
        <div className="rounded-2xl border border-separator bg-muted-background p-3">
          <p className="mb-1 text-xs font-medium text-muted-foreground">{t("applications.documents.stillMissing")}</p>
          <ul className="list-disc pl-5 text-sm">
            {required.map((task) => (
              <li key={task.id}>{task.title}</li>
            ))}
          </ul>
        </div>
      )}
      {open && <AttachDialog opp={opp} versions={versions} onClose={() => setOpen(false)} />}
    </div>
  );
}

function AttachDialog({ opp, versions, onClose }: { opp: OpportunityDetail; versions: VersionOption[]; onClose: () => void }) {
  const t = useTranslations();
  const { run, pending } = useAction();
  const { dateLocale } = useAppData();
  const byDoc = useMemo(() => {
    const map = new Map<string, VersionOption[]>();
    for (const v of versions) map.set(v.documentId, [...(map.get(v.documentId) ?? []), v]);
    return map;
  }, [versions]);
  const missingRoles = opp.tasks.filter((task) => task.autoRule?.startsWith("doc:") && !task.done).map((task) => task.autoRule!.slice(4) as DocumentKind);
  const [role, setRole] = useState<DocumentKind>(missingRoles[0] ?? "CV");
  const candidates = versions.filter((v) => v.kind === role || role === "OTHER");
  const [versionId, setVersionId] = useState<string | null>(candidates[0]?.versionId ?? null);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("applications.documents.attachOne")}</DialogTitle>
          <DialogDescription>{t("applications.documents.dialogDescription")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <FormField label={t("applications.documents.usedAs")}>
            <Select
              value={role}
              onValueChange={(v) => {
                setRole(v as DocumentKind);
                const first = versions.find((x) => x.kind === v);
                setVersionId(first?.versionId ?? null);
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DOCUMENT_KINDS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {t(`labels.documentKind.${k}`)}
                    {missingRoles.includes(k) && <span className="text-xs text-info-800"> · {t("applications.documents.missingTag")}</span>}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label={t("applications.documents.version")}>
            <Select value={versionId ?? undefined} onValueChange={setVersionId}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder={versions.length ? t("applications.documents.chooseVersion") : t("applications.documents.libraryEmpty")} />
              </SelectTrigger>
              <SelectContent>
                {[...byDoc.entries()]
                  .filter(([, vs]) => role === "OTHER" || vs[0].kind === role || true)
                  .sort(([, a], [, b]) => Number(b[0].kind === role) - Number(a[0].kind === role))
                  .map(([docId, vs]) => (
                    <SelectGroup key={docId}>
                      <SelectLabel>
                        {vs[0].documentName} <span className="font-normal">· {t(`labels.documentKind.${vs[0].kind}`)}</span>
                      </SelectLabel>
                      {vs.map((v) => (
                        <SelectItem key={v.versionId} value={v.versionId}>
                          v{v.version} {v.label ? `— ${v.label}` : ""} <span className="text-xs text-muted-foreground">({formatISODate(String(v.createdAt).slice(0, 10), "dayMonth", dateLocale)})</span>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
              </SelectContent>
            </Select>
          </FormField>
          {candidates.length === 0 && (
            <p className="text-xs text-muted-foreground">
              {t.rich("applications.documents.noneOfKind", {
                kind: t(`labels.documentKind.${role}`),
                link: (chunks) => (
                  <Link href="/documents?new=1" className="text-primary underline underline-offset-2">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button disabled={!versionId || pending} onClick={() => versionId && run(() => attachDocumentAction({ opportunityId: opp.id, documentVersionId: versionId, role }), { success: t("applications.documents.attached"), onSuccess: onClose })}>
            {t("applications.documents.attach")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
