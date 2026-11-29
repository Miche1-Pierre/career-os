"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Download, Home, LayoutGrid, List as ListIcon, Map as MapIcon, Plus, Share2, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { EmptyState } from "@/components/app/empty-state";
import { BOARD_STATUSES, LISTING_STATUSES, LISTING_STATUS_META, type FitIssue, type ListingStatus } from "@/lib/relocation";
import type { ListingView, MoveView } from "@/server/services/moves";
import { normalizeText } from "@/lib/text";
import { cn } from "@/lib/utils";
import { FIT_ORDER, savingsTone, STATUS_BADGE } from "./format";
import { useMoney } from "./use-money";
import { useIssueText } from "./issue-text";
import { HousingMap } from "./housing-map";
import { PlacesPanel } from "./places-panel";
import { ShareDialog } from "./share-dialog";
import { Approx } from "@/components/app/approx";
import { SortButton, useTableSort, type SortColumn } from "@/components/app/sortable-table";
import { ariaSort } from "@/lib/table-sort";

type Scope = "open" | "all" | "closed";
type IssueLabel = (issue: FitIssue, l: ListingView) => string;

export function HousingView({ move, onOpenListing, onAdd }: { move: MoveView; onOpenListing: (id: string) => void; onAdd: () => void }) {
  const t = useTranslations("moves.housing");
  const tc = useTranslations("common");
  const [view, setView] = useState<"list" | "board" | "map">("list");
  const [scope, setScope] = useState<Scope>("open");
  const [q, setQ] = useState("");
  const [sharing, setSharing] = useState(false);
  const cur = move.currency;
  const { label: issueLabel } = useIssueText({ arrivalDate: move.arrivalDate, departureDate: move.departureDate, housingTarget: move.budgetPlan.housingTarget ?? null });

  const rows = useMemo(() => {
    const needle = normalizeText(q);
    return move.listings
      .filter((l) => (scope === "all" ? true : scope === "open" ? l.open : !l.open))
      .filter((l) => !needle || normalizeText([l.title, l.address, l.district, l.contacts?.manager].filter(Boolean).join(" ")).includes(needle))
      .sort(
        (a, b) =>
          Number(b.status === "CHOSEN") - Number(a.status === "CHOSEN") ||
          Number(b.pick === "YES") - Number(a.pick === "YES") ||
          FIT_ORDER[a.fit] - FIT_ORDER[b.fit] ||
          (b.budget?.savings ?? -1e9) - (a.budget?.savings ?? -1e9),
      );
  }, [move.listings, scope, q]);

  const closedCount = move.listings.filter((l) => !l.open).length;

  if (!move.listings.length) {
    return (
      <EmptyState icon={Home} title={t("emptyTitle")} description={t("emptyDescription")}>
        <Button variant="highlight" onClick={onAdd}>
          <Plus /> {t("addListing")}
        </Button>
      </EmptyState>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" value={scope} onValueChange={(v) => v && setScope(v as Scope)} variant="outline" size="sm">
          <ToggleGroupItem value="open">{t("scopeOpen", { count: move.summary.open })}</ToggleGroupItem>
          <ToggleGroupItem value="closed">{t("scopeClosed", { count: closedCount })}</ToggleGroupItem>
          <ToggleGroupItem value="all">{t("scopeAll")}</ToggleGroupItem>
        </ToggleGroup>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tc("filter")} className="h-8 w-44" />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <ToggleGroup type="single" value={view} onValueChange={(v) => v && setView(v as "list" | "board" | "map")} variant="outline" size="sm">
            <ToggleGroupItem value="list" aria-label={t("viewList")}>
              <ListIcon />
            </ToggleGroupItem>
            <ToggleGroupItem value="board" aria-label={t("viewBoard")}>
              <LayoutGrid />
            </ToggleGroupItem>
            <ToggleGroupItem value="map" aria-label={t("viewMap")}>
              <MapIcon />
            </ToggleGroupItem>
          </ToggleGroup>
          <Button variant="outline" size="sm" asChild>
            <a href={`/api/v1/moves/${move.id}/listings.csv`}>
              <Download /> {t("export")}
            </a>
          </Button>
          <Button variant="outline" size="sm" onClick={() => setSharing(true)}>
            <Share2 /> {t("share")}
          </Button>
          <Button variant="highlight" size="sm" onClick={onAdd}>
            <Plus /> {tc("add")}
          </Button>
        </div>
      </div>

      {view === "list" ? (
        <ListingTable rows={rows} currency={cur} onOpen={onOpenListing} issueLabel={issueLabel} />
      ) : view === "map" ? (
        <div className="space-y-3">
          <PlacesPanel move={move} />
          <HousingMap move={move} listings={rows} onOpen={onOpenListing} />
        </div>
      ) : (
        <Board listings={move.listings} currency={cur} onOpen={onOpenListing} showClosed={scope !== "open"} issueLabel={issueLabel} />
      )}
      <ShareDialog moveId={move.id} open={sharing} onOpenChange={setSharing} />
    </div>
  );
}

