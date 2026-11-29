"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, List, MapPin, RefreshCw, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { useAppData } from "@/components/app/app-data";
import { setHiddenCalendarKindsAction, updateCalendarSourceAction } from "@/app/actions/calendar";
import { addDays, addMonths, formatISODate, monthGrid, type ISODate } from "@/lib/dates";
import { isLinkableEvent, toCalendarLinkEvent } from "@/lib/calendar-links";
import type { CalendarEvent, CalendarEventKind } from "@/server/services/calendar";
import type { CalendarSourceView, ExternalCalendarEvent } from "@/server/services/calendar-sources";
import { cn } from "@/lib/utils";
import { AddToCalendarMenu } from "./add-to-calendar-menu";
import { ExportCalendarDialog } from "./export-dialog";
import { AddCalendarDialog } from "./add-calendar-dialog";
import { CalendarsSheet } from "./calendars-sheet";

/** Colors of each kind of Career OS event (their names are in messages, `calendar.kinds`). */
const KIND_STYLE: Record<CalendarEventKind, { className: string; dot: string }> = {
  INTERVIEW: { className: "bg-info-50 text-info-900", dot: "bg-info-500" },
  DEADLINE: { className: "bg-warning-50 text-warning-700", dot: "bg-warning-500" },
  FOLLOW_UP: { className: "bg-highlight-50 text-highlight-700", dot: "bg-highlight-500" },
  TASK: { className: "bg-primary-100 text-primary-700 dark:bg-stone-800 dark:text-stone-300", dot: "bg-stone-400" },
  OPENS: { className: "bg-violet-50 text-violet-700 dark:bg-violet-950 dark:text-violet-300", dot: "bg-violet-500" },
  DECISION: { className: "bg-pink-50 text-pink-700 dark:bg-pink-950 dark:text-pink-300", dot: "bg-pink-500" },
  APPLIED: { className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300", dot: "bg-emerald-500" },
  VISIT: { className: "bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-300", dot: "bg-teal-500" },
  MOVE: { className: "bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-300", dot: "bg-sky-500" },
};

type DayItem = { type: "own"; event: CalendarEvent } | { type: "other"; event: ExternalCalendarEvent; calendar: CalendarSourceView };

const chipClass = "flex h-6 items-center gap-1.5 rounded-[9px] border border-border bg-background px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-hover hover:text-foreground";

/** Time range of another calendar's event, in plain words. */
function otherWhen(e: ExternalCalendarEvent, locale: string, t: ReturnType<typeof useTranslations<"calendar.other">>) {
  const day = (d: ISODate) => formatISODate(d, "long", locale);
  if (e.allDay) return e.endDate > e.date ? t("fromTo", { from: day(e.date), to: day(e.endDate) }) : t("allDay", { day: day(e.date) });
  if (e.endDate > e.date) return t("fromToTimes", { from: day(e.date), fromTime: e.time ?? "", to: day(e.endDate), toTime: e.endTime ?? "" }).trim();
  return e.endTime ? t("range", { day: day(e.date), from: e.time ?? "", to: e.endTime }) : t("at", { day: day(e.date), time: e.time ?? "" });
}

/** Another calendar's event: read-only, in its calendar's color, with its details in a small popover. */
function OtherEvent({ event, calendar, variant, showTime = true }: { event: ExternalCalendarEvent; calendar: CalendarSourceView; variant: "chip" | "row"; showTime?: boolean }) {
  const t = useTranslations("calendar.other");
  const { dateLocale } = useAppData();
  return (
    <Popover>
      <PopoverTrigger asChild>
        {variant === "chip" ? (
          <button
            type="button"
            className="block w-full truncate rounded-md border-l-[3px] px-1.5 py-0.5 text-left text-xs leading-tight font-medium text-foreground/85"
            style={{ borderLeftColor: calendar.color, backgroundColor: `color-mix(in srgb, ${calendar.color} 12%, transparent)` }}
            title={`${event.title} · ${calendar.name}`}
          >
            {showTime && event.time && <span className="tabular-nums">{event.time} </span>}
            {event.title}
          </button>
        ) : (
          <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted-background">
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: calendar.color }} />
            <span className="w-12 shrink-0 text-xs text-muted-foreground tabular-nums">{event.allDay ? t("allDayShort") : event.time}</span>
            <span className="min-w-0 flex-1 truncate text-sm text-foreground">{event.title}</span>
            <span className="hidden truncate text-xs text-muted-foreground md:inline">{calendar.name}</span>
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 space-y-2 p-3">
        <p className="heading-sm text-foreground">{event.title}</p>
        <p className="copy-xs text-muted-foreground">{otherWhen(event, dateLocale, t)}</p>
        {event.location && (
          <p className="flex gap-1.5 copy-xs text-muted-foreground">
            <MapPin className="mt-0.5 size-3.5 shrink-0" />
            <span className="break-words">{event.location}</span>
          </p>
        )}
        <p className="flex items-center gap-1.5 border-t border-separator pt-2 copy-xs text-muted-foreground">
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: calendar.color }} />
          {t("readOnly", { name: calendar.name })}
        </p>
      </PopoverContent>
    </Popover>
  );
}

