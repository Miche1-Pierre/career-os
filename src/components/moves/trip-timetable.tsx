"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { CalendarClock, ChevronDown, RefreshCw, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { DateInput } from "@/components/app/fields";
import { useAppData } from "@/components/app/app-data";
import { useAction } from "@/hooks/use-action";
import { readTripTimetablesAction } from "@/app/actions/moves";
import { formatISODate } from "@/lib/dates";
import { formatDuration, type TripOption } from "@/lib/trips";
import { clock, daysLater, defaultTimetableDate, hasReturn, timetableOf, vehicleLines, type TimetableDirection, type TripDeparture } from "@/lib/timetables";
import type { TripView } from "@/server/services/trips";
import { cn } from "@/lib/utils";

/** Departures shown before « see the others ». */
const FIRST_SHOWN = 6;

type ReadResult = Extract<Awaited<ReturnType<typeof readTripTimetablesAction>>, { ok: true }>["data"];

/** Toast after a reading: problems first (service down, quota), then what was found. */
export function useTimetableNotices() {
  const t = useTranslations("moves.trips.timetable");
  return (d: ReadResult, date: string | null, dateLabel: (iso: string) => string) => {
    if (!d.enabled) return void toast.info(t("off"));
    if (d.stopped === "quota") toast.warning(t("quota"));
    else if (d.stopped === "unavailable") toast.warning(t("unavailable"));
    else if (d.stopped === "time") toast.info(t("partial"));
    const found = d.results.filter((r) => r.kind === "TIMETABLE" && r.outcome === "FOUND").length;
    if (found && date) toast.success(t("foundToast", { count: found, date: dateLabel(date) }));
  };
}

/**
 * The real departures of an option on a day (from the operators' published timetables): time to time, how long, the
 * changes and the trains, with « J'ai réservé ce train » on each. The way back too for round trips and weekends home.
 */