function IssueChips({ l, max = 2, issueLabel }: { l: ListingView; max?: number; issueLabel: IssueLabel }) {
  const shown = l.issues.filter((i) => i.level === "ko" || i.level === "warn").slice(0, max);
  if (!shown.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {shown.map((i) => {
        const label = issueLabel(i, l);
        return (
          <Badge key={i.key} size="sm" variant={i.level === "ko" ? "destructive" : "outline"}>
            {label.length > 40 ? `${label.slice(0, 38)}…` : label}
          </Badge>
        );
      })}
    </div>
  );
}

const STATUS_RANK = Object.fromEntries(LISTING_STATUSES.map((s, i) => [s, i])) as Record<ListingStatus, number>;

type ListingColumn = "title" | "total" | "savings" | "commute" | "lease" | "status";
const LISTING_COLUMNS: Record<ListingColumn, SortColumn<ListingView>> = {
  title: { value: (l) => l.title },
  total: { value: (l) => l.total },
  savings: { value: (l) => l.budget?.savings, firstDir: "desc" },
  commute: { value: (l) => l.walkMin },
  lease: { value: (l) => l.availableFrom },
  status: { value: (l) => STATUS_RANK[l.status] },
};

function ListingTable({ rows: input, currency, onOpen, issueLabel }: { rows: ListingView[]; currency: string; onOpen: (id: string) => void; issueLabel: IssueLabel }) {
  const t = useTranslations("moves.housing");
  const tl = useTranslations("labels");
  const { money, signedMoney } = useMoney();
  const { rows, sort, onSort } = useTableSort(input, LISTING_COLUMNS);
  if (!rows.length) return <p className="py-8 text-center text-sm text-muted-foreground">{t("nothingHere")}</p>;
  const head = (column: ListingColumn, label: string, right = false) => (
    <th className={cn("px-3 py-2 font-medium", right && "text-right")} aria-sort={ariaSort(sort, column)}>
      <SortButton column={column} sort={sort} onSort={onSort} align={right ? "right" : "left"}>
        {label}
      </SortButton>
    </th>
  );
  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-background">
      <table className="w-full min-w-[820px] text-sm">
        <thead>
          <tr className="border-b border-separator text-left text-xs text-muted-foreground">
            {head("title", t("colListing"))}
            {head("total", t("colTotal"), true)}
            {head("savings", t("colSavings"), true)}
            {head("commute", t("colCommute"), true)}
            {head("lease", t("colLease"))}
            {head("status", t("colStatus"))}
          </tr>
        </thead>
        <tbody>
          {rows.map((l) => (
            <tr key={l.id} onClick={() => onOpen(l.id)} className={cn("cursor-pointer border-b border-separator last:border-0 hover:bg-hover", !l.open && "opacity-60")}>
              <td className="max-w-[340px] px-3 py-2.5">
                <div className="flex items-center gap-1.5">
                  {l.pick === "YES" && <Star className="size-3.5 shrink-0 fill-warning-400 text-warning-500" />}
                  <span className="truncate font-medium">{l.title}</span>
                </div>
                <div className="truncate text-xs text-muted-foreground">{[l.district ?? l.address, l.contacts?.manager].filter(Boolean).join(" · ")}</div>
                <IssueChips l={l} issueLabel={issueLabel} />
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums">
                <div className="font-medium">{money(l.total, currency)}</div>
                <Approx amount={l.total} currency={currency} className="block" />
                {l.total !== null && l.rent !== null && !l.allInclusive && l.charges !== null && <div className="text-xs text-muted-foreground">{`${l.rent} + ${l.charges}`}</div>}
                {l.allInclusive && <div className="text-xs text-muted-foreground">{t("allInclusive")}</div>}
              </td>
              <td className={cn("px-3 py-2.5 text-right font-medium tabular-nums", savingsTone(l.budget?.savings))}>
                {l.budget ? signedMoney(l.budget.savings, currency) : "–"}
                <Approx amount={l.budget?.savings} currency={currency} signed className="block" />
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums">
                {l.commuteKm !== null ? (
                  <>
                    <div>{t("minutes", { count: l.walkMin ?? 0 })}</div>
                    {l.trips.length > 0 && <div className="text-xs text-violet-700 dark:text-violet-300">{l.trips.map((trip) => t("trip", { label: trip.label, minutes: trip.walkMin })).join(" · ")}</div>}
                    <div className="text-xs text-muted-foreground">
                      {l.distanceEstimated && l.lat === null ? "≈" : ""}
                      {l.budget?.transport ? t("kmTransit", { km: l.commuteKm }) : t("kmWalk", { km: l.commuteKm })}
                    </div>
                  </>
                ) : (
                  <span className="text-muted-foreground">–</span>
                )}
              </td>
              <td className="px-3 py-2.5 text-xs">
                <div>{l.minLeaseMonths !== null ? t("minLease", { count: l.minLeaseMonths }) : <span className="text-muted-foreground">?</span>}</div>
                <div className="text-muted-foreground">{l.availableFrom ? t("availableFrom", { date: l.availableFrom }) : (l.availableText ?? "")}</div>
              </td>
              <td className="px-3 py-2.5">
                <Badge size="sm" variant={STATUS_BADGE[LISTING_STATUS_META[l.status].tone]}>
                  {tl(`listingStatus.${l.status}`)}
                </Badge>
                {l.visitDate && l.status === "VISIT_PLANNED" && <div className="mt-1 text-xs text-muted-foreground">{`${l.visitDate}${l.visitTime ? ` ${l.visitTime}` : ""}`}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Board({ listings, currency, onOpen, showClosed, issueLabel }: { listings: ListingView[]; currency: string; onOpen: (id: string) => void; showClosed: boolean; issueLabel: IssueLabel }) {
  const t = useTranslations("moves.housing");
  const tl = useTranslations("labels");
  const { money, signedMoney } = useMoney();
  const columns: { key: string; title: string; items: ListingView[] }[] = BOARD_STATUSES.map((s: ListingStatus) => ({ key: s, title: tl(`listingStatus.${s}`), items: listings.filter((l) => l.status === s) }));
  if (showClosed) columns.push({ key: "closed", title: t("closed"), items: listings.filter((l) => !l.open) });
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2">
      <div className="flex min-w-max gap-3">
        {columns
          .filter((c) => c.items.length || ["NEW", "SHORTLISTED", "CONTACTED", "VISIT_PLANNED"].includes(c.key))
          .map((c) => (
            <div key={c.key} className="w-64 shrink-0 space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="heading-sm text-foreground">{c.title}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{c.items.length}</span>
              </div>
              <div className="min-h-24 space-y-2 rounded-2xl bg-muted-background p-2">
                {c.items.map((l) => (
                  <button key={l.id} type="button" onClick={() => onOpen(l.id)} className="block w-full rounded-xl border border-border bg-background p-2.5 text-left shadow-card transition-colors hover:bg-hover dark:shadow-none">
                    <div className="flex items-start gap-1.5">
                      {l.pick === "YES" && <Star className="mt-0.5 size-3.5 shrink-0 fill-warning-400 text-warning-500" />}
                      <span className="line-clamp-2 text-sm font-medium">{l.title}</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-xs">
                      <span className="tabular-nums">{money(l.total, currency)}</span>
                      <span className={cn("tabular-nums", savingsTone(l.budget?.savings))}>{l.budget ? signedMoney(l.budget.savings, currency) : ""}</span>
                    </div>
                    {l.walkMin !== null && <div className="text-xs text-muted-foreground">{t("walk", { minutes: l.walkMin })}</div>}
                    <IssueChips l={l} max={1} issueLabel={issueLabel} />
                  </button>
                ))}
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
