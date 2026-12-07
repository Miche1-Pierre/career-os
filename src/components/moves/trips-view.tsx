"use client";

import { useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  ArrowDown,
  ArrowUp,
  BadgePercent,
  BusFront,
  CalendarClock,
  CarFront,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDot,
  ExternalLink,
  Footprints,
  Minus,
  MoreHorizontal,
  Pencil,
  Plane,
  Plus,
  Route,
  Ship,
  Sparkles,
  Ticket,
  Trash2,
  TrainFront,
  TramFront,
  Undo2,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Spinner } from "@/components/ui/spinner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DateInput, FormField, ListEditor, NumberInput, TimeInput } from "@/components/app/fields";
import { EmptyState } from "@/components/app/empty-state";
import { SectionHeader } from "@/components/app/sparkle";
import { useConfirm } from "@/components/app/confirm";
import { useAppData } from "@/components/app/app-data";
import { useChat } from "@/components/chat/chat-dock";
import { useAction } from "@/hooks/use-action";
import {
  addTripOptionAction,
  createTripAction,
  deleteTripAction,
  moveTripAction,
  removeTripCardAction,
  readTripTimetablesAction,
  removeTripOptionAction,
  researchTripAction,
  saveTripCardAction,
  updateTripAction,
  updateTripOptionAction,
} from "@/app/actions/moves";
import { formatDuration, parseDuration, TRIP_KINDS, TRIP_MODES, type TravelCard, type TripKind, type TripLeg, type TripMode, type TripOption } from "@/lib/trips";
import { formatISODate } from "@/lib/dates";
import { clock, defaultTimetableDate, hasTimetable, roadLegs, timetableOf, timetableSummary, type TripDeparture } from "@/lib/timetables";
import type { MoveView } from "@/server/services/moves";
import type { TripView } from "@/server/services/trips";
import { cn } from "@/lib/utils";
import { useMoney } from "./use-money";
import { TripMap } from "./trip-map";
import { TripTimetable, useTimetableNotices } from "./trip-timetable";

/** An official site to book on (the user's trusted « Transports » sources for the countries crossed). */
export interface BookingSite {
  id: string;
  name: string;
  url: string;
  domain: string;
  country: string;
  note: string | null;
}

export const MODE_ICON: Record<TripMode, React.ComponentType<{ className?: string }>> = {
  TRAIN: TrainFront,
  BUS: BusFront,
  CAR: CarFront,
  CARPOOL: Users,
  PLANE: Plane,
  FERRY: Ship,
  LOCAL: TramFront,
  WALK: Footprints,
  OTHER: CircleDot,
};

/** One colour per option, the same in the list and on the map. */
const OPTION_COLORS = ["#2563eb", "#ea580c", "#16a34a", "#9333ea", "#0891b2", "#db2777", "#ca8a04", "#475569", "#65a30d", "#dc2626", "#0d9488", "#7c3aed"];
const EXCLUDED_COLOR = "#a8a29e";
const colorOf = (options: TripOption[], id: string) => {
  const i = options.findIndex((o) => o.id === id);
  return options[i]?.status === "EXCLUDED" ? EXCLUDED_COLOR : OPTION_COLORS[i % OPTION_COLORS.length];
};

const STATUS_VARIANT = { IDEA: "outline", CHOSEN: "highlight", BOOKED: "success", EXCLUDED: "default" } as const;

const withScheme = (url: string) => {
  const u = url.trim();
  if (!u) return null;
  return /^https?:\/\//i.test(u) ? u : `https://${u}`;
};

/**
 * « Trajets » tab of a move: the trips (getting there, coming back, weekends home) and, for the one selected, every
 * way to make it side by side (map, durations, prices, changes, how often it runs, cheapest and fastest), each
 * option's legs with the official site that sells them, the discount cards worth having, and where to book.
 */
