"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { DndContext, KeyboardSensor, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, Bookmark, Eye, EyeOff, Flag, GripVertical, MoreHorizontal, MoveRight, Plus, Tags, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { tagColorClass } from "@/components/app/badges";
import { EmptyState } from "@/components/app/empty-state";
import { useConfirm } from "@/components/app/confirm";
import { useAction } from "@/hooks/use-action";
import {
  createStageAction,
  deleteStageAction,
  deleteTagAction,
  deleteViewAction,
  renameTagAction,
  reorderStagesAction,
  setTagColorAction,
  updateStageAction,
  updateViewAction,
} from "@/app/actions/settings";
import { STAGE_CATEGORIES, STAGE_CATEGORY_META, type PipelineKey, type StageCategory } from "@/lib/constants";
import { STAGE_COLORS, isStageColor, stageKeyFromLabel, stageTone } from "@/lib/stage-colors";
import { describeViewFilters } from "@/lib/view-filters";
import type { ListFilters } from "@/lib/filters";
import type { PipelineStage, SavedView } from "@/server/db/schema";
import type { TagWithUsage } from "@/server/services/tags";
import { useAppData } from "@/components/app/app-data";
import { SettingsCard } from "./settings-shell";
import { ChoiceGroup, useSyncedState } from "./setting-row";
import { ColorPicker } from "./color-picker";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Statuts
// ---------------------------------------------------------------------------

/** The moments of an application, in words. A status always belongs to one of them. */
const MOMENTS: Record<StageCategory, { title: string; hint: string; educationTitle?: string }> = {
  BACKLOG: { title: "Repérée", hint: "Tu l’as trouvée, rien n’est lancé." },
  TO_APPLY: { title: "À postuler", hint: "Tu as décidé d’y aller." },
  PREPARING: { title: "En préparation", hint: "Tu prépares ton dossier." },
  APPLIED: { title: "Envoyée", hint: "C’est parti : les relances se programment toutes seules." },
  INTERVIEW: { title: "Entretiens", hint: "Un échange est prévu ou a eu lieu." },
  OFFER: { title: "Offre", educationTitle: "Admission", hint: "Une réponse positive à étudier." },
  WON: { title: "Acceptée", hint: "Tu as dit oui." },
  LOST: { title: "Terminée", hint: "Refus, abandon ou sans réponse : elle sort des listes en cours." },
};

const momentTitle = (category: StageCategory, pipeline: PipelineKey) => (pipeline === "EDUCATION" && MOMENTS[category].educationTitle) || MOMENTS[category].title;

/** Stages of one pipeline in display order: moment first, then position. */
function orderStages(list: PipelineStage[]): PipelineStage[] {
  return [...list].sort((a, b) => STAGE_CATEGORIES.indexOf(a.category) - STAGE_CATEGORIES.indexOf(b.category) || a.position - b.position);
}

