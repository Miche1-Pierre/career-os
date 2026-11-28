"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Mail, Plus, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { SortableHead, useTableSort, type SortColumn } from "@/components/app/sortable-table";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { Counter } from "@/components/app/sparkle";
import { Badge } from "@/components/ui/badge";
import { MultiSelect } from "@/components/app/multi-select";
import { useAppData } from "@/components/app/app-data";
import { RELATIONSHIPS, RELATIONSHIP_LABEL } from "@/lib/constants";
import { formatISODate } from "@/lib/dates";
import { initials, normalizeText } from "@/lib/text";
import type { ContactListItem } from "@/server/services/contacts";
import { ContactDialog } from "./contact-form";

type ContactColumn = "name" | "organization" | "relationship" | "email" | "opportunities" | "lastContact";
const CONTACT_COLUMNS: Record<ContactColumn, SortColumn<ContactListItem>> = {
  name: { value: (c) => c.fullName },
  organization: { value: (c) => c.organizationName },
  relationship: { value: (c) => (c.relationship ? RELATIONSHIP_LABEL[c.relationship] : null) },
  email: { value: (c) => c.email },
  opportunities: { value: (c) => c.opportunityCount, firstDir: "desc" },
  lastContact: { value: (c) => c.lastContactAt, firstDir: "desc" },
};

export function ContactsList({ rows, openNew }: { rows: ContactListItem[]; openNew?: boolean }) {
  const router = useRouter();
  const { dateLocale } = useAppData();
  const [q, setQ] = useState("");
  const [relationships, setRelationships] = useState<string[]>([]);
  const [creating, setCreating] = useState(!!openNew);
  const filtered = useMemo(() => {
    const n = normalizeText(q);
    return rows.filter(
      (r) =>
        (!n || normalizeText(`${r.fullName} ${r.organizationName ?? ""} ${r.role ?? ""} ${r.email ?? ""} ${r.tags.join(" ")}`).includes(n)) &&
        (!relationships.length || (r.relationship && relationships.includes(r.relationship))),
    );
  }, [rows, q, relationships]);
  const { rows: sorted, sort, onSort } = useTableSort(filtered, CONTACT_COLUMNS);
  const head = { sort, onSort };
  return (
    <PageContainer>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            Contacts <Counter value={rows.length} size="sm" />
          </span>
        }
        description="Recruteurs, managers, professeurs, cooptations : votre carnet d’adresses professionnel."
        actions={
          <Button onClick={() => setCreating(true)} className="whitespace-nowrap">
            <Plus /> Nouveau contact
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom, entreprise, e-mail…" aria-label="Filtrer les contacts" className="pl-9" />
        </div>
        <MultiSelect label="Relation" value={relationships} onChange={setRelationships} options={RELATIONSHIPS.map((r) => ({ value: r, label: RELATIONSHIP_LABEL[r] }))} />
      </div>
      {filtered.length === 0 ? (
        rows.length ? (
          <EmptyState icon={Users} title="Aucun résultat" description="Aucun contact ne correspond à ta recherche.">
            <Button variant="outline" onClick={() => (setQ(""), setRelationships([]))}>
              Tout afficher
            </Button>
          </EmptyState>
        ) : (
          <EmptyState icon={Users} title="Aucun contact pour l’instant" description="Les recruteurs trouvés dans tes offres et tes e-mails arrivent ici tout seuls.">
            <Button variant="outline" onClick={() => setCreating(true)}>
              <Plus /> Nouveau contact
            </Button>
          </EmptyState>
        )
      ) : (
        <div className="@container min-w-0">
          <Table>
            <TableHeader>
              <TableRow>
                <SortableHead column="name" {...head} className="pl-3">
                  Nom
                </SortableHead>
                <SortableHead column="organization" {...head} className="hidden @xl:table-cell">
                  Organisation
                </SortableHead>
                <SortableHead column="relationship" {...head} className="hidden @3xl:table-cell">
                  Relation
                </SortableHead>
                <SortableHead column="email" {...head} className="hidden @5xl:table-cell">
                  E-mail
                </SortableHead>
                <SortableHead column="opportunities" {...head} align="right" className="text-right">
                  Candidatures
                </SortableHead>
                <SortableHead column="lastContact" {...head} className="hidden @5xl:table-cell">
                  Dernier contact
                </SortableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((c) => (
                <TableRow key={c.id} className="cursor-pointer" onClick={() => router.push(`/contacts/${c.id}`)}>
                  <TableCell className="h-16 pl-3">
                    <div className="flex min-w-0 items-center gap-3 max-w-[min(22rem,calc(100cqw-140px))] @xl:max-w-[min(22rem,calc(100cqw-320px))] @3xl:max-w-[min(22rem,calc(100cqw-480px))] @5xl:max-w-[min(22rem,calc(100cqw-880px))]">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-highlight-50 text-xs font-semibold text-highlight-700">{initials(c.fullName)}</span>
                      <div className="min-w-0">
                        <Link href={`/contacts/${c.id}`} className="block truncate text-sm font-medium text-foreground hover:underline" onClick={(e) => e.stopPropagation()}>
                          {c.fullName}
                        </Link>
                        {c.role && <span className="block truncate text-xs text-muted-foreground">{c.role}</span>}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-sm @xl:table-cell">
                    <span className="block max-w-40 truncate" title={c.organizationName ?? undefined}>
                      {c.organizationName ?? <span className="text-faint">—</span>}
                    </span>
                  </TableCell>
                  <TableCell className="hidden @3xl:table-cell">{c.relationship ? <Badge size="sm">{RELATIONSHIP_LABEL[c.relationship]}</Badge> : <span className="text-faint">—</span>}</TableCell>
                  <TableCell className="hidden @5xl:table-cell">
                    {c.email ? (
                      <a href={`mailto:${c.email}`} onClick={(e) => e.stopPropagation()} className="inline-flex max-w-56 min-w-0 items-center gap-1 text-sm text-highlight-600 hover:underline" title={c.email}>
                        <Mail className="size-3 shrink-0" /> <span className="truncate">{c.email}</span>
                      </a>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="text-right text-sm tabular-nums">{c.opportunityCount}</TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground @5xl:table-cell">{c.lastContactAt ? formatISODate(c.lastContactAt, "medium", dateLocale) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {creating && <ContactDialog open={creating} onOpenChange={setCreating} initial={{ fullName: "", tags: [] }} />}
    </PageContainer>
  );
}
