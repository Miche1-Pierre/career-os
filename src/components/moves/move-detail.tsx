"use client";

import { Approx, useRateLabel } from "@/components/app/approx";
import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Archive, ArchiveRestore, Briefcase, CalendarDays, ChevronRight, Home, MapPin, MoreHorizontal, Pencil, PiggyBank, Route, Sparkles, Stamp, TrainFront, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PageContainer } from "@/components/app/page-header";
import { List, ListIcon, SectionHeader, ValueCard } from "@/components/app/sparkle";
import { useConfirm } from "@/components/app/confirm";
import { useAppData } from "@/components/app/app-data";
import { useAction } from "@/hooks/use-action";
import { archiveMoveAction, deleteMoveAction, updateMoveAction } from "@/app/actions/moves";
import { MOVE_STATUSES, type MoveStatus } from "@/lib/relocation";
import { addDays, formatISODate } from "@/lib/dates";
import type { ListingView, MoveView } from "@/server/services/moves";
import { cn } from "@/lib/utils";
import { useChat } from "@/components/chat/chat-dock";
import { HousingView } from "./housing-view";
import { BudgetView } from "./budget-view";
import { ProceduresView, type ProcedureTemplatesInfo } from "./procedures-view";
import type { ProcedureView } from "@/server/services/procedures";
import { moveProceduresOverview, OPEN_PROCEDURE_STATUSES } from "@/lib/procedures";
import type { LibraryDocument } from "./procedure-stepper";
import { TripsView, type BookingSite } from "./trips-view";
import type { TripView } from "@/server/services/trips";
import { chosenOption, tripDays } from "@/lib/trips";
import { ListingSheet } from "./listing-sheet";
import { ListingFormDialog } from "./listing-form";
import { MoveFormDialog } from "./move-form";
import { savingsTone } from "./format";
import { useMoney } from "./use-money";
import { useRoutedMove } from "./use-routed-move";
import { useCommuteMode } from "./use-commute-mode";