function StageRow({
  stage,
  pipeline,
  number,
  usage,
  first,
  last,
  onMove,
}: {
  stage: PipelineStage;
  pipeline: PipelineKey;
  number: number;
  usage: number;
  first: boolean;
  last: boolean;
  onMove: (dir: -1 | 1) => void;
}) {
  const { run } = useAction();
  const confirm = useConfirm();
  const [label, setLabel] = useSyncedState(stage.label);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: stage.id });
  const tone = stageTone(stage);
  const commit = () => {
    const next = label.trim();
    if (!next) return setLabel(stage.label);
    if (next !== stage.label) run(() => updateStageAction(stage.id, { label: next }), { success: "Statut renommé" });
  };
  const deleteBlocked = stage.isDefault ? "C’est l’étape de départ : choisis-en une autre d’abord." : usage > 0 ? `Utilisée par ${usage} candidature${usage > 1 ? "s" : ""} : tu peux la masquer.` : null;
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("flex items-center gap-1 bg-background py-1 pr-1 pl-0.5", isDragging && "relative z-10 shadow-md", stage.isArchived && "opacity-60")}>
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`Déplacer « ${stage.label} »`}
        className="flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-faint hover:bg-hover hover:text-foreground active:cursor-grabbing"
      >
        <GripVertical className="size-4" />
      </button>
      <span className="w-5 shrink-0 text-center text-xs text-faint tabular-nums">{number}</span>
      <ColorPicker
        label={`Couleur de « ${stage.label} »`}
        value={stage.color}
        dot={tone.dot}
        defaultLabel="Couleur du moment"
        defaultDot={STAGE_CATEGORY_META[stage.category].dot}
        onChange={(color) => run(() => updateStageAction(stage.id, { color }), { success: "Couleur changée" })}
      />
      <Input
        value={label}
        aria-label="Nom du statut"
        onChange={(e) => setLabel(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setLabel(stage.label);
            requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
          }
        }}
        maxLength={80}
        className="h-8 min-w-0 flex-1 border-transparent bg-transparent px-2 shadow-none hover:border-border focus-visible:border-border-form-active"
      />
      {stage.isDefault && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded-lg bg-highlight-50 px-1.5 text-xs font-medium text-highlight-700">
              <Flag className="size-3" /> Départ
            </span>
          </TooltipTrigger>
          <TooltipContent>Les nouvelles candidatures commencent ici</TooltipContent>
        </Tooltip>
      )}
      {stage.isArchived && <span className="inline-flex h-5 shrink-0 items-center rounded-lg bg-primary-100 px-1.5 text-xs font-medium text-primary-700 dark:bg-stone-800 dark:text-stone-300">Masquée</span>}
      {usage > 0 && <span className="hidden shrink-0 px-1 text-xs text-faint tabular-nums sm:inline">{usage === 1 ? "1 candidature" : `${usage} candidatures`}</span>}
      <Button size="icon-xs" variant="ghost-secondary" disabled={first} onClick={() => onMove(-1)} aria-label={`Monter « ${stage.label} »`}>
        <ArrowUp />
      </Button>
      <Button size="icon-xs" variant="ghost-secondary" disabled={last} onClick={() => onMove(1)} aria-label={`Descendre « ${stage.label} »`}>
        <ArrowDown />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-xs" variant="ghost-secondary" aria-label={`Plus d’actions pour « ${stage.label} »`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {!stage.isDefault && !stage.isArchived && (
            <DropdownMenuItem onSelect={() => run(() => updateStageAction(stage.id, { isDefault: true }), { success: "Les nouvelles candidatures commenceront ici" })}>
              <Flag /> Faire commencer les nouvelles ici
            </DropdownMenuItem>
          )}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <MoveRight /> Changer de moment
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-56">
              {STAGE_CATEGORIES.filter((c) => c !== stage.category).map((c) => (
                <DropdownMenuItem key={c} onSelect={() => run(() => updateStageAction(stage.id, { category: c }), { success: `Déplacée dans « ${momentTitle(c, pipeline)} »` })}>
                  <span className={cn("size-2 rounded-full", STAGE_CATEGORY_META[c].dot)} /> {momentTitle(c, pipeline)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {!stage.isDefault && (
            <DropdownMenuItem onSelect={() => run(() => updateStageAction(stage.id, { isArchived: !stage.isArchived }), { success: stage.isArchived ? "Statut réaffiché" : "Statut masqué" })}>
              {stage.isArchived ? <Eye /> : <EyeOff />} {stage.isArchived ? "Réafficher" : "Masquer dans les listes"}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            disabled={!!deleteBlocked}
            onSelect={async () => {
              if (await confirm({ title: `Supprimer « ${stage.label} » ?`, description: "Ce statut disparaît pour de bon.", destructive: true, confirmLabel: "Supprimer" }))
                run(() => deleteStageAction(stage.id), { success: "Statut supprimé" });
            }}
          >
            <Trash2 /> Supprimer
          </DropdownMenuItem>
          {deleteBlocked && <p className="px-2 pb-1.5 text-xs text-muted-foreground">{deleteBlocked}</p>}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

function AddStage({ pipeline, category, existingKeys }: { pipeline: PipelineKey; category: StageCategory; existingKeys: string[] }) {
  const { run, pending } = useAction();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const submit = () => {
    const name = label.trim();
    if (!name) return setOpen(false);
    run(() => createStageAction({ pipeline, key: stageKeyFromLabel(name, existingKeys), label: name, category }), {
      success: "Statut ajouté",
      onSuccess: () => {
        setLabel("");
        setOpen(false);
      },
    });
  };
  if (!open)
    return (
      <Button variant="ghost-secondary" size="xs" className="ml-14" onClick={() => setOpen(true)}>
        <Plus /> Ajouter une étape
      </Button>
    );
  return (
    <form
      className="flex items-center gap-2 pl-14"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setOpen(false)} placeholder="Par exemple : Étude de cas" maxLength={80} aria-label="Nom de la nouvelle étape" className="h-8 max-w-64" />
      <Button type="submit" size="sm" disabled={!label.trim() || pending}>
        Ajouter
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
        Annuler
      </Button>
    </form>
  );
}

function PipelineEditor({ pipeline, stages, usage }: { pipeline: PipelineKey; stages: PipelineStage[]; usage: Record<string, number> }) {
  const { run } = useAction();
  const ordered = useMemo(() => orderStages(stages.filter((s) => s.pipeline === pipeline)), [stages, pipeline]);
  // Optimistic order while the server saves it.
  const [order, setOrder] = useSyncedState<string[]>(useMemo(() => ordered.map((s) => s.id), [ordered]));
  const byId = new Map(ordered.map((s) => [s.id, s]));
  const list = order.map((id) => byId.get(id)).filter((s): s is PipelineStage => !!s);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const keys = ordered.map((s) => s.key);

  const save = (next: string[]) => {
    setOrder(next);
    run(() => reorderStagesAction(pipeline, next));
  };
  const moveWithin = (category: StageCategory, from: number, to: number) => {
    const phase = list.filter((s) => s.category === category).map((s) => s.id);
    if (to < 0 || to >= phase.length) return;
    const moved = arrayMove(phase, from, to);
    const next = STAGE_CATEGORIES.flatMap((c) => (c === category ? moved : list.filter((s) => s.category === c).map((s) => s.id)));
    save(next);
  };
  const onDragEnd = (category: StageCategory) => (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const phase = list.filter((s) => s.category === category).map((s) => s.id);
    moveWithin(category, phase.indexOf(String(e.active.id)), phase.indexOf(String(e.over.id)));
  };

  // Steps are numbered across moments: 1, 2, 3… in the order an application goes through them.
  const firstNumber = STAGE_CATEGORIES.map((_, i) => 1 + list.filter((s) => STAGE_CATEGORIES.indexOf(s.category) < i).length);
  return (
    <ol className="space-y-4">
      {STAGE_CATEGORIES.map((category, index) => {
        const items = list.filter((s) => s.category === category);
        const first = firstNumber[index];
        return (
          <li key={category} className="rounded-xl border border-border bg-background">
            <div className="flex items-baseline gap-2 border-b border-separator px-3 py-2">
              <span className={cn("size-2 shrink-0 translate-y-[-1px] rounded-full", STAGE_CATEGORY_META[category].dot)} />
              <h3 className="heading-sm text-foreground">{momentTitle(category, pipeline)}</h3>
              <p className="min-w-0 truncate copy-xs text-muted-foreground">{MOMENTS[category].hint}</p>
            </div>
            <PhaseList items={items} sensors={sensors} onDragEnd={onDragEnd(category)}>
              {(s, i) => <StageRow key={s.id} stage={s} pipeline={pipeline} number={first + i} usage={usage[s.id] ?? 0} first={i === 0} last={i === items.length - 1} onMove={(d) => moveWithin(category, i, i + d)} />}
            </PhaseList>
            <div className={cn("px-1 py-1", items.length > 0 && "border-t border-separator")}>
              <AddStage pipeline={pipeline} category={category} existingKeys={keys} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** The sortable steps of one moment (own drag-and-drop area: a step changes moment through its menu). */
function PhaseList({
  items,
  sensors,
  onDragEnd,
  children,
}: {
  items: PipelineStage[];
  sensors: ReturnType<typeof useSensors>;
  onDragEnd: (e: DragEndEvent) => void;
  children: (stage: PipelineStage, index: number) => React.ReactNode;
}) {
  // Stable id: dnd-kit otherwise numbers its accessibility ids differently on the server and in the browser.
  const id = useId();
  return (
    <DndContext id={id} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={items.map((s) => s.id)} strategy={verticalListSortingStrategy}>
        <ul className="divide-y divide-separator">{items.map((s, i) => children(s, i))}</ul>
      </SortableContext>
    </DndContext>
  );
}

export function PipelineSettings({ stages, usage }: { stages: PipelineStage[]; usage: Record<string, number> }) {
  const [pipeline, setPipeline] = useState<PipelineKey>("JOB");
  return (
    <SettingsCard title="Statuts" description="Les étapes par lesquelles passent tes candidatures. Renomme-les, change leur couleur ou leur ordre, ajoute les tiennes.">
      <ChoiceGroup<PipelineKey>
        label="Famille"
        value={pipeline}
        onChange={setPipeline}
        className="grid-cols-2"
        itemClassName="py-2"
        options={[
          { value: "JOB", label: "Emplois, stages, VIE" },
          { value: "EDUCATION", label: "Études et formations" },
        ]}
      />
      <p className="copy-sm text-muted-foreground">
        Chaque étape fait partie d’un moment de la candidature. Le moment range le tableau et lance les rappels au bon moment : par exemple, les relances démarrent quand la candidature est envoyée. Fais glisser une étape avec la poignée pour changer son ordre.
      </p>
      <PipelineEditor key={pipeline} pipeline={pipeline} stages={stages} usage={usage} />
    </SettingsCard>
  );
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

function TagRow({ tag, others }: { tag: TagWithUsage; others: string[] }) {
  const { run } = useAction();
  const confirm = useConfirm();
  const [name, setName] = useSyncedState(tag.name);
  const color = isStageColor(tag.color) ? tag.color : "slate";
  const commit = async () => {
    const next = name.trim();
    if (!next || next === tag.name) return setName(tag.name);
    const clash = others.find((o) => o.toLowerCase() === next.toLowerCase() && o.toLowerCase() !== tag.name.toLowerCase());
    if (clash && !(await confirm({ title: `Le tag « ${clash} » existe déjà`, description: `Fusionner « ${tag.name} » dans « ${clash} » ? Les candidatures garderont un seul tag.`, confirmLabel: "Fusionner" }))) return setName(tag.name);
    run(() => renameTagAction(tag.name, next), { success: clash ? "Tags fusionnés" : "Tag renommé" });
  };
  return (
    <li className="flex items-center gap-1 py-1 pr-1 pl-1">
      <ColorPicker label={`Couleur du tag « ${tag.name} »`} value={color} dot={STAGE_COLORS[color].dot} onChange={(c) => run(() => setTagColorAction(tag.name, c ?? "slate"))} />
      <Input
        value={name}
        aria-label={`Nom du tag ${tag.name}`}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setName(tag.name);
        }}
        maxLength={60}
        className="h-8 min-w-0 flex-1 border-transparent bg-transparent px-2 shadow-none hover:border-border focus-visible:border-border-form-active"
      />
      <span className="shrink-0 px-2 text-xs text-muted-foreground tabular-nums">{tag.usage === 0 ? "Pas utilisé" : tag.usage === 1 ? "1 fois" : `${tag.usage} fois`}</span>
      <Button
        size="icon-xs"
        variant="ghost-secondary"
        aria-label={`Supprimer le tag ${tag.name}`}
        onClick={async () => {
          const description = tag.usage > 0 ? `Il sera retiré des ${tag.usage} éléments qui le portent.` : "Il n’est utilisé nulle part.";
          if (await confirm({ title: `Supprimer le tag « ${tag.name} » ?`, description, destructive: true, confirmLabel: "Supprimer" })) run(() => deleteTagAction(tag.name), { success: "Tag supprimé" });
        }}
      >
        <Trash2 />
      </Button>
    </li>
  );
}

export function TagSettings({ tags }: { tags: TagWithUsage[] }) {
  return (
    <SettingsCard title="Tags" description="Les étiquettes que tu poses sur tes candidatures et tes contacts. Un changement s’applique partout.">
      {tags.length === 0 ? (
        <EmptyState icon={Tags} title="Aucun tag pour l’instant" description="Ajoute un tag depuis une candidature : il apparaîtra ici.">
          <Button variant="outline" asChild>
            <Link href="/applications">Voir mes candidatures</Link>
          </Button>
        </EmptyState>
      ) : (
        <>
          <ul className="surface-list rounded-xl">
            {tags.map((t) => (
              <TagRow key={t.id} tag={t} others={tags.map((x) => x.name)} />
            ))}
          </ul>
          <p className="copy-xs text-muted-foreground">Donne à un tag le nom d’un autre pour les fusionner.</p>
        </>
      )}
    </SettingsCard>
  );
}

// ---------------------------------------------------------------------------
// Vues enregistrées
// ---------------------------------------------------------------------------

function ViewRow({ view }: { view: SavedView }) {
  const { run } = useAction();
  const confirm = useConfirm();
  const { stages, tags } = useAppData();
  const [name, setName] = useSyncedState(view.name);
  const chips = describeViewFilters(view.filters as ListFilters, stages);
  const commit = () => {
    const next = name.trim();
    if (!next || next === view.name) return setName(view.name);
    run(() => updateViewAction(view.id, { name: next }), { success: "Vue renommée" });
  };
  return (
    <li className="space-y-1.5 px-2 py-2">
      <div className="flex items-center gap-1">
        <Bookmark className="ml-1 size-4 shrink-0 text-faint" aria-hidden />
        <Input
          value={name}
          aria-label="Nom de la vue"
          onChange={(e) => setName(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setName(view.name);
          }}
          maxLength={80}
          className="h-8 min-w-0 flex-1 border-transparent bg-transparent px-2 shadow-none hover:border-border focus-visible:border-border-form-active"
        />
        <Button size="xs" variant="ghost-secondary" asChild>
          <Link href={`/applications?view=${view.id}`}>Ouvrir</Link>
        </Button>
        <Button
          size="icon-xs"
          variant="ghost-secondary"
          aria-label={`Supprimer la vue ${view.name}`}
          onClick={async () => {
            if (await confirm({ title: `Supprimer la vue « ${view.name} » ?`, description: "Seul le raccourci disparaît, pas les candidatures.", destructive: true, confirmLabel: "Supprimer" }))
              run(() => deleteViewAction(view.id), { success: "Vue supprimée" });
          }}
        >
          <Trash2 />
        </Button>
      </div>
      <div className="flex flex-wrap gap-1 pl-8">
        {chips.length === 0 ? (
          <span className="copy-xs text-muted-foreground">Toutes les candidatures</span>
        ) : (
          chips.map((c) => (
            <span
              key={c.id}
              className={cn(
                "inline-flex h-5 items-center rounded-lg px-1.5 text-xs font-medium",
                c.field === "tags" ? tagColorClass(tags.find((t) => t.name.toLowerCase() === c.value?.toLowerCase())?.color) : "bg-primary-100 text-primary-700 dark:bg-stone-800 dark:text-stone-300",
              )}
            >
              {c.label}
            </span>
          ))
        )}
      </div>
    </li>
  );
}

export function ViewSettings({ views }: { views: SavedView[] }) {
  return (
    <SettingsCard title="Vues enregistrées" description="Tes filtres favoris de la page Candidatures, à un clic dans la barre latérale.">
      {views.length === 0 ? (
        <EmptyState icon={Bookmark} title="Aucune vue enregistrée" description="Dans Candidatures, choisis tes filtres puis Vues, Enregistrer comme nouvelle vue.">
          <Button variant="outline" asChild>
            <Link href="/applications">Aller aux candidatures</Link>
          </Button>
        </EmptyState>
      ) : (
        <ul className="surface-list rounded-xl">
          {views.map((v) => (
            <ViewRow key={v.id} view={v} />
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}