export function TripTimetable({ trip, option: o, onBook }: { trip: TripView; option: TripOption; onBook: (d: TripDeparture) => void }) {
  const t = useTranslations("moves.trips.timetable");
  const locale = useLocale();
  const { dateLocale, today } = useAppData();
  const { run, pending } = useAction();
  const notices = useTimetableNotices();
  const back = hasReturn(trip);
  const [direction, setDirection] = useState<TimetableDirection>("OUT");
  const stored = timetableOf(o, direction);
  const [days, setDays] = useState<Record<TimetableDirection, string | null>>(() => ({
    OUT: timetableOf(o, "OUT")?.date ?? defaultTimetableDate(trip, "OUT", today),
    BACK: timetableOf(o, "BACK")?.date ?? defaultTimetableDate(trip, "BACK", today),
  }));
  const [all, setAll] = useState(false);
  const day = days[direction];
  const shown = stored && stored.date === day ? stored : null;
  const date = (iso: string) => formatISODate(iso, "medium", dateLocale);
  const read = () =>
    day &&
    run(() => readTripTimetablesAction(trip.id, { optionId: o.id, date: day, direction }), {
      onSuccess: (d) => notices(d, day, date),
    });
  const list = shown?.departures ?? [];
  const visible = all ? list : list.slice(0, FIRST_SHOWN);

  return (
    <section className="space-y-2" aria-label={t("title")}>
      <div className="flex flex-wrap items-center gap-2">
        <CalendarClock className="size-4 shrink-0 text-muted-foreground" />
        <h3 className="label-sm text-foreground">{day ? t("titleOn", { date: date(day) }) : t("title")}</h3>
        {back && (
          <div className="flex rounded-lg border border-border p-0.5" role="radiogroup" aria-label={t("direction")}>
            {(["OUT", "BACK"] as const).map((d) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={direction === d}
                onClick={() => {
                  setDirection(d);
                  setAll(false);
                }}
                className={cn("rounded-md px-2 py-0.5 label-xs transition-colors", direction === d ? "bg-highlight-50 text-highlight-700" : "text-muted-foreground hover:bg-hover")}
              >
                {t(d === "OUT" ? "out" : "back")}
              </button>
            ))}
          </div>
        )}
        <div className="ml-auto flex items-center gap-2">
          <DateInput value={day} onChange={(v) => setDays((x) => ({ ...x, [direction]: v }))} className="w-40" />
          <Button variant="outline" size="xs" onClick={read} disabled={!day || pending}>
            {pending ? <Spinner /> : shown ? <RefreshCw /> : <CalendarClock />} {shown ? t("refresh") : t("read")}
          </Button>
        </div>
      </div>

      {!shown ? (
        <p className="copy-xs text-muted-foreground">{day ? t("intro") : t("pickDay")}</p>
      ) : shown.status === "NOT_PUBLISHED" ? (
        <p className="rounded-lg bg-warning-50 px-3 py-2 copy-xs text-warning-700">{t("notPublished", { date: date(shown.date) })}</p>
      ) : shown.status === "NONE" ? (
        <p className="rounded-lg bg-muted-background px-3 py-2 copy-xs text-muted-foreground">{t("none", { date: date(shown.date) })}</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-background">
          {shown.otherLines && <p className="border-separator border-b bg-muted-background px-3 py-1.5 copy-xs text-muted-foreground">{t("otherLines", { lines: vehicleLines(o).join(", ") })}</p>}
          <ol>
            {visible.map((d) => (
              <DepartureRow key={`${d.departure}-${d.legs.map((l) => l.name).join("+")}`} departure={d} locale={locale} onBook={() => onBook(d)} />
            ))}
          </ol>
          {list.length > FIRST_SHOWN && (
            <button type="button" onClick={() => setAll((x) => !x)} className="flex w-full items-center justify-center gap-1 border-separator border-t px-3 py-1.5 copy-xs text-muted-foreground hover:bg-hover">
              <ChevronDown className={cn("size-3.5 transition-transform", all && "rotate-180")} />
              {all ? t("fewer") : t("more", { count: list.length - FIRST_SHOWN })}
            </button>
          )}
        </div>
      )}

      {shown && (
        <p className="copy-xs text-faint">
          {t.rich("credits", {
            date: date(shown.checkedAt),
            link: (chunks) => (
              <a href="https://transitous.org/sources/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-foreground">
                {chunks}
              </a>
            ),
          })}
        </p>
      )}
    </section>
  );
}

function DepartureRow({ departure: d, locale, onBook }: { departure: TripDeparture; locale: string; onBook: () => void }) {
  const t = useTranslations("moves.trips.timetable");
  const later = daysLater(d);
  return (
    <li className="group flex items-start gap-3 border-separator border-b px-3 py-2 last:border-b-0">
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="heading-sm text-foreground tabular-nums">
            {clock(d.departure)} → {clock(d.arrival)}
            {later > 0 && <sup className="ml-0.5 copy-xs text-muted-foreground">+{later}</sup>}
          </span>
          <span className="copy-xs text-muted-foreground tabular-nums">
            {formatDuration(d.durationMin, locale)} · {d.changes === 0 ? t("direct") : t("changes", { count: d.changes })}
          </span>
        </p>
        <p className="copy-xs text-muted-foreground">
          {d.legs.map((l, i) => (
            <span key={`${l.name}-${l.departure}`}>
              {i > 0 && <span className="text-faint"> · </span>}
              <span className="font-medium text-foreground">{l.name ?? l.operator ?? t("vehicle")}</span>{" "}
              {/* The times of each vehicle only matter when there are several. */}
              {d.legs.length > 1 ? `${l.from} ${clock(l.departure)} → ${l.to} ${clock(l.arrival)}` : `${l.from} → ${l.to}`}
            </span>
          ))}
        </p>
      </div>
      <Button variant="ghost-secondary" size="xs" className="shrink-0 opacity-70 group-hover:opacity-100" onClick={onBook}>
        <Ticket /> {t("booked")}
      </Button>
    </li>
  );
}
