"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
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
import { OPPORTUNITY_TYPES, PRIORITIES, SOURCES, SOURCE_LABEL, STAGE_CATEGORIES, STAGE_CATEGORY_META, type PipelineKey, type StageCategory } from "@/lib/constants";
import { STAGE_COLORS, isStageColor, stageKeyFromLabel, stageTone } from "@/lib/stage-colors";
import { describeViewFilters, type FilterChip } from "@/lib/view-filters";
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

/** Sort orders of the applications list (labels.sort). */
const SORT_KEYS = ["updated", "created", "priority", "deadline", "followup", "applied", "organization", "title"] as const;

/** The moments of an application, in words (settings.pipelines.moments). A status always belongs to one of them. */
function useMomentTitle() {
  const t = useTranslations("settings.pipelines.moments");
  return (category: StageCategory, pipeline: PipelineKey) => (pipeline === "EDUCATION" && category === "OFFER" ? t("OFFER.educationTitle") : t(`${category}.title`));
}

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
  const t = useTranslations("settings.pipelines");
  const tc = useTranslations("common");
  const momentTitle = useMomentTitle();
  const { run } = useAction();
  const confirm = useConfirm();
  const [label, setLabel] = useSyncedState(stage.label);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: stage.id });
  const tone = stageTone(stage);
  const commit = () => {
    const next = label.trim();
    if (!next) return setLabel(stage.label);
    if (next !== stage.label) run(() => updateStageAction(stage.id, { label: next }), { success: t("renamed") });
  };
  const deleteBlocked = stage.isDefault ? t("startBlocked") : usage > 0 ? t("usedBlocked", { count: usage }) : null;
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("flex items-center gap-1 bg-background py-1 pr-1 pl-0.5", isDragging && "relative z-10 shadow-md", stage.isArchived && "opacity-60")}>
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={t("move", { name: stage.label })}
        className="flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-faint hover:bg-hover hover:text-foreground active:cursor-grabbing"
      >
        <GripVertical className="size-4" />
      </button>
      <span className="w-5 shrink-0 text-center text-xs text-faint tabular-nums">{number}</span>
      <ColorPicker
        label={t("color", { name: stage.label })}
        value={stage.color}
        dot={tone.dot}
        defaultLabel={t("momentColor")}
        defaultDot={STAGE_CATEGORY_META[stage.category].dot}
        onChange={(color) => run(() => updateStageAction(stage.id, { color }), { success: t("colorChanged") })}
      />
      <Input
        value={label}
        aria-label={t("nameAria")}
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
              <Flag className="size-3" /> {t("start")}
            </span>
          </TooltipTrigger>
          <TooltipContent>{t("startTooltip")}</TooltipContent>
        </Tooltip>
      )}
      {stage.isArchived && <span className="inline-flex h-5 shrink-0 items-center rounded-lg bg-primary-100 px-1.5 text-xs font-medium text-primary-700 dark:bg-stone-800 dark:text-stone-300">{t("hidden")}</span>}
      {usage > 0 && <span className="hidden shrink-0 px-1 text-xs text-faint tabular-nums sm:inline">{t("usage", { count: usage })}</span>}
      <Button size="icon-xs" variant="ghost-secondary" disabled={first} onClick={() => onMove(-1)} aria-label={t("up", { name: stage.label })}>
        <ArrowUp />
      </Button>
      <Button size="icon-xs" variant="ghost-secondary" disabled={last} onClick={() => onMove(1)} aria-label={t("down", { name: stage.label })}>
        <ArrowDown />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-xs" variant="ghost-secondary" aria-label={t("more", { name: stage.label })}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {!stage.isDefault && !stage.isArchived && (
            <DropdownMenuItem onSelect={() => run(() => updateStageAction(stage.id, { isDefault: true }), { success: t("madeStart") })}>
              <Flag /> {t("makeStart")}
            </DropdownMenuItem>
          )}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <MoveRight /> {t("changeMoment")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-56">
              {STAGE_CATEGORIES.filter((c) => c !== stage.category).map((c) => (
                <DropdownMenuItem key={c} onSelect={() => run(() => updateStageAction(stage.id, { category: c }), { success: t("moved", { moment: momentTitle(c, pipeline) }) })}>
                  <span className={cn("size-2 rounded-full", STAGE_CATEGORY_META[c].dot)} /> {momentTitle(c, pipeline)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {!stage.isDefault && (
            <DropdownMenuItem onSelect={() => run(() => updateStageAction(stage.id, { isArchived: !stage.isArchived }), { success: stage.isArchived ? t("shown") : t("hiddenToast") })}>
              {stage.isArchived ? <Eye /> : <EyeOff />} {stage.isArchived ? t("show") : t("hide")}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            disabled={!!deleteBlocked}
            onSelect={async () => {
              if (await confirm({ title: t("deleteTitle", { name: stage.label }), description: t("deleteDescription"), destructive: true, confirmLabel: tc("delete") }))
                run(() => deleteStageAction(stage.id), { success: t("deleted") });
            }}
          >
            <Trash2 /> {tc("delete")}
          </DropdownMenuItem>
          {deleteBlocked && <p className="px-2 pb-1.5 text-xs text-muted-foreground">{deleteBlocked}</p>}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

function AddStage({ pipeline, category, existingKeys }: { pipeline: PipelineKey; category: StageCategory; existingKeys: string[] }) {
  const t = useTranslations("settings.pipelines");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const submit = () => {
    const name = label.trim();
    if (!name) return setOpen(false);
    run(() => createStageAction({ pipeline, key: stageKeyFromLabel(name, existingKeys), label: name, category }), {
      success: t("added"),
      onSuccess: () => {
        setLabel("");
        setOpen(false);
      },
    });
  };
  if (!open)
    return (
      <Button variant="ghost-secondary" size="xs" className="ml-14" onClick={() => setOpen(true)}>
        <Plus /> {t("addStep")}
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
      <Input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setOpen(false)} placeholder={t("newPlaceholder")} maxLength={80} aria-label={t("newAria")} className="h-8 max-w-64" />
      <Button type="submit" size="sm" disabled={!label.trim() || pending}>
        {tc("add")}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
        {tc("cancel")}
      </Button>
    </form>
  );
}

function PipelineEditor({ pipeline, stages, usage }: { pipeline: PipelineKey; stages: PipelineStage[]; usage: Record<string, number> }) {
  const tm = useTranslations("settings.pipelines.moments");
  const momentTitle = useMomentTitle();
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
              <p className="min-w-0 truncate copy-xs text-muted-foreground">{tm(`${category}.hint`)}</p>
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
  const t = useTranslations("settings.pipelines");
  const [pipeline, setPipeline] = useState<PipelineKey>("JOB");
  return (
    <SettingsCard title={t("title")} description={t("description")}>
      <ChoiceGroup<PipelineKey>
        label={t("family")}
        value={pipeline}
        onChange={setPipeline}
        className="grid-cols-2"
        itemClassName="py-2"
        options={[
          { value: "JOB", label: t("jobs") },
          { value: "EDUCATION", label: t("education") },
        ]}
      />
      <p className="copy-sm text-muted-foreground">{t("explainer")}</p>
      <PipelineEditor key={pipeline} pipeline={pipeline} stages={stages} usage={usage} />
    </SettingsCard>
  );
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

function TagRow({ tag, others }: { tag: TagWithUsage; others: string[] }) {
  const t = useTranslations("settings.tags");
  const tc = useTranslations("common");
  const { run } = useAction();
  const confirm = useConfirm();
  const [name, setName] = useSyncedState(tag.name);
  const color = isStageColor(tag.color) ? tag.color : "slate";
  const commit = async () => {
    const next = name.trim();
    if (!next || next === tag.name) return setName(tag.name);
    const clash = others.find((o) => o.toLowerCase() === next.toLowerCase() && o.toLowerCase() !== tag.name.toLowerCase());
    if (clash && !(await confirm({ title: t("mergeTitle", { name: clash }), description: t("mergeDescription", { from: tag.name, to: clash }), confirmLabel: t("merge") }))) return setName(tag.name);
    run(() => renameTagAction(tag.name, next), { success: clash ? t("merged") : t("renamed") });
  };
  return (
    <li className="flex items-center gap-1 py-1 pr-1 pl-1">
      <ColorPicker label={t("color", { name: tag.name })} value={color} dot={STAGE_COLORS[color].dot} onChange={(c) => run(() => setTagColorAction(tag.name, c ?? "slate"))} />
      <Input
        value={name}
        aria-label={t("nameAria", { name: tag.name })}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setName(tag.name);
        }}
        maxLength={60}
        className="h-8 min-w-0 flex-1 border-transparent bg-transparent px-2 shadow-none hover:border-border focus-visible:border-border-form-active"
      />
      <span className="shrink-0 px-2 text-xs text-muted-foreground tabular-nums">{tag.usage === 0 ? t("unused") : t("usage", { count: tag.usage })}</span>
      <Button
        size="icon-xs"
        variant="ghost-secondary"
        aria-label={t("deleteAria", { name: tag.name })}
        onClick={async () => {
          const description = tag.usage > 0 ? t("deleteUsed", { count: tag.usage }) : t("deleteUnused");
          if (await confirm({ title: t("deleteTitle", { name: tag.name }), description, destructive: true, confirmLabel: tc("delete") })) run(() => deleteTagAction(tag.name), { success: t("deleted") });
        }}
      >
        <Trash2 />
      </Button>
    </li>
  );
}

export function TagSettings({ tags }: { tags: TagWithUsage[] }) {
  const t = useTranslations("settings.tags");
  return (
    <SettingsCard title={t("title")} description={t("description")}>
      {tags.length === 0 ? (
        <EmptyState icon={Tags} title={t("emptyTitle")} description={t("emptyDescription")}>
          <Button variant="outline" asChild>
            <Link href="/applications">{t("seeApplications")}</Link>
          </Button>
        </EmptyState>
      ) : (
        <>
          <ul className="surface-list rounded-xl">
            {tags.map((tag) => (
              <TagRow key={tag.id} tag={tag} others={tags.map((x) => x.name)} />
            ))}
          </ul>
          <p className="copy-xs text-muted-foreground">{t("mergeHint")}</p>
        </>
      )}
    </SettingsCard>
  );
}

// ---------------------------------------------------------------------------
// Vues enregistrées
// ---------------------------------------------------------------------------

function ViewRow({ view }: { view: SavedView }) {
  const t = useTranslations("settings.views");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const { run } = useAction();
  const confirm = useConfirm();
  const { stages, tags } = useAppData();
  const [name, setName] = useSyncedState(view.name);
  const filters = (view.filters ?? {}) as ListFilters;
  const chips = describeViewFilters(filters, stages);
  /** The chip in the interface language (the French text of `describeViewFilters` stays the fallback). */
  const chipLabel = (c: FilterChip): string => {
    const v = c.value ?? "";
    const known = <T extends string>(list: readonly T[], value: string): value is T => (list as readonly string[]).includes(value);
    switch (c.field) {
      case "q":
        return t("chips.search", { query: filters.q?.trim() ?? "" });
      case "family":
        return filters.family ? tl(`family.${filters.family}`) : c.label;
      case "categories":
        return known(STAGE_CATEGORIES, v) ? t("chips.status", { value: tl(`stageCategory.${v}`) }) : c.label;
      case "stages":
        return t("chips.stage", { value: stages.find((s) => s.key === v)?.label ?? v });
      case "types":
        return known(OPPORTUNITY_TYPES, v) ? t("chips.type", { value: tl(`opportunityType.${v}`) }) : c.label;
      case "tags":
        return t("chips.tag", { value: v });
      case "sources":
        return t("chips.source", { value: known(SOURCES, v) ? tl(`source.${v}`) : (SOURCE_LABEL[v] ?? v) });
      case "priorities":
        return known(PRIORITIES, v) ? t("chips.priority", { value: tl(`priority.${v}`) }) : c.label;
      case "countries":
        return t("chips.country", { value: v });
      case "cities":
        return t("chips.city", { value: v });
      case "includeClosed":
        return t("chips.withoutClosed");
      case "archived":
        return t("chips.archived");
      case "sort":
        return filters.sort && known(SORT_KEYS, filters.sort) ? t("chips.sort", { value: tl(`sort.${filters.sort}`) }) : c.label;
      default:
        return c.label;
    }
  };
  const commit = () => {
    const next = name.trim();
    if (!next || next === view.name) return setName(view.name);
    run(() => updateViewAction(view.id, { name: next }), { success: t("renamed") });
  };
  return (
    <li className="space-y-1.5 px-2 py-2">
      <div className="flex items-center gap-1">
        <Bookmark className="ml-1 size-4 shrink-0 text-faint" aria-hidden />
        <Input
          value={name}
          aria-label={t("nameAria")}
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
          <Link href={`/applications?view=${view.id}`}>{tc("open")}</Link>
        </Button>
        <Button
          size="icon-xs"
          variant="ghost-secondary"
          aria-label={t("deleteAria", { name: view.name })}
          onClick={async () => {
            if (await confirm({ title: t("deleteTitle", { name: view.name }), description: t("deleteDescription"), destructive: true, confirmLabel: tc("delete") }))
              run(() => deleteViewAction(view.id), { success: t("deleted") });
          }}
        >
          <Trash2 />
        </Button>
      </div>
      <div className="flex flex-wrap gap-1 pl-8">
        {chips.length === 0 ? (
          <span className="copy-xs text-muted-foreground">{t("all")}</span>
        ) : (
          chips.map((c) => (
            <span
              key={c.id}
              className={cn(
                "inline-flex h-5 items-center rounded-lg px-1.5 text-xs font-medium",
                c.field === "tags" ? tagColorClass(tags.find((t) => t.name.toLowerCase() === c.value?.toLowerCase())?.color) : "bg-primary-100 text-primary-700 dark:bg-stone-800 dark:text-stone-300",
              )}
            >
              {chipLabel(c)}
            </span>
          ))
        )}
      </div>
    </li>
  );
}

export function ViewSettings({ views }: { views: SavedView[] }) {
  const t = useTranslations("settings.views");
  return (
    <SettingsCard title={t("title")} description={t("description")}>
      {views.length === 0 ? (
        <EmptyState icon={Bookmark} title={t("emptyTitle")} description={t("emptyDescription")}>
          <Button variant="outline" asChild>
            <Link href="/applications">{t("goApplications")}</Link>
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
