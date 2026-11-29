"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bookmark, Briefcase, ChevronDown, FilterX, GraduationCap, Kanban, List, Loader2, MapPin, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { PriorityDot } from "@/components/app/badges";
import { Counter } from "@/components/app/sparkle";
import { OrgAvatar } from "@/components/app/org-avatar";
import { MultiSelect } from "@/components/app/multi-select";
import { EmptyState } from "@/components/app/empty-state";
import { SortableHead, useTableSort, type SortColumn } from "@/components/app/sortable-table";
import { useAppData } from "@/components/app/app-data";
import { useQuickImport } from "@/components/app/quick-import";
import { hasActiveFilters, type ListFilters } from "@/lib/filters";
import { OPPORTUNITY_TYPES, OPPORTUNITY_TYPE_META, PRIORITIES, SOURCES, STAGE_CATEGORIES, STAGE_CATEGORY_META } from "@/lib/constants";
import { diffDays, formatISODate, type ISODate } from "@/lib/dates";
import type { OpportunityListItem } from "@/server/services/opportunities";
import { cn } from "@/lib/utils";
import { applicationsHref, defaultSort, nextActionOf, relativeDay, sameFilters, type ApplicationsLayout, type SavedViewRef } from "./applications-params";
import { NextActionChip, StageChip, TagChips } from "./chips";
import { KanbanBoard } from "./kanban-board";
import { ViewsMenu } from "./views-menu";

// The tooltip trigger overrides the item's data-state, so the pressed look is keyed on aria-checked.
const PRESSED = "aria-checked:bg-selected aria-checked:text-foreground";

const SORTS = ["updated", "created", "priority", "deadline", "followup", "applied", "organization", "title"] as const;
const isSource = (value: string | null | undefined): value is (typeof SOURCES)[number] => !!value && (SOURCES as readonly string[]).includes(value);