export function MoveDetail({
  move: fromServer,
  procedures,
  templates,
  documents,
  initialTab,
  initialListing,
  initialStep,
  trips = [],
  tripSites = {},
  initialTrip = null,
}: {
  move: MoveView;
  procedures: ProcedureView[];
  templates: ProcedureTemplatesInfo;
  documents: LibraryDocument[];
  initialTab: string;
  initialListing: string | null;
  initialStep?: string | null;
  trips?: TripView[];
  tripSites?: Record<string, BookingSite[]>;
  initialTrip?: string | null;
}) {
  const t = useTranslations("moves");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const router = useRouter();
  const pathname = usePathname();
  const confirm = useConfirm();
  const chat = useChat();
  const { run } = useAction();
  const { dateLocale } = useAppData();
  const [tab, setTab] = useState(initialTab);
  const [listingId, setListingId] = useState<string | null>(initialListing);
  const [tripId, setTripId] = useState<string | null>(initialTrip);
  const [editing, setEditing] = useState<ListingView | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [moveFormOpen, setMoveFormOpen] = useState(false);
  // Routes to work arrive in the background and are laid over the page's data (see useRoutedMove).
  const { move, routing } = useRoutedMove(fromServer, listingId);
  const [commuteMode, setCommuteMode] = useCommuteMode();
  const listing = move.listings.find((l) => l.id === listingId) ?? null;
  const cur = move.currency;

  const syncUrl = (nextTab: string, l: string | null, trip: string | null = null) => {
    const p = new URLSearchParams();
    if (nextTab !== "overview") p.set("tab", nextTab);
    if (l) p.set("listing", l);
    if (trip && nextTab === "travel") p.set("trip", trip);
    router.replace(`${pathname}${p.size ? `?${p}` : ""}`, { scroll: false });
  };
  const changeTab = (nextTab: string) => {
    setTab(nextTab);
    syncUrl(nextTab, null, nextTab === "travel" ? tripId : null);
    setListingId(null);
  };
  const openTrip = (id: string | null) => {
    setTripId(id);
    setTab("travel");
    syncUrl("travel", null, id);
  };
  const openListing = (id: string | null) => {
    setListingId(id);
    syncUrl(tab, id);
  };
  const addListing = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const dates =
    move.arrivalDate || move.departureDate
      ? [move.arrivalDate ? formatISODate(move.arrivalDate, "medium", dateLocale) : "?", move.departureDate ? formatISODate(move.departureDate, "medium", dateLocale) : null].filter(Boolean).join(" → ")
      : null;
  const openProcedures = procedures.filter((p) => OPEN_PROCEDURE_STATUSES.includes(p.status)).length;

  return (
    <PageContainer wide className="space-y-6">
      <nav className="flex items-center gap-1 text-sm text-muted-foreground">
        <Link href="/moves" className="hover:text-foreground">
          {t("list.title")}
        </Link>
        <ChevronRight className="size-3.5 text-faint" />
        <span className="truncate">{move.title}</span>
      </nav>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge size="sm" variant="info">
              {tl(`moveStatus.${move.status}`)}
            </Badge>
            {move.archivedAt && <Badge size="sm">{t("detail.archived")}</Badge>}
          </div>
          <h1 className="heading-2xl text-foreground">{move.title}</h1>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 copy-sm text-muted-foreground">
            {(move.city || move.country) && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5" />
                {[move.city, move.country].filter(Boolean).join(", ")}
              </span>
            )}
            {dates && (
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="size-3.5" />
                {dates}
                {move.stayMonths ? ` · ${t("detail.stay", { count: move.stayMonths })}` : ""}
              </span>
            )}
            {move.opportunityId && (
              <Link href={`/applications/${move.opportunityId}`} className="inline-flex items-center gap-1 hover:text-foreground hover:underline">
                <Briefcase className="size-3.5" />
                {move.organizationName ?? move.opportunityTitle}
              </Link>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={move.status} onValueChange={(v) => run(() => updateMoveAction(move.id, { status: v as MoveStatus }), { success: t("detail.statusUpdated") })}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MOVE_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {tl(`moveStatus.${s}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={() => chat.mention({ type: "move", id: move.id, label: move.title, href: `/moves/${move.id}` })}>
            <Sparkles /> {t("askClaude")}
          </Button>
          <Button variant="outline" onClick={() => setMoveFormOpen(true)}>
            <Pencil /> {tc("edit")}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost-secondary" size="icon" aria-label={t("detail.moreActions")}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => run(() => archiveMoveAction(move.id, !move.archivedAt), { success: move.archivedAt ? t("detail.unarchived") : t("detail.archived") })}>
                {move.archivedAt ? <ArchiveRestore /> : <Archive />} {move.archivedAt ? t("detail.unarchive") : t("detail.archive")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={async () => {
                  if (await confirm({ title: t("detail.deleteTitle"), description: t("detail.deleteDescription"), destructive: true, confirmLabel: tc("delete") }))
                    run(() => deleteMoveAction(move.id), { success: t("detail.deleted"), onSuccess: () => router.push("/moves") });
                }}
              >
                <Trash2 /> {tc("delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <Tabs value={tab} onValueChange={changeTab}>
        {/* Scrolls sideways on a phone instead of widening the page. */}
        <TabsList variant="line" className="max-w-full overflow-x-auto overflow-y-hidden">
          <TabsTrigger value="overview">{t("detail.tabs.overview")}</TabsTrigger>
          <TabsTrigger value="housing">
            {t("detail.tabs.housing")} {move.summary.open > 0 && <span className="text-xs text-muted-foreground tabular-nums">{move.summary.open}</span>}
          </TabsTrigger>
          <TabsTrigger value="budget">{t("detail.tabs.budget")}</TabsTrigger>
          <TabsTrigger value="procedures">
            {t("detail.tabs.procedures")} {openProcedures > 0 && <span className="text-xs text-muted-foreground tabular-nums">{openProcedures}</span>}
          </TabsTrigger>
          <TabsTrigger value="travel">
            {t("detail.tabs.travel")} {trips.length > 0 && <span className="text-xs text-muted-foreground tabular-nums">{trips.length}</span>}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="pt-5">
          <Overview move={move} procedures={procedures} trips={trips} onOpenTrip={openTrip} onTab={changeTab} onOpenListing={(id) => (changeTab("housing"), openListing(id))} onEdit={() => setMoveFormOpen(true)} />
        </TabsContent>
        <TabsContent value="housing" className="pt-5">
          <HousingView move={move} onOpenListing={openListing} onAdd={addListing} routing={routing} commuteMode={commuteMode} onCommuteMode={setCommuteMode} />
        </TabsContent>
        <TabsContent value="budget" className="pt-5">
          <BudgetView move={move} />
        </TabsContent>
        <TabsContent value="procedures" className="pt-5">
          <ProceduresView moveId={move.id} country={move.country} procedures={procedures} templates={templates} documents={documents} initialStepId={initialStep} />
        </TabsContent>
        <TabsContent value="travel" className="pt-5">
          <TripsView key={tripId ?? "none"} move={move} trips={trips} sites={tripSites} initialTripId={tripId} onSelectTrip={(id) => (setTripId(id), syncUrl("travel", null, id))} />
        </TabsContent>
      </Tabs>

      <ListingSheet
        listing={listing}
        move={move}
        open={!!listing}
        onOpenChange={(o) => !o && openListing(null)}
        routing={routing}
        commuteMode={commuteMode}
        onEdit={(l) => {
          setEditing(l);
          setFormOpen(true);
        }}
      />
      <ListingFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        moveId={move.id}
        listing={editing}
        currency={cur}
        near={move.workLat !== null && move.workLng !== null ? { lat: move.workLat, lng: move.workLng } : null}
        onSaved={(id) => !editing && openListing(id)}
      />
      <MoveFormDialog open={moveFormOpen} onOpenChange={setMoveFormOpen} move={move} />
    </PageContainer>
  );
}

function Overview({
  move,
  procedures,
  trips,
  onOpenTrip,
  onTab,
  onOpenListing,
  onEdit,
}: {
  move: MoveView;
  procedures: ProcedureView[];
  trips: TripView[];
  onOpenTrip: (id: string | null) => void;
  onTab: (tab: string) => void;
  onOpenListing: (id: string) => void;
  onEdit: () => void;
}) {
  const t = useTranslations("moves.overview");
  const { today, dateLocale } = useAppData();
  const { money, signedMoney } = useMoney();
  const s = move.summary;
  const cur = move.currency;
  const chosen = s.chosen ? move.listings.find((l) => l.id === s.chosen!.id) : null;
  const rate = useRateLabel(cur);

  const actions: { key: string; icon: typeof Home; tone?: "warning" | "highlight" | "info"; title: string; sub?: string; onClick: () => void }[] = [];
  if (!move.workAddress) actions.push({ key: "work", icon: TriangleAlert, tone: "warning", title: t("workTitle"), sub: t("workSub"), onClick: onEdit });
  if (!move.budgetPlan.income) actions.push({ key: "income", icon: PiggyBank, tone: "warning", title: t("incomeTitle"), sub: t("incomeSub"), onClick: () => onTab("budget") });
  for (const l of move.listings) {
    if (l.status === "VISIT_PLANNED" && l.visitDate && l.visitDate >= today) {
      const date = formatISODate(l.visitDate, "medium", dateLocale);
      actions.push({ key: `v${l.id}`, icon: CalendarDays, tone: "info", title: t("visitTitle", { title: l.title }), sub: l.visitTime ? t("visitAt", { date, time: l.visitTime }) : date, onClick: () => onOpenListing(l.id) });
    }
  }
  for (const l of move.listings) {
    if (l.status === "SHORTLISTED")
      actions.push({
        key: `c${l.id}`,
        icon: Home,
        tone: "highlight",
        title: t("contactTitle", { title: l.title }),
        sub: [l.contacts?.app ? t("channelApp") : null, l.contacts?.email ? t("channelEmail") : null, l.contacts?.phone || l.contacts?.whatsapp ? t("channelPhone") : null].filter(Boolean).join(" · ") || t("noContact"),
        onClick: () => onOpenListing(l.id),
      });
    if (l.status === "CONTACTED" && l.contactedAt && l.contactedAt <= addDays(today, -3))
      actions.push({ key: `f${l.id}`, icon: Home, title: t("followUpTitle", { title: l.title }), sub: t("followUpSub", { date: formatISODate(l.contactedAt, "dayMonth", dateLocale) }), onClick: () => onOpenListing(l.id) });
  }
  // Paperwork: the next step to do, and the steps waiting longer than expected for a reply.
  const paperwork = moveProceduresOverview(procedures, today);
  if (paperwork.waitingTooLong) actions.push({ key: "proc-late", icon: Stamp, tone: "warning", title: t("procedureLate", { count: paperwork.waitingTooLong }), sub: t("procedureLateSub"), onClick: () => onTab("procedures") });
  if (paperwork.next) actions.push({ key: "proc-next", icon: Stamp, tone: "info", title: t("procedureNext", { title: paperwork.next.step.title }), sub: paperwork.next.procedure.title, onClick: () => onTab("procedures") });
  // Travel: the next dated trip (booked, chosen or still to compare), else a nudge to plan getting there.
  const nextTrip = trips
    .flatMap((x) => tripDays(x).map((d) => ({ trip: x, ...d })))
    .filter((d) => d.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  if (nextTrip) {
    const pick = chosenOption(nextTrip.trip.options);
    const day = formatISODate(nextTrip.date, "medium", dateLocale);
    const time = pick?.status === "BOOKED" && pick.booking?.date === nextTrip.date ? pick.booking.time : null;
    actions.push({
      key: "trip",
      icon: TrainFront,
      tone: pick?.status === "BOOKED" ? "info" : "highlight",
      title: t(nextTrip.leg === "BACK" ? "tripBack" : "tripNext", { title: nextTrip.trip.title, date: time ? t("visitAt", { date: day, time }) : day }),
      sub: pick ? (pick.status === "BOOKED" ? t("tripBooked", { option: pick.title }) : t("tripChosen", { option: pick.title })) : t("tripToChoose", { count: nextTrip.trip.options.length }),
      onClick: () => onOpenTrip(nextTrip.trip.id),
    });
  } else if (!trips.length && move.arrivalDate && move.arrivalDate >= today) {
    actions.push({ key: "trip-plan", icon: Route, tone: "info", title: t("tripPlan"), sub: t("tripPlanSub"), onClick: () => onOpenTrip(null) });
  }
  const fresh = move.listings.filter((l) => l.status === "NEW");
  if (fresh.length)
    actions.push({
      key: "review",
      icon: Home,
      tone: "highlight",
      title: t("reviewTitle", { count: fresh.length }),
      sub: t("reviewSub"),
      onClick: () => onTab("housing"),
    });

  return (
    <div className="space-y-8">
      <div className="grid gap-3 sm:grid-cols-3">
        <ValueCard
          title={t("arrival")}
          icon={CalendarDays}
          value={s.daysUntilArrival === null ? "–" : s.daysUntilArrival > 0 ? t("days", { count: s.daysUntilArrival }) : s.daysUntilArrival === 0 ? t("today") : t("arrived")}
          subtitle={move.arrivalDate ? formatISODate(move.arrivalDate, "long", dateLocale) : t("noDate")}
        />
        <ValueCard
          title={t("housing")}
          icon={Home}
          variant={chosen ? "default" : s.open ? "highlight" : "default"}
          value={
            chosen ? (
              <span>
                {money(chosen.total, cur)} <Approx amount={chosen.total} currency={cur} />
              </span>
            ) : (
              `${s.open}`
            )
          }
          subtitle={chosen ? chosen.title : t("housingSub", { toContact: s.toContact, visits: s.visitsPlanned })}
        />
        <ValueCard
          title={chosen ? t("savings") : t("bestSavings")}
          icon={PiggyBank}
          value={
            <span>
              <span className={cn(savingsTone(chosen?.budget?.savings ?? s.bestSavings?.savings))}>{chosen?.budget ? signedMoney(chosen.budget.savings, cur) : s.bestSavings ? signedMoney(s.bestSavings.savings, cur) : "–"}</span>{" "}
              <Approx amount={chosen?.budget?.savings ?? s.bestSavings?.savings} currency={cur} signed />
            </span>
          }
          subtitle={chosen ? t("withChosen") : s.bestSavings ? s.bestSavings.title : t("addPriced")}
        />
      </div>

      <section className="space-y-3">
        <SectionHeader title={t("nextSteps")} count={actions.length} />
        {actions.length ? (
          <List>
            {actions.slice(0, 12).map((a) => (
              <button key={a.key} type="button" onClick={a.onClick} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-hover">
                <ListIcon icon={a.icon} tone={a.tone} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{a.title}</span>
                  {a.sub && <span className="block truncate text-xs text-muted-foreground">{a.sub}</span>}
                </span>
                <ChevronRight className="size-4 text-faint" />
              </button>
            ))}
          </List>
        ) : (
          <p className="copy-sm text-muted-foreground">{t("nothing")}</p>
        )}
      </section>

      <section className="grid gap-6 md:grid-cols-2">
        <div className="space-y-2">
          <SectionHeader title={t("workplace")} />
          <p className="copy-sm">{move.workAddress ?? <span className="text-muted-foreground">{t("notSet")}</span>}</p>
          {move.workAddress && move.workLat === null && <p className="text-xs text-warning-700">{t("notLocated")}</p>}
          {rate && <p className="text-xs text-muted-foreground">{t("amountsIn", { currency: cur, rate })}</p>}
        </div>
        {move.notes && (
          <div className="space-y-2">
            <SectionHeader title={t("notes")} />
            <p className="copy-sm whitespace-pre-line text-muted-foreground">{move.notes}</p>
          </div>
        )}
      </section>
    </div>
  );
}
