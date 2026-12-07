import { and, eq, gte, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { housingListings, interviews, moves, opportunities, organizations, pipelineStages, tasks } from "@/server/db/schema";
import { addDays, instantToZonedParts, type ISODate } from "@/lib/dates";
import { buildICS } from "@/lib/ics";
import { normalizeBooking } from "@/lib/booking";
import { LISTING_STATUS_META } from "@/lib/relocation";
import { INTERVIEW_KINDS, type InterviewKind } from "@/lib/constants";
import type { Locale } from "@/i18n/locales";
import { serverT } from "@/server/i18n";
import { chosenOption, tripDays } from "@/lib/trips";
import { getSettings } from "./settings";
import { datedTrips } from "./trips";

export type CalendarEventKind = "INTERVIEW" | "DEADLINE" | "FOLLOW_UP" | "TASK" | "OPENS" | "DECISION" | "APPLIED" | "VISIT" | "MOVE";

export interface CalendarEvent {
  id: string;
  kind: CalendarEventKind;
  date: ISODate;
  time: string | null;
  start?: Date | null;
  end?: Date | null;
  title: string;
  subtitle: string | null;
  opportunityId: string | null;
  href: string;
  location?: string | null;
  url?: string | null;
  done?: boolean;
}

export async function getCalendarEvents(from: ISODate, to: ISODate, options: { includeApplied?: boolean } = {}): Promise<CalendarEvent[]> {
  const settings = await getSettings();
  const tz = settings.general.timezone;
  const t = await serverT("server.services.calendar");
  const tk = await serverT("applications.interviews");
  const kindTitle = (kind: string | null | undefined) => tk(`kindTitle.${(INTERVIEW_KINDS as readonly string[]).includes(kind ?? "") ? (kind as InterviewKind) : "OTHER"}`);
  const events: CalendarEvent[] = [];

  const opps = await db
    .select({ opp: opportunities, orgName: organizations.name, category: pipelineStages.category })
    .from(opportunities)
    .innerJoin(pipelineStages, eq(pipelineStages.id, opportunities.stageId))
    .leftJoin(organizations, eq(organizations.id, opportunities.organizationId))
    .where(
      and(
        isNull(opportunities.deletedAt),
        or(
          and(gte(opportunities.deadline, from), lte(opportunities.deadline, to)),
          and(gte(opportunities.nextFollowUpAt, from), lte(opportunities.nextFollowUpAt, to)),
          and(gte(opportunities.applicationOpensAt, from), lte(opportunities.applicationOpensAt, to)),
          and(gte(opportunities.expectedResponseAt, from), lte(opportunities.expectedResponseAt, to)),
          options.includeApplied ? and(gte(opportunities.appliedAt, from), lte(opportunities.appliedAt, to)) : undefined,
        ),
      ),
    );
  for (const { opp, orgName, category } of opps) {
    const closed = category === "WON" || category === "LOST";
    const name = orgName ? `${orgName} — ${opp.title}` : opp.title;
    const href = `/applications/${opp.id}`;
    if (opp.deadline && opp.deadline >= from && opp.deadline <= to) {
      events.push({ id: `deadline:${opp.id}`, kind: "DEADLINE", date: opp.deadline, time: opp.deadlineTime, title: t("deadline", { name }), subtitle: opp.deadlineTime ? t("until", { time: opp.deadlineTime }) : null, opportunityId: opp.id, href, done: !["BACKLOG", "TO_APPLY", "PREPARING"].includes(category) });
    }
    if (!closed && opp.nextFollowUpAt && !opp.followUpPaused && opp.nextFollowUpAt >= from && opp.nextFollowUpAt <= to) {
      events.push({ id: `followup:${opp.id}`, kind: "FOLLOW_UP", date: opp.nextFollowUpAt, time: null, title: t("followUp", { name: orgName ?? opp.title }), subtitle: opp.title, opportunityId: opp.id, href });
    }
    if (opp.applicationOpensAt && opp.applicationOpensAt >= from && opp.applicationOpensAt <= to) {
      events.push({ id: `opens:${opp.id}`, kind: "OPENS", date: opp.applicationOpensAt, time: null, title: t("opens", { name }), subtitle: null, opportunityId: opp.id, href });
    }
    if (!closed && opp.expectedResponseAt && opp.expectedResponseAt >= from && opp.expectedResponseAt <= to) {
      events.push({ id: `decision:${opp.id}`, kind: "DECISION", date: opp.expectedResponseAt, time: null, title: t("decision", { name: orgName ?? opp.title }), subtitle: opp.title, opportunityId: opp.id, href });
    }
    if (options.includeApplied && opp.appliedAt && opp.appliedAt >= from && opp.appliedAt <= to) {
      events.push({ id: `applied:${opp.id}`, kind: "APPLIED", date: opp.appliedAt, time: null, title: t("applied", { name }), subtitle: null, opportunityId: opp.id, href });
    }
  }

  const ivs = await db
    .select({ interview: interviews, oppTitle: opportunities.title, orgName: organizations.name })
    .from(interviews)
    .innerJoin(opportunities, eq(opportunities.id, interviews.opportunityId))
    .leftJoin(organizations, eq(organizations.id, opportunities.organizationId))
    .where(
      and(
        isNull(opportunities.deletedAt),
        gte(interviews.scheduledAt, new Date(`${addDays(from, -1)}T00:00:00Z`)),
        lte(interviews.scheduledAt, new Date(`${addDays(to, 1)}T23:59:59Z`)),
        sql`${interviews.status} <> 'CANCELLED'`,
      ),
    );
  for (const { interview, oppTitle, orgName } of ivs) {
    if (!interview.scheduledAt) continue;
    const parts = instantToZonedParts(interview.scheduledAt, tz);
    if (parts.date < from || parts.date > to) continue;
    events.push({
      id: `interview:${interview.id}`,
      kind: "INTERVIEW",
      date: parts.date,
      time: parts.time,
      start: interview.scheduledAt,
      end: new Date(interview.scheduledAt.getTime() + (interview.durationMinutes ?? 60) * 60_000),
      title: t("interview", { kind: kindTitle(interview.kind), name: orgName ?? oppTitle }),
      subtitle: oppTitle,
      opportunityId: interview.opportunityId,
      href: `/applications/${interview.opportunityId}?tab=interviews`,
      location: interview.location,
      url: interview.meetingUrl,
      done: interview.status === "COMPLETED",
    });
  }

  const taskRows = await db
    .select({ task: tasks, oppTitle: opportunities.title })
    .from(tasks)
    .leftJoin(opportunities, eq(opportunities.id, tasks.opportunityId))
    .where(and(gte(tasks.dueDate, from), lte(tasks.dueDate, to), isNull(opportunities.deletedAt)));
  for (const { task, oppTitle } of taskRows) {
    events.push({
      id: `task:${task.id}`,
      kind: "TASK",
      date: task.dueDate!,
      time: null,
      title: task.title,
      subtitle: oppTitle,
      opportunityId: task.opportunityId,
      href: task.opportunityId ? `/applications/${task.opportunityId}?tab=checklist` : "/tasks",
      done: task.done,
    });
  }

  // Relocation: arrival / departure of each move, housing visits.
  const moveRows = await db
    .select()
    .from(moves)
    .where(and(isNull(moves.deletedAt), or(and(gte(moves.arrivalDate, from), lte(moves.arrivalDate, to)), and(gte(moves.departureDate, from), lte(moves.departureDate, to)))));
  for (const m of moveRows) {
    if (m.arrivalDate && m.arrivalDate >= from && m.arrivalDate <= to) {
      events.push({ id: `move-arrival:${m.id}`, kind: "MOVE", date: m.arrivalDate, time: null, title: t("arrival", { name: m.city ?? m.title }), subtitle: m.title, opportunityId: m.opportunityId, href: `/moves/${m.id}` });
    }
    if (m.departureDate && m.departureDate >= from && m.departureDate <= to) {
      events.push({ id: `move-end:${m.id}`, kind: "MOVE", date: m.departureDate, time: null, title: t("departure", { name: m.city ?? m.title }), subtitle: m.title, opportunityId: m.opportunityId, href: `/moves/${m.id}` });
    }
  }
  const visits = await db
    .select({ listing: housingListings, moveTitle: moves.title })
    .from(housingListings)
    .innerJoin(moves, eq(moves.id, housingListings.moveId))
    .where(and(isNull(housingListings.deletedAt), isNull(moves.deletedAt), gte(housingListings.visitDate, from), lte(housingListings.visitDate, to)));
  for (const { listing, moveTitle } of visits) {
    events.push({
      id: `visit:${listing.id}`,
      kind: "VISIT",
      date: listing.visitDate!,
      time: listing.visitTime,
      title: t("visit", { name: listing.title }),
      subtitle: moveTitle,
      opportunityId: null,
      href: `/moves/${listing.moveId}?tab=housing&listing=${listing.id}`,
      location: listing.address,
      url: listing.url,
      done: ["VISITED", "APPLIED", "CHOSEN", "DECLINED"].includes(listing.status),
    });
  }

  // Booking steps with a date (payments, signature…) of the homes being booked.
  const booked = await db
    .select({ listing: housingListings, moveTitle: moves.title })
    .from(housingListings)
    .innerJoin(moves, eq(moves.id, housingListings.moveId))
    .where(and(isNull(housingListings.deletedAt), isNull(moves.deletedAt), isNotNull(housingListings.booking)));
  for (const { listing, moveTitle } of booked) {
    if (!LISTING_STATUS_META[listing.status].open) continue;
    for (const step of normalizeBooking(listing.booking)?.steps ?? []) {
      if (!step.dueDate || step.dueDate < from || step.dueDate > to || step.status === "NOT_NEEDED") continue;
      events.push({
        id: `booking:${listing.id}:${step.id}`,
        kind: "MOVE",
        date: step.dueDate,
        time: null,
        title: t("booking", { title: step.title, name: listing.title }),
        subtitle: moveTitle,
        opportunityId: null,
        href: `/moves/${listing.moveId}?tab=housing&listing=${listing.id}`,
        url: step.url ?? listing.url,
        done: step.status === "DONE",
      });
    }
  }

  // Trips of the moves: departure day, and the return of a round trip (with the time of the ticket bought).
  for (const { trip, moveTitle, moveId } of await datedTrips(from, to)) {
    const chosen = chosenOption(trip.options);
    for (const day of tripDays(trip)) {
      if (day.date < from || day.date > to) continue;
      const booking = chosen?.status === "BOOKED" && chosen.booking?.date === day.date ? chosen.booking : null;
      events.push({
        id: `trip:${trip.id}:${day.leg}`,
        kind: "MOVE",
        date: day.date,
        time: booking?.time ?? null,
        title: t(day.leg === "BACK" ? "tripBack" : "trip", { title: trip.title, from: trip.origin, to: trip.destination }),
        subtitle: [chosen?.title, moveTitle].filter(Boolean).join(" · "),
        opportunityId: null,
        href: `/moves/${moveId}?tab=travel&trip=${trip.id}`,
        location: day.leg === "BACK" ? trip.destination : trip.origin,
      });
    }
  }

  const order: Record<CalendarEventKind, number> = { INTERVIEW: 0, VISIT: 1, MOVE: 2, DEADLINE: 3, DECISION: 4, FOLLOW_UP: 5, OPENS: 6, TASK: 7, APPLIED: 8 };
  return events.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "99").localeCompare(b.time ?? "99") || order[a.kind] - order[b.kind]);
}

