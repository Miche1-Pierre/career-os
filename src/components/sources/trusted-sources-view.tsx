"use client";

import { useMemo, useState } from "react";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, ChevronUp, ExternalLink, GripVertical, MoreHorizontal, Pencil, Plus, RotateCcw, Search, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { Counter } from "@/components/app/sparkle";
import { Flag } from "@/components/app/flag";
import { useConfirm } from "@/components/app/confirm";
import { useAction } from "@/hooks/use-action";
import { removeTrustedSourceAction, reorderTrustedSourcesAction, restoreSuggestionsAction } from "@/app/actions/trusted-sources";
import { EU_MEMBERS, EU_SCOPE, INT_SCOPE, moveInList, SOURCE_CATEGORY_LABEL, SOURCE_NATURE_SHORT, TRUSTED_SOFT_LIMIT, type SourceCategory, type SourceNature } from "@/lib/trusted-sources";
import { normalizeText } from "@/lib/text";
import { cn } from "@/lib/utils";
import type { TrustedCountryGroup, TrustedSource } from "@/server/services/trusted-sources";
import { SourceDialog, type CountryOption } from "./source-dialog";

type Editing = { mode: "new"; country: string } | { mode: "edit"; source: TrustedSource } | null;

/** Sources fiables: countries (flag, name, count) on top, the chosen country's sources below, in priority order. */
export function TrustedSourcesView({ groups, countries, initialCountry }: { groups: TrustedCountryGroup[]; countries: CountryOption[]; initialCountry: string }) {
  const [selected, setSelected] = useState(initialCountry);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Editing>(null);
  const group: TrustedCountryGroup = useMemo(
    () => groups.find((g) => g.code === selected) ?? { code: selected, label: countries.find((c) => c.code === selected)?.label ?? selected, sources: [], removedSuggestions: 0 },
    [groups, countries, selected],
  );

  const q = normalizeText(query);
  const tiles = useMemo(() => {
    const list = groups.filter((g) => g.sources.length > 0 || g.code === selected);
    if (!list.some((g) => g.code === selected)) list.push(group);
    return list.filter((g) => !q || normalizeText(g.label).includes(q) || g.code.toLowerCase() === q).sort((a, b) => a.label.localeCompare(b.label, "fr"));
  }, [groups, selected, group, q]);
  const others = q ? countries.filter((c) => !tiles.some((t) => t.code === c.code) && (normalizeText(c.label).includes(q) || c.code.toLowerCase() === q)).slice(0, 8) : [];

  return (
    <PageContainer>
      <PageHeader
        title="Sources fiables"
        description="Les sites en qui tu as confiance, pays par pays. Les recherches, les démarches et l’assistant les lisent en premier, dans ton ordre."
        actions={
          <Button variant="highlight" onClick={() => setEditing({ mode: "new", country: selected })}>
            <Plus /> Ajouter une source
          </Button>
        }
      />

      <div className="space-y-8">
        <section className="space-y-3" aria-label="Pays">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Chercher un pays" aria-label="Chercher un pays" className="pl-8" />
          </div>
          {tiles.length > 0 && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {tiles.map((g) => (
                <button
                  key={g.code}
                  type="button"
                  onClick={() => setSelected(g.code)}
                  aria-pressed={g.code === selected}
                  title={g.label}
                  className={cn(
                    "flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2.5 text-left transition-colors sm:gap-2.5 sm:px-3",
                    g.code === selected ? "border-highlight-200 bg-highlight-50 dark:border-highlight-900" : "border-separator bg-background hover:bg-hover dark:border-border",
                  )}
                >
                  <Flag code={g.code} className="h-4 sm:h-5" />
                  <span className={cn("min-w-0 flex-1 truncate label-sm", g.code === selected ? "text-highlight-700" : "text-foreground")}>{g.label}</span>
                  {g.sources.length > 0 && <Counter value={g.sources.length} variant={g.code === selected ? "highlight" : "outline"} />}
                </button>
              ))}
            </div>
          )}
          {others.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="copy-xs text-muted-foreground">Sans source pour l’instant :</span>
              {others.map((c) => (
                <Button
                  key={c.code}
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setSelected(c.code);
                    setQuery("");
                  }}
                >
                  <Flag code={c.code} className="h-3" /> {c.label}
                </Button>
              ))}
            </div>
          )}
          {q && !tiles.length && !others.length && <p className="copy-sm text-muted-foreground">Aucun pays ne correspond à ta recherche.</p>}
        </section>

        <CountryPanel key={`${group.code}:${group.sources.map((s) => s.id).join(",")}`} group={group} onAdd={() => setEditing({ mode: "new", country: group.code })} onEdit={(source) => setEditing({ mode: "edit", source })} />
      </div>

      {editing && (
        <SourceDialog
          countries={countries}
          initial={editing.mode === "edit" ? editing.source : null}
          initialCountry={editing.mode === "edit" ? editing.source.country : editing.country}
          countOf={(code) => groups.find((g) => g.code === code)?.sources.length ?? 0}
          onClose={() => setEditing(null)}
          onSaved={(country) => {
            setEditing(null);
            setSelected(country);
          }}
        />
      )}
    </PageContainer>
  );
}