export function CalendarView({
  month,
  events,
  otherEvents,
  calendars,
  hiddenKinds: initialHidden,
  refreshPending,
}: {
  month: string;
  events: CalendarEvent[];
  otherEvents: ExternalCalendarEvent[];
  calendars: CalendarSourceView[];
  hiddenKinds: string[];
  /** Some subscribed calendars are due for a new download (decided by the server). */
  refreshPending: boolean;
}) {
  const t = useTranslations("calendar");
  const tLink = useTranslations("server.lib.calendarLinks");
  const router = useRouter();
  const { today, weekStartsOn, dateLocale, timezone } = useAppData();
  const [mode, setMode] = useState<"month" | "agenda">("month");
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(initialHidden));
  // Show / hide of other calendars, applied at once and saved in the background.
  const [visibility, setVisibility] = useState<Record<string, boolean>>({});
  const [addOpen, setAddOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [refreshDone, setRefreshDone] = useState(false);
  const refreshStarted = useRef(false);
  const refreshing = refreshPending && !refreshDone;

  const calendarById = useMemo(() => new Map(calendars.map((c) => [c.id, c])), [calendars]);
  const isVisible = (c: CalendarSourceView) => visibility[c.id] ?? c.visible;

  // Subscribed calendars older than 30 minutes are downloaded again when the calendar is opened; the page shows the
  // saved copy meanwhile and refreshes once the new one is in. Not through a Server Action: actions run one at a time
  // and this download can take a few seconds.
  useEffect(() => {
    if (!refreshPending || refreshStarted.current) return;
    refreshStarted.current = true;
    fetch("/api/v1/calendars/refresh", { method: "POST" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { data?: { refreshed: number } } | null) => {
        if (json?.data?.refreshed) router.refresh();
      })
      .catch(() => {})
      .finally(() => setRefreshDone(true));
  }, [refreshPending, router]);

  const toggleKind = (kind: string) => {
    const next = new Set(hidden);
    if (next.has(kind)) next.delete(kind);
    else next.add(kind);
    setHidden(next);
    void setHiddenCalendarKindsAction([...next]);
  };
  const setCalendarVisible = (id: string, visible: boolean) => {
    setVisibility((v) => ({ ...v, [id]: visible }));
    void updateCalendarSourceAction(id, { visible });
  };

  const weeks = useMemo(() => monthGrid(month, weekStartsOn), [month, weekStartsOn]);
  const visible = useMemo(() => events.filter((e) => !hidden.has(e.kind)), [events, hidden]);
  const visibleOther = useMemo(
    () =>
      otherEvents
        .map((e) => ({ event: e, calendar: calendarById.get(e.calendarId) }))
        .filter((x): x is { event: ExternalCalendarEvent; calendar: CalendarSourceView } => Boolean(x.calendar) && (visibility[x.event.calendarId] ?? x.calendar!.visible)),
    [otherEvents, calendarById, visibility],
  );

  // Each day: other calendars' all-day events first (holidays, trips…), then timed events of both by time, then
  // Career OS's undated reminders. A multi-day event appears on each of its days.
  const byDay = useMemo(() => {
    const map = new Map<string, { banners: DayItem[]; timed: { time: string; item: DayItem }[]; rest: DayItem[] }>();
    const slot = (day: string) => {
      let s = map.get(day);
      if (!s) map.set(day, (s = { banners: [], timed: [], rest: [] }));
      return s;
    };
    for (const e of visible) {
      if (e.time) slot(e.date).timed.push({ time: e.time, item: { type: "own", event: e } });
      else slot(e.date).rest.push({ type: "own", event: e });
    }
    const first = weeks[0][0];
    const last = weeks.at(-1)!.at(-1)!;
    for (const { event, calendar } of visibleOther) {
      for (let d = event.date < first ? first : event.date, n = 0; d <= event.endDate && d <= last && n < 62; n++) {
        const item: DayItem = { type: "other", event, calendar };
        if (!event.allDay && d === event.date && event.time) slot(d).timed.push({ time: event.time, item });
        else slot(d).banners.push(item);
        d = addDays(d, 1);
      }
    }
    const out = new Map<string, DayItem[]>();
    for (const [day, s] of map) out.set(day, [...s.banners, ...s.timed.sort((a, b) => a.time.localeCompare(b.time)).map((t) => t.item), ...s.rest]);
    return out;
  }, [visible, visibleOther, weeks]);

  // Agenda: from today on; an event of another calendar that started earlier and is still running is listed today.
  const agenda = useMemo(() => {
    const rows: { day: string; sort: string; item: DayItem }[] = [];
    for (const e of visible) if (e.date >= today) rows.push({ day: e.date, sort: `${e.date} ${e.time ?? "99"} 1`, item: { type: "own", event: e } });
    for (const { event, calendar } of visibleOther) {
      if (event.endDate < today) continue;
      const day = event.date < today ? today : event.date;
      rows.push({ day, sort: `${day} ${event.allDay || day !== event.date ? "00" : event.time} 0`, item: { type: "other", event, calendar } });
    }
    return rows.sort((a, b) => a.sort.localeCompare(b.sort)).slice(0, 300);
  }, [visible, visibleOther, today]);

  const monthKey = month.slice(0, 7);
  const prev = addMonths(month, -1).slice(0, 7);
  const next = addMonths(month, 1).slice(0, 7);
  const weekdays = weeks[0].map((d) => new Intl.DateTimeFormat(dateLocale, { weekday: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`)));
  const appLink = (href: string) => (typeof window === "undefined" ? null : `${window.location.origin}${href}`);

  return (
    <PageContainer wide>
      <PageHeader
        title={new Intl.DateTimeFormat(dateLocale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}T00:00:00Z`)).replace(/^./, (c) => c.toUpperCase())}
        description={t("view.description")}
        actions={
          <>
            <ToggleGroup type="single" value={mode} onValueChange={(v) => v && setMode(v as "month" | "agenda")} variant="outline" size="sm">
              <ToggleGroupItem value="month" aria-label={t("view.monthView")}>
                <CalendarDays />
              </ToggleGroupItem>
              <ToggleGroupItem value="agenda" aria-label={t("view.agendaView")}>
                <List />
              </ToggleGroupItem>
            </ToggleGroup>
            <Button variant="outline" size="icon-sm" asChild>
              <Link href={`/calendar?month=${prev}`} aria-label={t("view.previous")}>
                <ChevronLeft />
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/calendar">{t("view.today")}</Link>
            </Button>
            <Button variant="outline" size="icon-sm" asChild>
              <Link href={`/calendar?month=${next}`} aria-label={t("view.next")}>
                <ChevronRight />
              </Link>
            </Button>
            <ExportCalendarDialog />
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {(Object.keys(KIND_STYLE) as CalendarEventKind[]).map((kind) => (
          <button key={kind} type="button" aria-pressed={!hidden.has(kind)} onClick={() => toggleKind(kind)} className={cn(chipClass, hidden.has(kind) && "opacity-40")}>
            <span className={cn("size-2 rounded-full", KIND_STYLE[kind].dot)} />
            {t(`kinds.${kind}`)}
          </button>
        ))}
        {calendars.length > 0 && <span className="mx-1 h-4 w-px bg-border" aria-hidden />}
        {calendars.map((c) => (
          <button key={c.id} type="button" aria-pressed={isVisible(c)} onClick={() => setCalendarVisible(c.id, !isVisible(c))} className={cn(chipClass, !isVisible(c) && "opacity-40")} title={c.lastError ? t("view.lastErrorTitle") : undefined}>
            <span className="size-2 rounded-full" style={{ backgroundColor: c.color }} />
            {c.name}
            {c.lastError && <span className="size-1.5 rounded-full bg-warning-500" aria-label={t("view.lastError")} />}
          </button>
        ))}
        <button type="button" onClick={() => setAddOpen(true)} className={cn(chipClass, "border-dashed")}>
          <CalendarPlus className="size-3.5" /> {t("view.addCalendar")}
        </button>
        {calendars.length > 0 && (
          <button type="button" onClick={() => setManageOpen(true)} className={chipClass}>
            <Settings2 className="size-3.5" /> {t("view.myCalendars")}
          </button>
        )}
        {refreshing && (
          <span className="flex items-center gap-1 px-1 text-xs text-muted-foreground" role="status">
            <RefreshCw className="size-3 animate-spin" /> {t("view.refreshing")}
          </span>
        )}
      </div>
      {mode === "month" ? (
        <div className="overflow-hidden rounded-2xl border border-border bg-background">
          <div className="grid grid-cols-7 border-b border-separator bg-muted-background heading-xs text-muted-foreground dark:border-border">
            {weekdays.map((w) => (
              <div key={w} className="px-2.5 py-2">
                {w}
              </div>
            ))}
          </div>
          {weeks.map((week) => (
            <div key={week[0]} className="grid grid-cols-7 border-b border-separator last:border-b-0 dark:border-border">
              {week.map((day) => {
                const items = byDay.get(day) ?? [];
                const inMonth = day.startsWith(monthKey);
                return (
                  <div key={day} className={cn("min-h-28 min-w-0 border-r border-separator p-1.5 last:border-r-0 dark:border-border", !inMonth && "bg-muted-background", day === today && "bg-highlight-50/40")}>
                    <div className={cn("mb-1 flex size-6 items-center justify-center rounded-full text-xs font-medium tabular-nums", day === today ? "bg-linear-to-b from-highlight-400 to-highlight-500 text-white" : inMonth ? "text-foreground" : "text-faint")}>{Number(day.slice(8))}</div>
                    <div className="space-y-0.5">
                      {items.slice(0, 4).map((item) =>
                        item.type === "own" ? (
                          <Link key={item.event.id} href={item.event.href} className={cn("block truncate rounded-md px-1.5 py-0.5 text-xs leading-tight font-medium", KIND_STYLE[item.event.kind].className, item.event.done && "line-through opacity-60")} title={item.event.title}>
                            {item.event.time && <span className="font-medium tabular-nums">{item.event.time} </span>}
                            {item.event.title}
                          </Link>
                        ) : (
                          <OtherEvent key={`${item.event.id}:${day}`} event={item.event} calendar={item.calendar} variant="chip" showTime={day === item.event.date} />
                        ),
                      )}
                      {items.length > 4 && <div className="px-1 text-xs text-muted-foreground">{t("view.more", { count: items.length - 4 })}</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {agenda.length === 0 && <p className="text-sm text-muted-foreground">{t("view.nothingAhead")}</p>}
          {Object.entries(
            agenda.reduce<Record<string, DayItem[]>>((acc, row) => {
              (acc[row.day] ??= []).push(row.item);
              return acc;
            }, {}),
          ).map(([day, items]) => (
            <div key={day}>
              <h3 className={cn("mb-2 heading-sm", day === today ? "text-highlight-600" : "text-foreground")}>{formatISODate(day, "long", dateLocale)}</h3>
              <ul className="surface-list">
                {items.map((item) =>
                  item.type === "own" ? (
                    <li key={item.event.id} className="flex items-center">
                      <Link href={item.event.href} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 transition-colors hover:bg-muted-background">
                        <span className={cn("size-2 shrink-0 rounded-full", KIND_STYLE[item.event.kind].dot)} />
                        <span className="w-12 shrink-0 text-xs text-muted-foreground tabular-nums">{item.event.time ?? "—"}</span>
                        <span className={cn("min-w-0 flex-1 truncate text-sm font-medium text-foreground", item.event.done && "line-through opacity-60")}>{item.event.title}</span>
                        {item.event.subtitle && <span className="hidden truncate text-xs text-muted-foreground md:inline">{item.event.subtitle}</span>}
                      </Link>
                      {isLinkableEvent(item.event) && !item.event.done && (
                        <AddToCalendarMenu className="mr-2" uid={`${item.event.id}@career-os`} event={toCalendarLinkEvent(item.event, { timeZone: timezone, appLink: appLink(item.event.href), t: tLink })} />
                      )}
                    </li>
                  ) : (
                    <li key={`${item.event.id}:${day}`}>
                      <OtherEvent event={item.event} calendar={item.calendar} variant="row" />
                    </li>
                  ),
                )}
              </ul>
            </div>
          ))}
        </div>
      )}
      <AddCalendarDialog key={addOpen ? "open" : "closed"} open={addOpen} onOpenChange={setAddOpen} usedColors={calendars.map((c) => c.color)} />
      <CalendarsSheet
        open={manageOpen}
        onOpenChange={setManageOpen}
        calendars={calendars.map((c) => ({ ...c, visible: isVisible(c) }))}
        onAdd={() => {
          setManageOpen(false);
          setAddOpen(true);
        }}
        onVisibleChange={setCalendarVisible}
      />
    </PageContainer>
  );
}