// ---------------------------------------------------------------------------
// iCalendar export (« Ajouter à mon agenda »: a file the user imports into Google Agenda, Outlook, Apple…)
// ---------------------------------------------------------------------------

/**
 * Career OS events as an .ics file. Done tasks are left out; each event keeps a stable UID (`<id>@career-os`). The
 * descriptions are written in the user's language (or `locale`).
 */
export async function eventsToICS(events: CalendarEvent[], options: { appUrl?: string; name?: string; now?: Date; locale?: Locale } = {}) {
  const base = (options.appUrl ?? "http://localhost:3000").replace(/\/$/, "");
  const t = await serverT("server.services.calendar", options.locale);
  return buildICS(
    events
      .filter((e) => !(e.kind === "TASK" && e.done))
      .map((e) => ({
        uid: `${e.id}@career-os`,
        title: e.title,
        date: e.date,
        start: e.start && e.end ? e.start : null,
        end: e.start && e.end ? e.end : null,
        description: [e.subtitle, e.url ? t("icsLink", { url: e.url }) : null, t("icsInApp", { url: `${base}${e.href}` })].filter(Boolean).join("\n"),
        location: e.location ?? null,
        url: e.url ?? null,
      })),
    { name: options.name ?? "Career OS", now: options.now },
  );
}
