import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getCalendarEvents } from "@/server/services/calendar";
import { getExternalEvents, listCalendarSources } from "@/server/services/calendar-sources";
import { getSettings } from "@/server/services/settings";
import { addDays, endOfMonth, isISODate, startOfMonth, startOfWeek, todayISO } from "@/lib/dates";
import { needsRefresh } from "@/lib/calendar-sync";
import { CalendarView } from "@/components/calendar/calendar-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("calendar");
  return { title: t("meta.title") };
}

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  const settings = await getSettings();
  const today = todayISO(settings.general.timezone);
  const anchor = month && isISODate(`${month}-01`) ? `${month}-01` : startOfMonth(today);
  const from = startOfWeek(startOfMonth(anchor), settings.general.weekStartsOn);
  const to = addDays(startOfWeek(endOfMonth(anchor), settings.general.weekStartsOn), 13);
  const [events, otherEvents, calendars] = await Promise.all([getCalendarEvents(from, to, { includeApplied: true }), getExternalEvents(from, to), listCalendarSources()]);
  return (
    <CalendarView
      month={anchor}
      events={JSON.parse(JSON.stringify(events))}
      otherEvents={otherEvents}
      calendars={calendars}
      hiddenKinds={settings.calendar.hiddenKinds}
      refreshPending={calendars.some((c) => needsRefresh(c, c.hasCopy))}
    />
  );
}