export function TripsView({
  move,
  trips,
  sites,
  initialTripId,
  onSelectTrip,
}: {
  move: MoveView;
  trips: TripView[];
  sites: Record<string, BookingSite[]>;
  initialTripId: string | null;
  onSelectTrip?: (id: string | null) => void;
}) {
  const t = useTranslations("moves.trips");
  const { dateLocale } = useAppData();
  const [selected, setSelected] = useState<string | null>(initialTripId);
  const [tripDialog, setTripDialog] = useState<{ trip: TripView | null } | null>(null);
  const trip = trips.find((x) => x.id === selected) ?? trips[0] ?? null;
  const select = (id: string | null) => {
    setSelected(id);
    onSelectTrip?.(id);
  };

  if (!trip) {
    return (
      <>
        <EmptyState icon={Route} title={t("emptyTitle")} description={t("emptyText", { city: move.city ?? move.title })}>
          <Button variant="highlight" onClick={() => setTripDialog({ trip: null })}>
            <Plus /> {t("addTrip")}
          </Button>
        </EmptyState>
        <TripDialog move={move} state={tripDialog} onClose={() => setTripDialog(null)} onSaved={select} />
      </>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label={t("tripsLabel")}>
        {trips.map((x) => {
          const on = x.id === trip.id;
          const when = x.date ? formatISODate(x.date, "dayMonth", dateLocale) : x.frequencyText;
          return (
            <button
              key={x.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => select(x.id)}
              className={cn("flex items-center gap-2 rounded-xl border px-3 py-1.5 text-left transition-colors", on ? "border-highlight-300 bg-highlight-50 text-highlight-700" : "border-border text-foreground hover:bg-hover")}
            >
              <span className="label-sm">{x.title}</span>
              {when && <span className={cn("copy-xs", on ? "text-highlight-600" : "text-muted-foreground")}>{when}</span>}
            </button>
          );
        })}
        <Button variant="add" size="sm" onClick={() => setTripDialog({ trip: null })}>
          <Plus /> {t("addTrip")}
        </Button>
      </div>

      <TripPanel key={trip.id} move={move} trip={trip} index={trips.indexOf(trip)} count={trips.length} sites={sites[trip.id] ?? []} onEdit={() => setTripDialog({ trip })} onDeleted={() => select(null)} />
      <TripDialog move={move} state={tripDialog} onClose={() => setTripDialog(null)} onSaved={select} />
    </div>
  );
}

function TripPanel({ move, trip, index, count, sites, onEdit, onDeleted }: { move: MoveView; trip: TripView; index: number; count: number; sites: BookingSite[]; onEdit: () => void; onDeleted: () => void }) {
  const t = useTranslations("moves.trips");
  const tc = useTranslations("common");
  const { dateLocale, today } = useAppData();
  const { run } = useAction();
  const reading = useAction();
  const notices = useTimetableNotices();
  const confirm = useConfirm();
  const chat = useChat();
  const [researching, setResearching] = useState(false);
  const [caveats, setCaveats] = useState<string[]>([]);
  const [hover, setHover] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [optionDialog, setOptionDialog] = useState<{ option: TripOption | null } | null>(null);
  const date = (iso: string) => formatISODate(iso, "medium", dateLocale);
  const options = trip.options;
  const live = options.filter((o) => o.status !== "EXCLUDED");
  const excluded = options.filter((o) => o.status === "EXCLUDED");
  const href = `/moves/${move.id}?tab=travel&trip=${trip.id}`;

  const research = () => {
    setResearching(true);
    run(() => researchTripAction(trip.id), {
      success: (d) =>
        [d.added ? t("found", { count: d.added }) : d.updated ? t("refreshed", { count: d.updated }) : t("nothingNew"), d.timetables ? t("timetable.withTimetables", { count: d.timetables }) : null].filter(Boolean).join(" "),
      onSuccess: (d) => {
        setResearching(false);
        setCaveats(d.caveats);
      },
      onError: () => setResearching(false),
    });
  };
  const ask = () => {
    chat.mention({ type: "trip", id: trip.id, label: trip.title, href });
    chat.prefill(t("askPrompt", { from: trip.origin, to: trip.destination }));
  };

  const when =
    trip.kind === "RECURRING"
      ? trip.frequencyText
      : [trip.date ? date(trip.date) : null, trip.returnDate && trip.kind !== "OUTBOUND" ? t("returnOn", { date: date(trip.returnDate) }) : null].filter(Boolean).join(" · ") || null;
  // « Horaires réels » for every option at once: the trip's day (or the next Friday for weekends home).
  const readableDay = defaultTimetableDate(trip, "OUT", today);
  const readable = options.some((o) => o.status !== "EXCLUDED" && (hasTimetable(o) || roadLegs(o).length > 0));
  const readAll = () =>
    reading.run(() => readTripTimetablesAction(trip.id, { direction: "OUT", date: readableDay ?? undefined }), {
      onSuccess: (d) => notices(d, readableDay, date),
    });
  const booked = options.find((o) => o.status === "BOOKED") ?? null;
  const chosen = booked ?? options.find((o) => o.status === "CHOSEN") ?? null;
  const researchButton = (
    <Button variant="highlight" onClick={research} disabled={researching}>
      {researching ? <Spinner /> : <Sparkles />} {options.length ? t("researchAgain") : t("research")}
    </Button>
  );

  return (
    <div className="space-y-6">
      <div className="surface flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge size="sm">{t(`kind.${trip.kind}`)}</Badge>
            {chosen && (
              <Badge size="sm" variant={STATUS_VARIANT[chosen.status]}>
                {chosen.status === "BOOKED" && <Check />}
                {chosen.status === "BOOKED" ? t("bookedChip", { option: chosen.title }) : t("chosenChip", { option: chosen.title })}
              </Badge>
            )}
          </div>
          <h2 className="heading-lg text-foreground">{trip.title}</h2>
          <p className="flex flex-wrap items-center gap-x-2 copy-sm text-muted-foreground">
            <span className="text-foreground">{t("route", { from: trip.origin, to: trip.destination })}</span>
            {when && <span>· {when}</span>}
          </p>
          {trip.notes && <p className="copy-sm whitespace-pre-line text-muted-foreground">{trip.notes}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {options.length > 0 && researchButton}
          <Button variant="outline" onClick={onEdit}>
            <Pencil /> {tc("edit")}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost-secondary" size="icon" aria-label={t("moreActions")}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={ask}>
                <Sparkles /> {t("askClaude")}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={index === 0} onClick={() => run(() => moveTripAction(trip.id, -1))}>
                <ArrowUp /> {t("moveLeft")}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={index === count - 1} onClick={() => run(() => moveTripAction(trip.id, 1))}>
                <ArrowDown /> {t("moveRight")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={async () => {
                  if (await confirm({ title: t("deleteTitle"), description: trip.title, confirmLabel: tc("delete"), destructive: true }))
                    run(() => deleteTripAction(trip.id), { success: t("deleted"), onSuccess: onDeleted });
                }}
              >
                <Trash2 /> {t("deleteTrip")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {researching && <p className="copy-sm text-muted-foreground">{t("researching")}</p>}
      {reading.pending && <p className="copy-sm text-muted-foreground">{t("timetable.reading")}</p>}

      {options.length === 0 ? (
        <EmptyState icon={Route} title={t("noOptionsTitle")} description={t("noOptionsText")}>
          <div className="flex flex-wrap justify-center gap-2">
            {researchButton}
            <Button variant="ghost" onClick={() => setOptionDialog({ option: null })}>
              <Plus /> {t("addOption")}
            </Button>
          </div>
        </EmptyState>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-start">
          <section className="min-w-0 space-y-3">
            <SectionHeader
              title={t("compare")}
              count={live.length}
              description={t("compareText")}
              action={
                readable && readableDay ? (
                  <Button variant="outline" size="xs" onClick={readAll} disabled={reading.pending} title={t("timetable.readAllHint", { date: date(readableDay) })}>
                    {reading.pending ? <Spinner /> : <CalendarClock />} {t("timetable.readAll")}
                  </Button>
                ) : undefined
              }
            />
            <div className="surface-list overflow-hidden">
              {[...live, ...excluded].map((o) => (
                <OptionRow
                  key={o.id}
                  trip={trip}
                  option={o}
                  color={colorOf(options, o.id)}
                  currency={move.currency}
                  open={open === o.id}
                  highlighted={hover === o.id}
                  onToggle={() => setOpen((x) => (x === o.id ? null : o.id))}
                  onHover={(on) => setHover(on ? o.id : null)}
                  onEdit={() => setOptionDialog({ option: o })}
                />
              ))}
            </div>
            <Button variant="add" size="sm" onClick={() => setOptionDialog({ option: null })}>
              <Plus /> {t("addOption")}
            </Button>
          </section>
          <div className="order-first lg:sticky lg:top-4 lg:order-last">
            <TripMap
              origin={{ name: trip.origin, lat: trip.originLat, lng: trip.originLng }}
              destination={{ name: trip.destination, lat: trip.destinationLat, lng: trip.destinationLng }}
              options={options.map((o) => ({ id: o.id, title: o.title, color: colorOf(options, o.id), status: o.status, legs: o.legs, track: o.track }))}
              active={hover ?? open}
              onActive={setHover}
              onSelect={(id) => setOpen(id)}
              className="h-64 lg:h-[26rem]"
            />
          </div>
        </div>
      )}

      {caveats.length > 0 && (
        <details open className="surface px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium text-foreground">{t("caveats")}</summary>
          <ul className="mt-2 space-y-1.5">
            {caveats.map((c) => (
              <li key={c} className="copy-sm text-muted-foreground">
                · {c}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <CardsSection trip={trip} currency={move.currency} />
        <WhereToBook trip={trip} sites={sites} />
      </div>

      <p className="text-xs text-faint">{trip.checkedAt ? t("disclaimerChecked", { date: date(trip.checkedAt) }) : t("disclaimer")}</p>
      <OptionDialog trip={trip} currency={move.currency} state={optionDialog} onClose={() => setOptionDialog(null)} onSaved={(id) => setOpen(id)} />
    </div>
  );
}

function OptionRow({
  trip,
  option: o,
  color,
  currency,
  open,
  highlighted,
  onToggle,
  onHover,
  onEdit,
}: {
  trip: TripView;
  option: TripOption;
  color: string;
  currency: string;
  open: boolean;
  highlighted: boolean;
  onToggle: () => void;
  onHover: (on: boolean) => void;
  onEdit: () => void;
}) {
  const t = useTranslations("moves.trips");
  const locale = useLocale();
  const { money } = useMoney();
  const totals = trip.comparison.totals[o.id];
  const versus = trip.comparison.versusFastest[o.id];
  const cur = totals?.currency ?? currency;
  const price =
    totals?.priceMin === null || totals?.priceMin === undefined
      ? null
      : totals.priceMax !== null && totals.priceMax !== totals.priceMin
        ? t("priceRange", { min: money(totals.priceMin, cur), max: money(totals.priceMax, cur) })
        : money(totals.priceMin, cur);
  const duration = formatDuration(totals?.durationMin ?? null, locale);
  const modes = o.legs.filter((l, i, all) => l.mode !== "WALK" || all.length === 1);
  const diff = versus
    ? [
        versus.price !== null && versus.price < 0 ? t("cheaperBy", { amount: money(-versus.price, cur) }) : versus.price !== null && versus.price > 0 ? t("dearerBy", { amount: money(versus.price, cur) }) : null,
        versus.duration !== null && versus.duration > 0 ? t("longerBy", { duration: formatDuration(versus.duration, locale)! }) : null,
      ]
        .filter(Boolean)
        .join(", ")
    : null;
  const excluded = o.status === "EXCLUDED";
  const { dateLocale } = useAppData();
  const day = timetableOf(o, "OUT");
  const daySummary = day ? timetableSummary(day) : null;

  return (
    <div className={cn("border-separator border-b last:border-b-0", highlighted && "bg-hover")} onMouseEnter={() => onHover(true)} onMouseLeave={() => onHover(false)}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-start gap-3 px-3 py-3 text-left hover:bg-hover">
        <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: color }} />
        <span className="min-w-0 flex-1 space-y-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className={cn("label-sm", excluded ? "text-muted-foreground line-through" : "text-foreground")}>{o.title}</span>
            {trip.comparison.cheapestId === o.id && (
              <Badge size="sm" variant="success">
                {t("cheapest")}
              </Badge>
            )}
            {trip.comparison.fastestId === o.id && (
              <Badge size="sm" variant="info">
                {t("fastest")}
              </Badge>
            )}
            {o.status !== "IDEA" && (
              <Badge size="sm" variant={STATUS_VARIANT[o.status]}>
                {o.status === "BOOKED" && <Check />}
                {t(`status.${o.status}`)}
              </Badge>
            )}
          </span>
          {modes.length > 0 && (
            <span className="flex flex-wrap items-center gap-1 text-muted-foreground">
              {modes.map((l, i) => {
                const Icon = MODE_ICON[l.mode];
                return (
                  <span key={l.id} className="inline-flex items-center gap-1">
                    {i > 0 && <ChevronRight className="size-3 text-faint" />}
                    <Icon className="size-3.5" />
                    <span className="copy-xs">{l.operator ?? t(`mode.${l.mode}`)}</span>
                  </span>
                );
              })}
            </span>
          )}
          <span className="flex flex-wrap gap-x-3 gap-y-0.5 copy-xs text-muted-foreground">
            {duration && <span className="text-foreground tabular-nums">{duration}</span>}
            {totals?.changes !== null && totals?.changes !== undefined && <span>{totals.changes === 0 ? t("direct") : t("changes", { count: totals.changes })}</span>}
            {daySummary ? (
              <span className="inline-flex items-center gap-1 text-foreground">
                <CalendarClock className="size-3 text-muted-foreground" />
                {daySummary.count === 1
                  ? t("timetable.rowOne", { date: formatISODate(day!.date, "dayMonth", dateLocale), first: daySummary.first })
                  : t("timetable.rowSummary", { count: daySummary.count, date: formatISODate(day!.date, "dayMonth", dateLocale), first: daySummary.first, last: daySummary.last })}
              </span>
            ) : (
              o.frequency && <span>{o.frequency}</span>
            )}
            {day?.status === "NOT_PUBLISHED" && <span>{t("timetable.rowNotPublished", { date: formatISODate(day.date, "dayMonth", dateLocale) })}</span>}
            {excluded && o.excludedReason && <span>{t("excludedBecause", { reason: o.excludedReason })}</span>}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className={cn("block heading-sm tabular-nums", excluded ? "text-muted-foreground" : "text-foreground")}>{price ?? "–"}</span>
          {diff && !excluded && <span className="block copy-xs text-muted-foreground">{diff}</span>}
        </span>
        <ChevronDown className={cn("mt-1 size-4 shrink-0 text-faint transition-transform", open && "rotate-180")} />
      </button>
      {open && <OptionDetail trip={trip} option={o} currency={cur} onEdit={onEdit} />}
    </div>
  );
}

function OptionDetail({ trip, option: o, currency, onEdit }: { trip: TripView; option: TripOption; currency: string; onEdit: () => void }) {
  const t = useTranslations("moves.trips");
  const tc = useTranslations("common");
  const { dateLocale } = useAppData();
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [dialog, setDialog] = useState<"BOOKED" | "EXCLUDED" | null>(null);
  const [prefill, setPrefill] = useState<{ date: string; time: string; note: string } | null>(null);
  const bookTrain = (d: TripDeparture) => {
    setPrefill({ date: d.departure.slice(0, 10), time: clock(d.departure), note: d.legs.map((l) => l.name).filter(Boolean).join(" + ") });
    setDialog("BOOKED");
  };
  const [notes, setNotes] = useState(o.notes ?? "");
  const [notesFor, setNotesFor] = useState(o.notes);
  if (notesFor !== o.notes) {
    setNotesFor(o.notes);
    setNotes(o.notes ?? "");
  }
  const date = (iso: string) => formatISODate(iso, "medium", dateLocale);
  const setStatus = (status: TripOption["status"]) =>
    run(() => updateTripOptionAction(trip.id, o.id, { status }), { success: status === "CHOSEN" ? t("chosenToast", { title: o.title }) : t("updated") });
  const b = o.booking;

  return (
    <div className={cn("space-y-4 px-3 pb-4 pl-[2.375rem]", pending && "opacity-60")}>
      {o.summary && <p className="copy-sm text-muted-foreground">{o.summary}</p>}

      {o.status === "BOOKED" && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-emerald-50 px-3 py-2 copy-xs text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
          <Ticket className="size-3.5" />
          <span className="font-medium">{t("bookedTitle")}</span>
          {b?.reference && <span>{t("reference", { reference: b.reference })}</span>}
          {b?.date && <span>{b.time ? t("departureAt", { date: date(b.date), time: b.time }) : date(b.date)}</span>}
          {b?.note && <span>{b.note}</span>}
        </div>
      )}
      {o.status === "EXCLUDED" && o.excludedReason && <p className="copy-xs text-muted-foreground">{t("excludedBecause", { reason: o.excludedReason })}</p>}

      {o.legs.length > 0 && (
        <ol>
          {o.legs.map((l, i) => (
            <LegItem key={l.id} leg={l} last={i === o.legs.length - 1} currency={currency} />
          ))}
        </ol>
      )}

      {hasTimetable(o) && <TripTimetable trip={trip} option={o} onBook={bookTrain} />}
      {o.legs.some((l) => l.road) && (
        // Attribution asked by OpenStreetMap / FOSSGIS for the roads, with a way to report a map error.
        <p className="flex flex-wrap gap-x-3 gap-y-0.5 copy-xs text-faint">
          {(
            [
              ["timetable.creditsRoad", "https://www.openstreetmap.org/copyright"],
              ["timetable.creditsFix", "https://www.openstreetmap.org/fixthemap"],
            ] as const
          ).map(([key, href]) => (
            <span key={key}>
              {t.rich(key, {
                link: (chunks) => (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-foreground">
                    {chunks}
                  </a>
                ),
              })}
            </span>
          ))}
        </p>
      )}

      {(o.pros.length > 0 || o.cons.length > 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {o.pros.length > 0 && (
            <ul className="space-y-1">
              {o.pros.map((p) => (
                <li key={p} className="flex items-start gap-1.5 copy-xs text-foreground">
                  <Plus className="mt-0.5 size-3 shrink-0 text-emerald-600" />
                  {p}
                </li>
              ))}
            </ul>
          )}
          {o.cons.length > 0 && (
            <ul className="space-y-1">
              {o.cons.map((p) => (
                <li key={p} className="flex items-start gap-1.5 copy-xs text-foreground">
                  <Minus className="mt-0.5 size-3 shrink-0 text-warning-600" />
                  {p}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {(o.sources.length > 0 || o.checkedAt) && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 copy-xs text-muted-foreground">
          {o.sources.length > 0 && <span>{t("sources")}</span>}
          {o.sources.map((s) => (
            <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-highlight-600 hover:underline">
              {s.label}
              <ExternalLink className="size-3" />
            </a>
          ))}
          {o.checkedAt && <span>· {t("checkedOn", { date: date(o.checkedAt) })}</span>}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {o.status !== "CHOSEN" && o.status !== "BOOKED" && (
          <Button variant="outline" size="xs" onClick={() => setStatus("CHOSEN")}>
            <Check /> {t("choose")}
          </Button>
        )}
        {o.status !== "BOOKED" && (
          <Button
            variant="outline"
            size="xs"
            onClick={() => {
              setPrefill(null);
              setDialog("BOOKED");
            }}
          >
            <Ticket /> {t("markBooked")}
          </Button>
        )}
        {o.status === "BOOKED" && (
          <Button
            variant="outline"
            size="xs"
            onClick={() => {
              setPrefill(null);
              setDialog("BOOKED");
            }}
          >
            <Pencil /> {t("editBooking")}
          </Button>
        )}
        {o.status !== "EXCLUDED" && (
          <Button variant="ghost-secondary" size="xs" onClick={() => setDialog("EXCLUDED")}>
            <X /> {t("exclude")}
          </Button>
        )}
        {o.status !== "IDEA" && (
          <Button variant="ghost-secondary" size="xs" onClick={() => setStatus("IDEA")}>
            <Undo2 /> {t("backToCompare")}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost-secondary" size="icon-xs" aria-label={t("optionMore")}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onClick={onEdit}>
              <Pencil /> {t("editOption")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onClick={async () => {
                if (await confirm({ title: t("removeOptionTitle"), description: o.title, confirmLabel: tc("delete"), destructive: true }))
                  run(() => removeTripOptionAction(trip.id, o.id), { success: t("optionRemoved") });
              }}
            >
              <Trash2 /> {t("removeOption")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        onBlur={() => notes !== (o.notes ?? "") && run(() => updateTripOptionAction(trip.id, o.id, { notes: notes || null }), { success: t("notesSaved") })}
        rows={2}
        placeholder={t("notesPlaceholder")}
        className="min-h-14"
      />
      <StatusDialog key={`${dialog}-${prefill?.date}-${prefill?.time}`} trip={trip} option={o} kind={dialog} prefill={prefill} onClose={() => setDialog(null)} />
    </div>
  );
}

function LegItem({ leg: l, last, currency }: { leg: TripLeg; last: boolean; currency: string }) {
  const t = useTranslations("moves.trips");
  const locale = useLocale();
  const { money } = useMoney();
  const Icon = MODE_ICON[l.mode];
  const cur = l.currency ?? currency;
  const price = l.priceMin === null ? null : l.priceMax !== null && l.priceMax !== l.priceMin ? t("priceRange", { min: money(l.priceMin, cur), max: money(l.priceMax, cur) }) : money(l.priceMin, cur);
  const facts = [[l.operator, l.line].filter(Boolean).join(" · ") || t(`mode.${l.mode}`), formatDuration(l.durationMin, locale), price ? (l.priceNote ? `${price} (${l.priceNote})` : price) : null, l.frequency].filter(Boolean);
  return (
    <li className="relative flex gap-3 pb-4 last:pb-0">
      {!last && <span aria-hidden className="absolute top-8 bottom-1 left-[13.5px] w-px bg-border" />}
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted-background text-muted-foreground">
        <Icon className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="text-sm font-medium text-foreground">{t("route", { from: l.from, to: l.to })}</p>
        <p className="copy-xs text-muted-foreground">{facts.join(" · ")}</p>
        {l.road && <p className="copy-xs text-muted-foreground">{t("timetable.byRoad", { duration: formatDuration(l.road.durationMin, locale)!, km: l.road.distanceKm })}</p>}
        {l.notes && <p className="copy-xs text-muted-foreground">{l.notes}</p>}
        {l.bookingUrl ? (
          <Button variant="link" size="xs" className="h-auto px-0" asChild>
            <a href={l.bookingUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink /> {t("bookOn", { site: l.bookingSite ?? new URL(l.bookingUrl).hostname.replace(/^www\./, "") })}
            </a>
          </Button>
        ) : (
          l.bookingSite && <p className="copy-xs text-muted-foreground">{t("soldBy", { site: l.bookingSite })}</p>
        )}
      </div>
    </li>
  );
}

/** « J'ai réservé » (reference, day and time of departure) or « Écarter » (why). */
function StatusDialog({
  trip,
  option,
  kind,
  prefill,
  onClose,
}: {
  trip: TripView;
  option: TripOption;
  kind: "BOOKED" | "EXCLUDED" | null;
  /** « J'ai réservé ce train » from a departure of the timetable: its day, time and trains. */
  prefill?: { date: string; time: string; note: string } | null;
  onClose: () => void;
}) {
  const t = useTranslations("moves.trips");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const [reference, setReference] = useState(option.booking?.reference ?? "");
  const [day, setDay] = useState<string | null>(prefill?.date ?? option.booking?.date ?? trip.date ?? null);
  const [time, setTime] = useState<string | null>(prefill?.time ?? option.booking?.time ?? null);
  const [note, setNote] = useState(prefill?.note ?? option.booking?.note ?? "");
  const [reason, setReason] = useState(option.excludedReason ?? "");
  const save = () => {
    if (kind === "BOOKED")
      run(() => updateTripOptionAction(trip.id, option.id, { status: "BOOKED", booking: { reference: reference.trim() || null, date: day, time, note: note.trim() || null } }), { success: t("bookedToast", { title: option.title }), onSuccess: onClose });
    else run(() => updateTripOptionAction(trip.id, option.id, { status: "EXCLUDED", excludedReason: reason.trim() || null }), { success: t("excludedToast", { title: option.title }), onSuccess: onClose });
  };
  return (
    <Dialog open={!!kind} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{kind === "EXCLUDED" ? t("excludeTitle", { title: option.title }) : t("bookedDialogTitle", { title: option.title })}</DialogTitle>
        </DialogHeader>
        {kind === "EXCLUDED" ? (
          <FormField label={t("form.reason")} htmlFor="trip-exclude-reason">
            <Input id="trip-exclude-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("form.reasonPlaceholder")} autoFocus />
          </FormField>
        ) : (
          <div className="grid gap-3">
            <FormField label={t("form.reference")} htmlFor="trip-booking-ref" hint={t("form.referenceHint")}>
              <Input id="trip-booking-ref" value={reference} onChange={(e) => setReference(e.target.value)} autoFocus />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label={t("form.departureDay")}>
                <DateInput value={day} onChange={setDay} />
              </FormField>
              <FormField label={t("form.departureTime")}>
                <TimeInput value={time} onChange={setTime} />
              </FormField>
            </div>
            <FormField label={t("form.bookingNote")} htmlFor="trip-booking-note">
              <Input id="trip-booking-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("form.bookingNotePlaceholder")} />
            </FormField>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button variant="highlight" disabled={pending} onClick={save}>
            {kind === "EXCLUDED" ? t("exclude") : t("form.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Cards and where to book
// ---------------------------------------------------------------------------

function CardsSection({ trip, currency }: { trip: TripView; currency: string }) {
  const t = useTranslations("moves.trips");
  const tc = useTranslations("common");
  const { money } = useMoney();
  const { run } = useAction();
  const confirm = useConfirm();
  const [dialog, setDialog] = useState<{ card: TravelCard | null } | null>(null);
  return (
    <section className="min-w-0 space-y-3">
      <SectionHeader
        title={t("cards.title")}
        count={trip.cards.length}
        description={t("cards.description")}
        action={
          <Button variant="add" size="sm" onClick={() => setDialog({ card: null })}>
            <Plus /> {t("cards.add")}
          </Button>
        }
      />
      {trip.cards.length ? (
        <div className="surface-list overflow-hidden">
          {trip.cards.map((c) => (
            <div key={c.id} className="flex items-start gap-3 border-b border-separator px-3 py-3 last:border-b-0">
              <BadgePercent className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="label-sm text-foreground">{c.name}</span>
                  {c.owned && (
                    <Badge size="sm" variant="success">
                      <Check /> {t("cards.owned")}
                    </Badge>
                  )}
                </div>
                <p className="copy-xs text-muted-foreground">{[c.operator, c.price !== null ? money(c.price, c.currency ?? currency) : null, c.validity].filter(Boolean).join(" · ")}</p>
                {c.benefit && <p className="copy-xs text-foreground">{c.benefit}</p>}
                {c.eligibility && <p className="copy-xs text-muted-foreground">{t("cards.forWho", { who: c.eligibility })}</p>}
                {c.note && <p className="copy-xs text-muted-foreground">{c.note}</p>}
                {c.url && (
                  <a href={c.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 copy-xs text-highlight-600 hover:underline">
                    {t("cards.open")} <ExternalLink className="size-3" />
                  </a>
                )}
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost-secondary" size="icon-xs" aria-label={t("cards.more")}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => run(() => saveTripCardAction(trip.id, { id: c.id, name: c.name, owned: !c.owned }), { success: c.owned ? t("cards.notOwnedToast") : t("cards.ownedToast") })}>
                    <Check /> {c.owned ? t("cards.markNotOwned") : t("cards.markOwned")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setDialog({ card: c })}>
                    <Pencil /> {t("cards.edit")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={async () => {
                      if (await confirm({ title: t("cards.removeTitle"), description: c.name, confirmLabel: tc("delete"), destructive: true })) run(() => removeTripCardAction(trip.id, c.id), { success: t("cards.removed") });
                    }}
                  >
                    <Trash2 /> {t("cards.remove")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ))}
        </div>
      ) : (
        <p className="copy-sm text-muted-foreground">{t("cards.empty")}</p>
      )}
      <CardDialog trip={trip} currency={currency} state={dialog} onClose={() => setDialog(null)} />
    </section>
  );
}

function WhereToBook({ trip, sites }: { trip: TripView; sites: BookingSite[] }) {
  const t = useTranslations("moves.trips");
  return (
    <section className="min-w-0 space-y-3">
      <SectionHeader
        title={t("where.title")}
        description={t("where.description")}
        action={
          <Button variant="ghost-secondary" size="sm" asChild>
            <Link href={`/sources?country=${trip.countries[0] ?? "FR"}`}>{t("where.manage")}</Link>
          </Button>
        }
      />
      {sites.length ? (
        <div className="surface-list overflow-hidden">
          {sites.map((s) => (
            <a key={s.id} href={s.url} target="_blank" rel="noopener noreferrer" className="flex items-start gap-3 border-b border-separator px-3 py-3 last:border-b-0 hover:bg-hover">
              <span className="mt-0.5 w-7 shrink-0 text-center label-xs text-muted-foreground">{s.country}</span>
              <span className="min-w-0 flex-1">
                <span className="block label-sm text-foreground">{s.name}</span>
                {s.note && <span className="block copy-xs text-muted-foreground">{s.note}</span>}
                <span className="block copy-xs text-faint">{s.domain}</span>
              </span>
              <ExternalLink className="mt-0.5 size-3.5 shrink-0 text-faint" />
            </a>
          ))}
        </div>
      ) : (
        <p className="copy-sm text-muted-foreground">{t("where.empty")}</p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Editors
// ---------------------------------------------------------------------------

interface TripDraft {
  title: string;
  kind: TripKind;
  origin: string;
  destination: string;
  date: string | null;
  returnDate: string | null;
  frequencyText: string;
  notes: string;
}

/** Adds a trip, or changes one: where from, where to, which day (or how often). */
function TripDialog({ move, state, onClose, onSaved }: { move: MoveView; state: { trip: TripView | null } | null; onClose: () => void; onSaved: (id: string) => void }) {
  const t = useTranslations("moves.trips");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const draftOf = (trip: TripView | null): TripDraft => ({
    title: trip?.title ?? t("kind.OUTBOUND"),
    kind: trip?.kind ?? "OUTBOUND",
    origin: trip?.origin ?? "",
    destination: trip?.destination ?? move.city ?? "",
    date: trip?.date ?? (move.arrivalDate && !trip ? move.arrivalDate : null),
    returnDate: trip?.returnDate ?? null,
    frequencyText: trip?.frequencyText ?? "",
    notes: trip?.notes ?? "",
  });
  const [draft, setDraft] = useState<TripDraft>(() => draftOf(state?.trip ?? null));
  const [draftFor, setDraftFor] = useState(state);
  if (draftFor !== state) {
    setDraftFor(state);
    setDraft(draftOf(state?.trip ?? null));
  }
  const editing = state?.trip ?? null;
  const set = <K extends keyof TripDraft>(key: K, value: TripDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const valid = draft.title.trim() && draft.origin.trim() && draft.destination.trim();
  const save = () => {
    const values = {
      title: draft.title.trim(),
      kind: draft.kind,
      origin: draft.origin.trim(),
      destination: draft.destination.trim(),
      date: draft.kind === "RECURRING" ? null : draft.date,
      returnDate: draft.kind === "ROUND_TRIP" || draft.kind === "OTHER" ? draft.returnDate : null,
      frequencyText: draft.kind === "RECURRING" ? draft.frequencyText.trim() || null : null,
      notes: draft.notes.trim() || null,
    };
    if (editing) run(() => updateTripAction(editing.id, values), { success: t("saved"), onSuccess: onClose });
    else
      run(() => createTripAction(move.id, values), {
        success: t("created"),
        onSuccess: (d) => {
          onClose();
          onSaved(d.id);
        },
      });
  };
  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? t("form.editTrip") : t("form.addTrip")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-[minmax(0,1fr)_11rem] gap-3">
            <FormField label={t("form.title")} htmlFor="trip-title" required>
              <Input id="trip-title" value={draft.title} onChange={(e) => set("title", e.target.value)} placeholder={t("form.titlePlaceholder")} autoFocus />
            </FormField>
            <FormField label={t("form.kind")}>
              <Select
                value={draft.kind}
                onValueChange={(v) => {
                  const kind = v as TripKind;
                  setDraft((d) => ({ ...d, kind, title: !editing && TRIP_KINDS.some((k) => t(`kind.${k}`) === d.title) ? t(`kind.${kind}`) : d.title }));
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TRIP_KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {t(`kind.${k}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={t("form.origin")} htmlFor="trip-origin" required>
              <Input id="trip-origin" value={draft.origin} onChange={(e) => set("origin", e.target.value)} placeholder={t("form.originPlaceholder")} />
            </FormField>
            <FormField label={t("form.destination")} htmlFor="trip-destination" required>
              <Input id="trip-destination" value={draft.destination} onChange={(e) => set("destination", e.target.value)} />
            </FormField>
          </div>
          {draft.kind === "RECURRING" ? (
            <FormField label={t("form.frequency")} htmlFor="trip-frequency">
              <Input id="trip-frequency" value={draft.frequencyText} onChange={(e) => set("frequencyText", e.target.value)} placeholder={t("form.frequencyPlaceholder")} />
            </FormField>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <FormField label={draft.kind === "ROUND_TRIP" ? t("form.outboundDay") : t("form.day")}>
                <DateInput value={draft.date} onChange={(v) => set("date", v)} />
              </FormField>
              {(draft.kind === "ROUND_TRIP" || draft.kind === "OTHER") && (
                <FormField label={t("form.returnDay")}>
                  <DateInput value={draft.returnDate} onChange={(v) => set("returnDate", v)} />
                </FormField>
              )}
            </div>
          )}
          <FormField label={t("form.notes")} htmlFor="trip-notes">
            <Textarea id="trip-notes" value={draft.notes} onChange={(e) => set("notes", e.target.value)} rows={2} placeholder={t("form.notesPlaceholder")} />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button variant="highlight" disabled={!valid || pending} onClick={save}>
            {t("form.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface LegDraft {
  id?: string;
  mode: TripMode;
  from: string;
  to: string;
  operator: string;
  duration: string;
  priceMin: number | null;
  priceMax: number | null;
  bookingSite: string;
  bookingUrl: string;
  fromLat?: number | null;
  fromLng?: number | null;
  toLat?: number | null;
  toLng?: number | null;
  fromCountry?: string | null;
  toCountry?: string | null;
  line?: string | null;
  priceNote?: string | null;
  frequency?: string | null;
  notes?: string | null;
}

interface OptionDraft {
  title: string;
  summary: string;
  legs: LegDraft[];
  duration: string;
  priceMin: number | null;
  priceMax: number | null;
  changes: number | null;
  frequency: string;
  pros: string[];
  cons: string[];
}

/** Adds an option by hand, or changes one: its legs (how, from where to where, who sells it), totals, pros and cons. */
function OptionDialog({ trip, currency, state, onClose, onSaved }: { trip: TripView; currency: string; state: { option: TripOption | null } | null; onClose: () => void; onSaved: (id: string) => void }) {
  const t = useTranslations("moves.trips");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { run, pending } = useAction();
  const legDraft = (l: TripLeg | null): LegDraft =>
    l
      ? { ...l, operator: l.operator ?? "", duration: formatDuration(l.durationMin, locale) ?? "", bookingSite: l.bookingSite ?? "", bookingUrl: l.bookingUrl ?? "" }
      : { mode: "TRAIN", from: "", to: "", operator: "", duration: "", priceMin: null, priceMax: null, bookingSite: "", bookingUrl: "" };
  const draftOf = (o: TripOption | null): OptionDraft => ({
    title: o?.title ?? "",
    summary: o?.summary ?? "",
    legs: o?.legs.length ? o.legs.map(legDraft) : [{ ...legDraft(null), from: trip.origin, to: trip.destination }],
    duration: formatDuration(o?.durationMin ?? null, locale) ?? "",
    priceMin: o?.priceMin ?? null,
    priceMax: o?.priceMax ?? null,
    changes: o?.changes ?? null,
    frequency: o?.frequency ?? "",
    pros: o?.pros ?? [],
    cons: o?.cons ?? [],
  });
  const [draft, setDraft] = useState<OptionDraft>(() => draftOf(state?.option ?? null));
  const [draftFor, setDraftFor] = useState(state);
  if (draftFor !== state) {
    setDraftFor(state);
    setDraft(draftOf(state?.option ?? null));
  }
  const editing = state?.option ?? null;
  const set = <K extends keyof OptionDraft>(key: K, value: OptionDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setLeg = (i: number, patch: Partial<LegDraft>) => setDraft((d) => ({ ...d, legs: d.legs.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const legs = draft.legs.filter((l) => l.from.trim() && l.to.trim());
  const valid = draft.title.trim().length > 0;
  const save = () => {
    const values = {
      title: draft.title.trim(),
      summary: draft.summary.trim() || null,
      legs: legs.map((l) => {
        const before = editing?.legs.find((x) => x.id === l.id);
        const sameFrom = !!before && before.from === l.from.trim();
        const sameTo = !!before && before.to === l.to.trim();
        return {
        ...(l.id ? { id: l.id } : {}),
        mode: l.mode,
        from: l.from.trim(),
        to: l.to.trim(),
        fromLat: sameFrom ? before.fromLat : null,
        fromLng: sameFrom ? before.fromLng : null,
        toLat: sameTo ? before.toLat : null,
        toLng: sameTo ? before.toLng : null,
        fromCountry: sameFrom ? before.fromCountry : null,
        toCountry: sameTo ? before.toCountry : null,
        line: l.line ?? null,
        priceNote: l.priceNote ?? null,
        frequency: l.frequency ?? null,
        notes: l.notes ?? null,
        operator: l.operator.trim() || null,
        durationMin: parseDuration(l.duration),
        priceMin: l.priceMin === null ? null : Math.max(0, Math.round(l.priceMin)),
        priceMax: l.priceMax === null ? null : Math.max(0, Math.round(l.priceMax)),
        currency: l.priceMin !== null ? currency : null,
        bookingSite: l.bookingSite.trim() || null,
        bookingUrl: withScheme(l.bookingUrl),
        };
      }),
      durationMin: parseDuration(draft.duration),
      priceMin: draft.priceMin === null ? null : Math.max(0, Math.round(draft.priceMin)),
      priceMax: draft.priceMax === null ? null : Math.max(0, Math.round(draft.priceMax)),
      currency: draft.priceMin !== null ? currency : null,
      changes: draft.changes === null ? null : Math.max(0, Math.min(10, Math.round(draft.changes))),
      frequency: draft.frequency.trim() || null,
      pros: draft.pros.slice(0, 6),
      cons: draft.cons.slice(0, 6),
    };
    if (editing) run(() => updateTripOptionAction(trip.id, editing.id, values), { success: t("updated"), onSuccess: onClose });
    else
      run(() => addTripOptionAction(trip.id, values), {
        success: t("optionAdded"),
        onSuccess: (d) => {
          onClose();
          onSaved(d.id);
        },
      });
  };
  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? t("form.editOption") : t("form.addOption")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <FormField label={t("form.optionTitle")} htmlFor="trip-option-title" required>
            <Input id="trip-option-title" value={draft.title} onChange={(e) => set("title", e.target.value)} placeholder={t("form.optionTitlePlaceholder")} autoFocus />
          </FormField>
          <FormField label={t("form.summary")} htmlFor="trip-option-summary">
            <Textarea id="trip-option-summary" value={draft.summary} onChange={(e) => set("summary", e.target.value)} rows={2} />
          </FormField>

          <div className="space-y-2">
            <p className="label-xs text-muted-foreground">{t("form.legs")}</p>
            {draft.legs.map((l, i) => (
              <div key={l.id ?? `new-${i}`} className="surface space-y-2 p-3">
                <div className="grid grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
                  <FormField label={t("form.mode")}>
                    <Select value={l.mode} onValueChange={(v) => setLeg(i, { mode: v as TripMode })}>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {TRIP_MODES.map((m) => (
                          <SelectItem key={m} value={m}>
                            {t(`mode.${m}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                  <FormField label={t("form.from")}>
                    <Input value={l.from} onChange={(e) => setLeg(i, { from: e.target.value })} />
                  </FormField>
                  <FormField label={t("form.to")}>
                    <Input value={l.to} onChange={(e) => setLeg(i, { to: e.target.value })} />
                  </FormField>
                  <Button variant="ghost-secondary" size="icon" aria-label={t("form.removeLeg")} disabled={draft.legs.length === 1} onClick={() => set("legs", draft.legs.filter((_, j) => j !== i))}>
                    <Trash2 />
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <FormField label={t("form.operator")}>
                    <Input value={l.operator} onChange={(e) => setLeg(i, { operator: e.target.value })} placeholder={t("form.operatorPlaceholder")} />
                  </FormField>
                  <FormField label={t("form.duration")}>
                    <Input value={l.duration} onChange={(e) => setLeg(i, { duration: e.target.value })} placeholder="2 h 30" />
                  </FormField>
                  <FormField label={`${t("form.priceFrom")} (${currency})`}>
                    <NumberInput value={l.priceMin} onChange={(v) => setLeg(i, { priceMin: v })} />
                  </FormField>
                  <FormField label={`${t("form.priceTo")} (${currency})`}>
                    <NumberInput value={l.priceMax} onChange={(v) => setLeg(i, { priceMax: v })} />
                  </FormField>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <FormField label={t("form.bookingSite")}>
                    <Input value={l.bookingSite} onChange={(e) => setLeg(i, { bookingSite: e.target.value })} placeholder={t("form.bookingSitePlaceholder")} />
                  </FormField>
                  <FormField label={t("form.bookingUrl")}>
                    <Input value={l.bookingUrl} onChange={(e) => setLeg(i, { bookingUrl: e.target.value })} placeholder="https://" />
                  </FormField>
                </div>
              </div>
            ))}
            <Button variant="add" size="sm" onClick={() => set("legs", [...draft.legs, { ...legDraft(null), from: draft.legs.at(-1)?.to ?? "", to: trip.destination }])}>
              <Plus /> {t("form.addLeg")}
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <FormField label={t("form.totalDuration")} hint={t("form.totalHint")}>
              <Input value={draft.duration} onChange={(e) => set("duration", e.target.value)} placeholder="4 h 50" />
            </FormField>
            <FormField label={`${t("form.priceFrom")} (${currency})`}>
              <NumberInput value={draft.priceMin} onChange={(v) => set("priceMin", v)} />
            </FormField>
            <FormField label={`${t("form.priceTo")} (${currency})`}>
              <NumberInput value={draft.priceMax} onChange={(v) => set("priceMax", v)} />
            </FormField>
            <FormField label={t("form.changes")}>
              <NumberInput value={draft.changes} onChange={(v) => set("changes", v)} />
            </FormField>
          </div>
          <FormField label={t("form.frequencyOption")} htmlFor="trip-option-frequency">
            <Input id="trip-option-frequency" value={draft.frequency} onChange={(e) => set("frequency", e.target.value)} placeholder={t("form.frequencyOptionPlaceholder")} />
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label={t("form.pros")}>
              <ListEditor value={draft.pros} onChange={(v) => set("pros", v)} rows={3} />
            </FormField>
            <FormField label={t("form.cons")}>
              <ListEditor value={draft.cons} onChange={(v) => set("cons", v)} rows={3} />
            </FormField>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button variant="highlight" disabled={!valid || pending} onClick={save}>
            {t("form.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface CardDraft {
  name: string;
  operator: string;
  price: number | null;
  validity: string;
  benefit: string;
  eligibility: string;
  url: string;
  owned: boolean;
  note: string;
}

/** Adds a discount card or subscription, or changes one. */
function CardDialog({ trip, currency, state, onClose }: { trip: TripView; currency: string; state: { card: TravelCard | null } | null; onClose: () => void }) {
  const t = useTranslations("moves.trips");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const draftOf = (c: TravelCard | null): CardDraft => ({
    name: c?.name ?? "",
    operator: c?.operator ?? "",
    price: c?.price ?? null,
    validity: c?.validity ?? "",
    benefit: c?.benefit ?? "",
    eligibility: c?.eligibility ?? "",
    url: c?.url ?? "",
    owned: c?.owned ?? false,
    note: c?.note ?? "",
  });
  const [draft, setDraft] = useState<CardDraft>(() => draftOf(state?.card ?? null));
  const [draftFor, setDraftFor] = useState(state);
  if (draftFor !== state) {
    setDraftFor(state);
    setDraft(draftOf(state?.card ?? null));
  }
  const editing = state?.card ?? null;
  const set = <K extends keyof CardDraft>(key: K, value: CardDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const save = () =>
    run(
      () =>
        saveTripCardAction(trip.id, {
          ...(editing ? { id: editing.id } : {}),
          name: draft.name.trim(),
          operator: draft.operator.trim() || null,
          price: draft.price === null ? null : Math.max(0, Math.round(draft.price)),
          currency: draft.price !== null ? (editing?.currency ?? currency) : null,
          validity: draft.validity.trim() || null,
          benefit: draft.benefit.trim() || null,
          eligibility: draft.eligibility.trim() || null,
          url: withScheme(draft.url),
          owned: draft.owned,
          note: draft.note.trim() || null,
        }),
      { success: t("cards.saved"), onSuccess: onClose },
    );
  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? t("cards.edit") : t("cards.add")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <FormField label={t("cards.name")} htmlFor="trip-card-name" required>
              <Input id="trip-card-name" value={draft.name} onChange={(e) => set("name", e.target.value)} placeholder={t("cards.namePlaceholder")} autoFocus />
            </FormField>
            <FormField label={t("form.operator")} htmlFor="trip-card-operator">
              <Input id="trip-card-operator" value={draft.operator} onChange={(e) => set("operator", e.target.value)} />
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={`${t("cards.price")} (${currency})`}>
              <NumberInput value={draft.price} onChange={(v) => set("price", v)} />
            </FormField>
            <FormField label={t("cards.validity")} htmlFor="trip-card-validity">
              <Input id="trip-card-validity" value={draft.validity} onChange={(e) => set("validity", e.target.value)} placeholder={t("cards.validityPlaceholder")} />
            </FormField>
          </div>
          <FormField label={t("cards.benefit")} htmlFor="trip-card-benefit">
            <Input id="trip-card-benefit" value={draft.benefit} onChange={(e) => set("benefit", e.target.value)} />
          </FormField>
          <FormField label={t("cards.eligibility")} htmlFor="trip-card-eligibility">
            <Input id="trip-card-eligibility" value={draft.eligibility} onChange={(e) => set("eligibility", e.target.value)} placeholder={t("cards.eligibilityPlaceholder")} />
          </FormField>
          <FormField label={t("cards.url")} htmlFor="trip-card-url">
            <Input id="trip-card-url" value={draft.url} onChange={(e) => set("url", e.target.value)} placeholder="https://" />
          </FormField>
          <FormField label={t("cards.note")} htmlFor="trip-card-note">
            <Input id="trip-card-note" value={draft.note} onChange={(e) => set("note", e.target.value)} />
          </FormField>
          <label className="flex items-center gap-2 copy-sm text-foreground">
            <Checkbox checked={draft.owned} onCheckedChange={(v) => set("owned", v === true)} />
            {t("cards.ownedLabel")}
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button variant="highlight" disabled={!draft.name.trim() || pending} onClick={save}>
            {t("form.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