function scopeHint(code: string): string | null {
  if (code === EU_SCOPE) return "Valables dans tous les pays de l’Union européenne, de l’Espace économique européen et en Suisse.";
  if (code === INT_SCOPE) return "Valables partout, lues après les sources du pays.";
  if (EU_MEMBERS.includes(code)) return "Les sources de l’Union européenne sont lues juste après celles-ci.";
  return null;
}

function CountryPanel({ group, onAdd, onEdit }: { group: TrustedCountryGroup; onAdd: () => void; onEdit: (s: TrustedSource) => void }) {
  const { run } = useAction();
  const [order, setOrder] = useState(() => group.sources.map((s) => s.id));
  const byId = new Map(group.sources.map((s) => [s.id, s]));
  const rows = order.map((id) => byId.get(id)).filter((s): s is TrustedSource => !!s);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const save = (next: string[]) => {
    const previous = order;
    setOrder(next);
    run(() => reorderTrustedSourcesAction(group.code, next), { onError: () => setOrder(previous) });
  };
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    save(moveInList(order, String(e.active.id), order.indexOf(String(e.over.id))));
  };
  const hint = scopeHint(group.code);

  return (
    <section className="space-y-3" aria-label={group.label}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="flex items-center gap-2.5 heading-lg text-foreground">
            <Flag code={group.code} className="h-6" />
            <span className="truncate">{group.label}</span>
            {rows.length > 0 && <Counter value={rows.length} />}
          </h2>
          {hint && <p className="copy-sm text-muted-foreground">{hint}</p>}
        </div>
        {rows.length > 0 && (
          <Button size="sm" variant="outline" onClick={onAdd}>
            <Plus /> Ajouter
          </Button>
        )}
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="Aucune source pour ce pays"
          description="Ajoute les sites que tu consultes vraiment : le service public de l’emploi, la plateforme de candidature aux études, le portail des visas, les aides au logement."
          className="surface"
        >
          <Button variant="outline" onClick={onAdd}>
            <Plus /> Ajouter une source
          </Button>
        </EmptyState>
      ) : (
        <>
          <p className="copy-xs text-muted-foreground">Glisse une ligne ou utilise les flèches pour changer l’ordre : la première est lue en premier.</p>
          <DndContext id={`trusted-${group.code}`} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={order} strategy={verticalListSortingStrategy}>
              <div className="surface-list">
                {rows.map((s, i) => (
                  <SourceRow key={s.id} s={s} rank={i + 1} first={i === 0} last={i === rows.length - 1} onMove={(delta) => save(moveInList(order, s.id, i + delta))} onEdit={() => onEdit(s)} />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        </>
      )}

      {rows.length >= TRUSTED_SOFT_LIMIT && (
        <p className="rounded-xl bg-info-50 px-3 py-2.5 copy-sm text-info-800">
          C’est déjà une belle liste pour ce pays. Garde surtout celles qui te servent vraiment : les premières sont lues en priorité, et l’assistant n’en ajoutera pas d’autres ici.
        </p>
      )}

      {group.removedSuggestions > 0 && (
        <Button size="sm" variant="ghost" onClick={() => run(() => restoreSuggestionsAction(group.code), { success: (d) => (d.restored > 1 ? `${d.restored} suggestions remises` : "Suggestion remise") })}>
          <RotateCcw /> {group.removedSuggestions > 1 ? `Remettre les ${group.removedSuggestions} suggestions de Career OS retirées` : "Remettre la suggestion de Career OS retirée"}
        </Button>
      )}
    </section>
  );
}

