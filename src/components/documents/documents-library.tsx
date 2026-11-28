"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
import { DOCUMENT_KINDS, DOCUMENT_KIND_META, type DocumentKind } from "@/lib/constants";
import { formatISODate } from "@/lib/dates";
import { normalizeText } from "@/lib/text";
import type { DocumentListItem, FileStatus } from "@/server/services/documents";
import { NewDocumentDialog, NewVersionDialog, ScanLibraryDialog } from "./document-dialogs";
import { cn } from "@/lib/utils";

export const FILE_STATUS: Record<FileStatus, { label: string; className: string; hint: string }> = {
  ok: { label: "Fichier OK", className: "text-emerald-700 dark:text-emerald-300", hint: "Le fichier correspond à la version enregistrée." },
  modified: { label: "Modifié", className: "text-info-800", hint: "Le fichier a changé depuis l’enregistrement de cette version — créez une nouvelle version pour garder les deux." },
  missing: { label: "Manquant", className: "text-warning-600", hint: "Le fichier n’est plus dans le dossier et aucune copie n’existe." },
  external: { label: "Référence seule", className: "text-muted-foreground", hint: "Hors du dossier de documents : Career OS ne conserve que le chemin." },
  snapshot_only: { label: "Copie seule", className: "text-sky-600 dark:text-sky-400", hint: "Le fichier d’origine a été déplacé ou supprimé — la copie figée reste disponible." },
};

const GROUPS: { title: string; kinds: DocumentKind[] }[] = [
  { title: "CV", kinds: ["CV"] },
  { title: "Lettres de motivation", kinds: ["COVER_LETTER"] },
  { title: "Parcours académique", kinds: ["TRANSCRIPT", "DIPLOMA", "RECOMMENDATION"] },
  { title: "Certificats", kinds: ["CERTIFICATE", "LANGUAGE_CERT"] },
  { title: "Portfolio et présentations", kinds: ["PORTFOLIO", "PRESENTATION"] },
  { title: "Autres", kinds: ["ID_DOCUMENT", "OTHER"] },
];

export function DocumentsLibrary({ docs, library, openNew, showArchived }: { docs: DocumentListItem[]; library: { root: string; hostRoot: string; exists: boolean; writable: boolean }; openNew?: boolean; showArchived: boolean }) {
  const router = useRouter();
  const { dateLocale } = useAppData();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(!!openNew);
  const [scanning, setScanning] = useState(false);
  const [versionFor, setVersionFor] = useState<{ id: string; path: string | null } | null>(null);
  const filtered = useMemo(() => {
    const n = normalizeText(q);
    return n ? docs.filter((d) => normalizeText(`${d.name} ${d.tags.join(" ")} ${DOCUMENT_KIND_META[d.kind].label} ${d.latest?.fileName ?? ""}`).includes(n)) : docs;
  }, [docs, q]);
  void DOCUMENT_KINDS;

  return (
    <PageContainer>
      <PageHeader
        title="Documents"
        description="Vos CV, lettres et certificats — versionnés, avec la version exacte utilisée pour chaque candidature."
        actions={
          <>
            <Button variant="outline" onClick={() => setScanning(true)} disabled={!library.exists}>
              <ScanSearch /> Analyser le dossier
            </Button>
            <Button onClick={() => setAdding(true)}>
              <Plus /> Ajouter un document
            </Button>
          </>
        }
      />
      {/* Where files live is Career OS's business: only say something when the folder can't be used. */}
      {(!library.exists || !library.writable) && (
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-warning-50 px-3 py-2 text-sm text-warning-700">
          <AlertTriangle className="size-4 shrink-0" />
          {library.exists ? "Career OS peut lire tes documents mais pas en ajouter : vérifie que le dossier Documents n'est pas en lecture seule." : "Career OS ne trouve pas ton dossier de documents. Relance l'application."}
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrer les documents…" className="h-8 pl-8" />
        </div>
        <div className="flex items-center gap-2">
          <Switch id="arch" size="sm" checked={showArchived} onCheckedChange={(v) => router.push(v ? "/documents?archived=1" : "/documents")} />
          <Label htmlFor="arch" className="text-xs text-muted-foreground">
            Afficher les archivés
          </Label>
        </div>
      </div>
      {docs.length === 0 ? (
        <EmptyState icon={FileText} title={showArchived ? "Aucun document archivé" : "Aucun document pour l’instant"} description={showArchived ? "Les documents que tu archives apparaissent ici." : "Ajoute tes CV, lettres et diplômes pour les joindre à tes candidatures."}>
          {showArchived ? (
            <Button variant="outline" onClick={() => router.push("/documents")}>
              Voir mes documents
            </Button>
          ) : (
            <Button variant="outline" onClick={() => setAdding(true)}>
              <Plus /> Ajouter un document
            </Button>
          )}
        </EmptyState>
      ) : filtered.length === 0 ? (
        <EmptyState icon={FileText} title="Aucun résultat" description="Aucun document ne correspond à ta recherche.">
          <Button variant="outline" onClick={() => setQ("")}>
            Tout afficher
          </Button>
        </EmptyState>
      ) : (
        <div className="space-y-6">
          {GROUPS.map((group) => {
            const items = filtered.filter((d) => group.kinds.includes(d.kind));
            if (!items.length) return null;
            return (
              <section key={group.title} className="space-y-3">
                <SectionHeader title={group.title} count={items.length} />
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
                            {d.archivedAt && <span className="text-[10px] text-muted-foreground">archivé</span>}
                            {d.isDemo && <span className="rounded-md bg-info-50 px-1 text-[10px] font-medium text-info-800">démo</span>}
                            <TagList tags={d.tags} max={3} />
                          </div>
                          <p className="truncate text-xs text-muted-foreground">
                            {d.latest ? `${d.latest.fileName ?? ""} · ${formatISODate(String(d.latest.createdAt).slice(0, 10), "medium", dateLocale)}${d.latest.label ? ` · ${d.latest.label}` : ""}` : "Aucune version"}
                          </p>
                        </div>
                        <span className="text-sm text-muted-foreground tabular-nums">{d.usageCount ? `Utilisé par ${d.usageCount} candidature${d.usageCount > 1 ? "s" : ""}` : "Inutilisé"}</span>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className={cn("text-xs font-medium", FILE_STATUS[status].className)}>{FILE_STATUS[status].label}</span>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-64">{FILE_STATUS[status].hint}</TooltipContent>
                        </Tooltip>
                        {status === "modified" && d.latest && (
                          <Button size="xs" variant="outline" onClick={() => setVersionFor({ id: d.id, path: d.latest!.relativePath })}>
                            <RefreshCw /> Nouvelle version
                          </Button>
                        )}
                        {d.latest && d.latest.storage !== "EXTERNAL" && (
                          <Button size="icon-xs" variant="ghost-secondary" asChild>
                            <a href={`/api/files/versions/${d.latest.id}?source=current`} target="_blank" rel="noopener noreferrer" aria-label="Ouvrir">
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