/** Search field with its own state (debounced), resynced when the filters change from elsewhere (reset, view). */
function SearchBox({ value, onCommit }: { value: string; onCommit: (q: string) => void }) {
  const t = useTranslations("applications.list");
  const [q, setQ] = useState(value);
  const [seen, setSeen] = useState(value);
  const [committed, setCommitted] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== committed) {
      setCommitted(value);
      setQ(value);
    }
  }
  useEffect(() => {
    if (q === committed) return;
    const t = setTimeout(() => {
      setCommitted(q);
      onCommit(q);
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  return (
    <div className="relative w-full sm:max-w-xs">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("searchPlaceholder")} className="pl-9" aria-label={t("searchLabel")} />
    </div>
  );
}

export function ApplicationsList({
  rows,
  filters,
  layout,
  view,
  views,
  countries,
}: {
  rows: OpportunityListItem[];
  filters: ListFilters;
  layout: ApplicationsLayout;
  view: SavedViewRef | null;
  views: SavedViewRef[];
  countries: string[];
}) {
  const router = useRouter();
  const t = useTranslations("applications.list");
  const tl = useTranslations("labels");
  const { tags } = useAppData();
  const quickImport = useQuickImport();
  const [isNavigating, startNavigation] = useTransition();
  const isBoard = layout === "board";

  const navigate = (href: string, mode: "push" | "replace" = "replace") =>
    startNavigation(() => (mode === "push" ? router.push(href, { scroll: false }) : router.replace(href, { scroll: false })));
  const update = (patch: Partial<ListFilters>) => navigate(applicationsHref({ filters: { ...filters, ...patch }, layout, view }));

  const baseFilters = (view?.filters ?? {}) as ListFilters;
  const canReset = view ? !sameFilters(filters, baseFilters) : hasActiveFilters(filters) || !!filters.sort;
  const filtered = hasActiveFilters(filters);

  const counts = useMemo(() => {
    const byCat: Record<string, number> = {};
    for (const r of rows) byCat[r.stage.category] = (byCat[r.stage.category] ?? 0) + 1;
    return byCat;
  }, [rows]);

  return (
    <PageContainer wide className={cn(isBoard && "flex flex-col md:h-[calc(100svh-3.5rem-4.5rem)]")}>
      <PageHeader
        eyebrow={view ? t("savedView") : undefined}
        title={
          <span className="flex min-w-0 items-center gap-2">
            {view && <Bookmark className="size-5 shrink-0 text-highlight-500" />}
            <span className="min-w-0 truncate">{view?.name ?? t("title")}</span>
            <Counter value={rows.length} size="sm" />
            {isNavigating && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />}
          </span>
        }
        description={view ? undefined : isBoard ? t("descriptionBoard") : t("descriptionList")}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => quickImport.open()}>
              {t("import")}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm">
                  <Plus /> {t("new")} <ChevronDown className="opacity-70" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
                {OPPORTUNITY_TYPES.map((type) => (
                  <DropdownMenuItem key={type} asChild>
                    <Link href={`/applications/new?type=${type}`} className="min-w-0">
                      {OPPORTUNITY_TYPE_META[type].family === "EDUCATION" ? <GraduationCap /> : <Briefcase />}
                      <span className="shrink-0">{tl(`opportunityType.${type}`)}</span>
                      <span className="ml-auto min-w-0 truncate text-xs text-muted-foreground">{tl(`opportunityTypeDescription.${type}`)}</span>
                    </Link>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
        className={isBoard ? "pb-4" : undefined}
      />

      <div className="mb-4 flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={filters.family ?? "ALL"} onValueChange={(v) => update({ family: v === "ALL" ? undefined : (v as "JOB" | "EDUCATION") })}>
            <TabsList>
              <TabsTrigger value="ALL">{t("all")}</TabsTrigger>
              <TabsTrigger value="JOB">{tl("family.JOB")}</TabsTrigger>
              <TabsTrigger value="EDUCATION">{tl("family.EDUCATION")}</TabsTrigger>
            </TabsList>
          </Tabs>
          <SearchBox value={filters.q ?? ""} onCommit={(q) => update({ q: q || undefined })} />
          <Select value={filters.sort ?? defaultSort(layout)} onValueChange={(v) => update({ sort: v === defaultSort(layout) ? undefined : v })}>
            <SelectTrigger size="sm" className="w-48" aria-label={t("sortLabel")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORTS.map((s) => (
                <SelectItem key={s} value={s}>
                  {tl(`sort.${s}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex min-w-0 items-center gap-2 sm:ml-auto">
            <ViewsMenu views={views} view={view} filters={filters} layout={layout} onNavigate={navigate} />
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={layout}
              onValueChange={(v) => v && v !== layout && navigate(applicationsHref({ filters, layout: v as ApplicationsLayout, view }), "push")}
              aria-label={t("layoutLabel")}
            >
              <Tooltip>
                <TooltipTrigger asChild>
                  <ToggleGroupItem value="list" className={PRESSED} aria-label={t("layoutList")}>
                    <List />
                  </ToggleGroupItem>
                </TooltipTrigger>
                <TooltipContent>{t("layoutList")}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <ToggleGroupItem value="board" className={PRESSED} aria-label={t("layoutBoard")}>
                    <Kanban />
                  </ToggleGroupItem>
                </TooltipTrigger>
                <TooltipContent>{t("layoutBoard")}</TooltipContent>
              </Tooltip>
            </ToggleGroup>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MultiSelect
            label={t("filters.status")}
            value={filters.categories ?? []}
            onChange={(v) => update({ categories: v.length ? (v as never) : undefined })}
            options={STAGE_CATEGORIES.map((c) => ({ value: c, label: tl(`stageCategory.${c}`), hint: counts[c] ? String(counts[c]) : undefined, icon: <span className={cn("size-2 rounded-full", STAGE_CATEGORY_META[c].dot)} /> }))}
          />
          <MultiSelect label={t("filters.type")} value={filters.types ?? []} onChange={(v) => update({ types: v.length ? (v as never) : undefined })} options={OPPORTUNITY_TYPES.map((type) => ({ value: type, label: tl(`opportunityType.${type}`) }))} />
          <MultiSelect label={t("filters.tags")} value={filters.tags ?? []} onChange={(v) => update({ tags: v.length ? v : undefined })} options={tags.map((tag) => ({ value: tag.name, label: tag.name }))} />
          <MultiSelect label={t("filters.source")} value={filters.sources ?? []} onChange={(v) => update({ sources: v.length ? v : undefined })} options={SOURCES.map((s) => ({ value: s, label: tl(`source.${s}`) }))} />
          <MultiSelect label={t("filters.priority")} value={filters.priorities ?? []} onChange={(v) => update({ priorities: v.length ? (v as never) : undefined })} options={PRIORITIES.map((p) => ({ value: p, label: tl(`priority.${p}`) }))} searchable={false} />
          {countries.length > 0 && <MultiSelect label={t("filters.country")} value={filters.countries ?? []} onChange={(v) => update({ countries: v.length ? v : undefined })} options={countries.map((c) => ({ value: c, label: c }))} />}
          {/* Cities come from the dashboard map: shown as removable chips. */}
          {(filters.cities ?? []).map((c) => (
            <span key={c} className="inline-flex h-7 items-center gap-1 rounded-[10px] border border-border bg-background pr-1 pl-2 text-sm text-foreground">
              <MapPin className="size-3.5 text-faint" aria-hidden />
              {t("filters.city", { city: c })}
              <button
                type="button"
                onClick={() => update({ cities: (filters.cities ?? []).filter((x) => x !== c).length ? (filters.cities ?? []).filter((x) => x !== c) : undefined })}
                className="flex size-5 items-center justify-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground"
                aria-label={t("filters.removeCity", { city: c })}
              >
                <X className="size-3.5" />
              </button>
            </span>
          ))}
          <div className="ml-1 flex items-center gap-2">
            <Switch id="closed" size="sm" checked={filters.includeClosed !== false} onCheckedChange={(v) => update({ includeClosed: v ? undefined : false })} />
            <Label htmlFor="closed" className="text-sm font-normal whitespace-nowrap text-muted-foreground">
              {t("filters.closed")}
            </Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="archived" size="sm" checked={!!filters.archived} onCheckedChange={(v) => update({ archived: v || undefined })} />
            <Label htmlFor="archived" className="text-sm font-normal whitespace-nowrap text-muted-foreground">
              {t("filters.archived")}
            </Label>
          </div>
          {canReset && (
            <Button variant="ghost-secondary" size="sm" onClick={() => navigate(applicationsHref({ filters: baseFilters, layout, view }))}>
              <FilterX /> {view ? t("filters.backToView") : t("filters.reset")}
            </Button>
          )}
        </div>
      </div>

      {rows.length === 0 ? (
        filtered || filters.archived ? (
          <EmptyState icon={FilterX} title={t("noResults.title")} description={t("noResults.description")}>
            <Button variant="outline" onClick={() => navigate(applicationsHref({ filters: view ? baseFilters : {}, layout, view }))}>
              <FilterX /> {view ? t("filters.backToView") : t("noResults.clear")}
            </Button>
          </EmptyState>
        ) : (
          <EmptyState icon={Briefcase} title={t("empty.title")} description={t("empty.description")}>
            <Button variant="highlight" onClick={() => quickImport.open()}>
              <Plus /> {t("empty.add")}
            </Button>
          </EmptyState>
        )
      ) : isBoard ? (
        <KanbanBoard rows={rows} />
      ) : (
        // A new sort chosen in the menu replaces the column sort.
        <ApplicationsTable key={filters.sort ?? ""} rows={rows} />
      )}
    </PageContainer>
  );
}

type ApplicationColumn = "title" | "stage" | "next" | "applied" | "place" | "source";

function applicationColumns(today: ISODate, sourceLabel: (source: string | null) => string): Record<ApplicationColumn, SortColumn<OpportunityListItem>> {
  return {
    title: { value: (r) => r.title },
    stage: { value: (r) => STAGE_CATEGORIES.indexOf(r.stage.category) * 1000 + r.stage.position },
    next: { value: (r) => nextActionOf(r, today, "fr")?.date },
    applied: { value: (r) => r.appliedAt, firstDir: "desc" },
    place: { value: (r) => [r.locationCity, r.locationCountry].filter(Boolean).join(", ") },
    source: { value: (r) => sourceLabel(r.source) },
  };
}

function ApplicationsTable({ rows: input }: { rows: OpportunityListItem[] }) {
  const router = useRouter();
  const t = useTranslations("applications");
  const tl = useTranslations("labels");
  const locale = useLocale();
  const { today, dateLocale } = useAppData();
  const sourceLabel = useMemo(() => (source: string | null) => (!source ? "—" : isSource(source) ? tl(`source.${source}`) : source), [tl]);
  const columns = useMemo(() => applicationColumns(today, sourceLabel), [today, sourceLabel]);
  const { rows, sort, onSort } = useTableSort(input, columns);
  const head = { sort, onSort };
  return (
    <>
      <div className="hidden md:block">
        <Table className="table-fixed">
          <TableHeader>
            <TableRow>
              <SortableHead column="title" {...head} className="pl-3">
                {t("list.columns.application")}
              </SortableHead>
              <SortableHead column="stage" {...head} className="w-32 lg:w-40">
                {t("list.columns.status")}
              </SortableHead>
              <SortableHead column="next" {...head} className="w-40 lg:w-52">
                {t("list.columns.next")}
              </SortableHead>
              <SortableHead column="applied" {...head} className="hidden w-28 lg:table-cell">
                {t("list.columns.applied")}
              </SortableHead>
              <SortableHead column="place" {...head} className="hidden w-44 xl:table-cell">
                {t("list.columns.place")}
              </SortableHead>
              <SortableHead column="source" {...head} className="hidden w-36 2xl:table-cell">
                {t("list.columns.source")}
              </SortableHead>
              <TableHead className="hidden w-44 2xl:table-cell">{t("list.columns.tags")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const location = [row.locationCity, row.locationCountry].filter(Boolean).join(", ");
              const remote = row.remotePolicy ? tl(`remote.${row.remotePolicy}`) : null;
              return (
                <TableRow key={row.id} className="cursor-pointer" onClick={() => router.push(`/applications/${row.id}`)}>
                  <TableCell className="h-16 max-w-0 pl-3">
                    <div className="flex items-center gap-3">
                      <OrgAvatar name={row.organization?.name ?? row.title} orgId={row.organization?.id} />
                      <div className="min-w-0">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <Link href={`/applications/${row.id}`} className="truncate text-sm font-medium text-foreground hover:underline" onClick={(e) => e.stopPropagation()} title={row.title}>
                            {row.title}
                          </Link>
                          <PriorityDot priority={row.priority} />
                        </div>
                        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                          <span className="truncate">{row.organization?.name ?? t("noOrganization")}</span>
                          <span className="text-faint">·</span>
                          <span className="shrink-0">{tl(`opportunityType.${row.type}`)}</span>
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="max-w-0">
                    <StageChip label={row.stage.label} category={row.stage.category} color={row.stage.color} />
                  </TableCell>
                  <TableCell className="max-w-0">
                    <NextActionChip row={row} />
                  </TableCell>
                  <TableCell className="hidden truncate text-sm text-muted-foreground tabular-nums lg:table-cell">
                    {row.appliedAt ? <span title={formatISODate(row.appliedAt, "long", dateLocale)}>{relativeDay(diffDays(row.appliedAt, today), locale)}</span> : <span className="text-faint">—</span>}
                  </TableCell>
                  <TableCell className="hidden truncate text-sm text-muted-foreground xl:table-cell" title={[location, remote].filter(Boolean).join(" · ") || undefined}>
                    {location || <span className="text-faint">—</span>}
                    {remote && <span className="ml-1 text-xs text-faint">· {remote}</span>}
                  </TableCell>
                  <TableCell className="hidden truncate text-sm text-muted-foreground 2xl:table-cell">{sourceLabel(row.source)}</TableCell>
                  <TableCell className="hidden max-w-0 2xl:table-cell">
                    <TagChips tags={row.tags} max={2} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <div className="space-y-2 md:hidden">
        {rows.map((row) => (
          <Link key={row.id} href={`/applications/${row.id}`} className="block rounded-2xl border border-border bg-background p-4 transition-colors hover:bg-muted-background active:bg-primary-100">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <OrgAvatar name={row.organization?.name ?? row.title} orgId={row.organization?.id} />
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-sm font-medium text-foreground">{row.title}</span>
                    <PriorityDot priority={row.priority} />
                  </div>
                  <div className="truncate text-xs text-muted-foreground">{row.organization?.name ?? "—"}</div>
                </div>
              </div>
              <StageChip label={row.stage.label} category={row.stage.category} color={row.stage.color} className="max-w-[45%] shrink-0" />
            </div>
            <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2">
              <NextActionChip row={row} />
              {row.locationCity && (
                <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                  <MapPin className="size-3 shrink-0" />
                  <span className="truncate">{row.locationCity}</span>
                </span>
              )}
              <TagChips tags={row.tags} max={2} />
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