function SourceRow({ s, rank, first, last, onMove, onEdit }: { s: TrustedSource; rank: number; first: boolean; last: boolean; onMove: (delta: -1 | 1) => void; onEdit: () => void }) {
  const { run } = useAction();
  const confirm = useConfirm();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: s.id });
  const remove = async () => {
    const ok = await confirm({
      title: `Retirer ${s.name} ?`,
      description: s.origin === "SEED" ? "C’est une suggestion de Career OS : elle ne reviendra pas d’elle-même. Tu pourras la remettre depuis cette page." : "Les recherches et l’assistant ne la liront plus en premier.",
      confirmLabel: "Retirer",
      destructive: true,
    });
    if (ok) run(() => removeTrustedSourceAction(s.id), { success: "Source retirée" });
  };
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("flex items-start gap-2 bg-background px-2 py-3 sm:gap-3 sm:px-3", isDragging && "relative z-10 shadow-lg")}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        aria-label={`Déplacer ${s.name}`}
        className="mt-0.5 hidden size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-faint hover:bg-hover hover:text-muted-foreground active:cursor-grabbing sm:flex"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-4" />
      </button>
      <span className="mt-1 w-5 shrink-0 text-center label-xs text-faint tabular-nums" aria-hidden>
        {rank}
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <a href={s.url} target="_blank" rel="noopener noreferrer" className="heading-sm text-foreground underline-offset-4 hover:underline">
            {s.name}
          </a>
          <span className="min-w-0 truncate copy-xs text-faint">{s.domain}</span>
        </div>
        <div className="flex flex-wrap gap-1">
          {s.categories.map((c) => (
            <Badge key={c} size="sm" variant="default">
              {SOURCE_CATEGORY_LABEL[c as SourceCategory] ?? c}
            </Badge>
          ))}
          <Badge size="sm" variant={s.nature === "OFFICIAL" ? "success" : "outline"}>
            {s.nature === "OFFICIAL" && <ShieldCheck />}
            {SOURCE_NATURE_SHORT[s.nature as SourceNature] ?? s.nature}
          </Badge>
          {s.origin === "SEED" && (
            <Badge size="sm" variant="info">
              Suggéré par Career OS
            </Badge>
          )}
          {s.origin === "ASSISTANT" && (
            <Badge size="sm" variant="highlight">
              <Sparkles /> Ajouté par l’assistant
            </Badge>
          )}
        </div>
        {s.note && <p className="copy-sm text-muted-foreground">{s.note}</p>}
      </div>
      <div className="flex shrink-0 items-center">
        <Button size="icon-sm" variant="ghost" aria-label={`Monter ${s.name}`} disabled={first} onClick={() => onMove(-1)}>
          <ChevronUp />
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label={`Descendre ${s.name}`} disabled={last} onClick={() => onMove(1)}>
          <ChevronDown />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label={`Plus d’actions pour ${s.name}`}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onEdit}>
              <Pencil /> Modifier
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href={s.url} target="_blank" rel="noopener noreferrer">
                <ExternalLink /> Ouvrir le site
              </a>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={remove}>
              <Trash2 /> Retirer
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
