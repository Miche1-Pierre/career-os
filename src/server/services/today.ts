import { and, asc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/server/db";
import {
  contacts,
  inboxItems,
  interviews,
  opportunities,
  opportunityContacts,
  organizations,
  pipelineStages,
  tasks,
} from "@/server/db/schema";
import { addDays, diffDays, dueStatus as dueStatusIn, formatISODate, instantToZonedParts, todayISO, type DueStatus, type ISODate } from "@/lib/dates";
import { INTERVIEW_KINDS, type InterviewKind, type OpportunityType, type StageCategory } from "@/lib/constants";
import { serverT, userLocale } from "@/server/i18n";
import { getSettings } from "./settings";
import { listNotifications } from "./notifications";
import { listMoves } from "./moves";
import { activeProcedures, dueProcedures } from "./procedures";
import { moveProceduresOverview, procedureTodayEntries } from "@/lib/procedures";
import { datedBookingSteps, normalizeBooking } from "@/lib/booking";
import { chosenOption, tripDays } from "@/lib/trips";
import { datedTrips } from "./trips";
import { parseOffer, reviewProgress } from "@/lib/offer";

export type TodayItemKind = "FOLLOW_UP" | "TASK" | "INTERVIEW" | "DEADLINE" | "OPENS" | "DECISION" | "WAITING" | "DOCUMENTS" | "OUTCOME" | "OFFER" | "VISIT" | "HOUSING" | "PROCEDURE" | "TRIP";

export interface TodayOpportunityRef {
  id: string;
  title: string;
  type: OpportunityType;
  organizationName: string | null;
  stageLabel: string;
  stageCategory: StageCategory;
  priority: string;
}

export interface TodayItem {
  key: string;
  kind: TodayItemKind;
  date: ISODate;
  time?: string | null;
  title: string;
  subtitle?: string | null;
  due: DueStatus;
  opportunity?: TodayOpportunityRef | null;
  taskId?: string;
  interviewId?: string;
  meetingUrl?: string | null;
  contact?: { id: string; fullName: string; email: string | null } | null;
  meta?: Record<string, unknown>;
  /** Link when the item is not about an application (housing, installation). */
  href?: string;
}

/** Installation project shown at the top of Today (countdown and housing progress). */
export interface TodayMove {
  id: string;
  title: string;
  arrivalDate: ISODate | null;
  daysUntilArrival: number | null;
  toContact: number;
  waitingReply: number;
  visitsPlanned: number;
  chosen: string | null;
  bestSavings: number | null;
  currency: string;
  /** Paperwork still open: procedures, waiting for an answer, the next step to do. */
  procedures?: { open: number; waiting: number; next: { title: string; procedureTitle: string } | null };
}

/** Step of an administrative procedure shown on Today (`meta.procedureStep`): the sentence is written by the page. */
export interface TodayProcedureStep {
  kind: "NEXT_STEP" | "WAITING_TOO_LONG";
  procedureId: string;
  procedureTitle: string;
  stepId: string;
  stepTitle: string;
  position: number;
  total: number;
  moveId: string;
  moveTitle: string;
  waitingDays?: number;
  expectedDays?: number | null;
}

export interface TodayData {
  today: ISODate;
  overdue: TodayItem[];
  dueToday: TodayItem[];
  upcoming: TodayItem[];
  waiting: TodayItem[];
  missingDocuments: TodayItem[];
  /** Next steps of the procedures without a date in the coming days, and the ones waiting too long for an answer. */
  procedures: TodayItem[];
  moves: TodayMove[];
  suggestions: Awaited<ReturnType<typeof listNotifications>>;
  counts: {
    overdue: number;
    dueToday: number;
    followUpsDue: number;
    interviewsUpcoming: number;
    deadlinesSoon: number;
    missingDocuments: number;
    waiting: number;
    inbox: number;
    housing: number;
  };
}

const PRE_SUBMIT: StageCategory[] = ["BACKLOG", "TO_APPLY", "PREPARING"];

export async function getToday(options: { horizonDays?: number } = {}): Promise<TodayData> {
  const settings = await getSettings();
  const locale = await userLocale();
  const t = await serverT("server.services.today", locale);
  const tk = await serverT("applications.interviews", locale);
  const kindTitle = (kind: string | null | undefined) => tk(`kindTitle.${(INTERVIEW_KINDS as readonly string[]).includes(kind ?? "") ? (kind as InterviewKind) : "OTHER"}`);
  const dueStatus = (due: ISODate, from: ISODate) => dueStatusIn(due, from, locale);
  const tz = settings.general.timezone;
  const today = todayISO(tz);
  const horizon = addDays(today, options.horizonDays ?? 7);
  const deadlineHorizon = addDays(today, 14);

  const active = await db
    .select({
      opp: opportunities,
      orgName: organizations.name,
      stageLabel: pipelineStages.label,
      category: pipelineStages.category,
    })
    .from(opportunities)
    .innerJoin(pipelineStages, eq(pipelineStages.id, opportunities.stageId))
    .leftJoin(organizations, eq(organizations.id, opportunities.organizationId))
    .where(and(isNull(opportunities.deletedAt), isNull(opportunities.archivedAt), sql`${pipelineStages.category} not in ('WON','LOST')`));

  const refOf = (a: (typeof active)[number]): TodayOpportunityRef => ({
    id: a.opp.id,
    title: a.opp.title,
    type: a.opp.type,
    organizationName: a.orgName,
    stageLabel: a.stageLabel,
    stageCategory: a.category,
    priority: a.opp.priority,
  });
  const activeIds = active.map((a) => a.opp.id);
  const byId = new Map(active.map((a) => [a.opp.id, a]));

  // First contact per opportunity (for follow-up emails).
  const contactRows = activeIds.length
    ? await db
        .select({ opportunityId: opportunityContacts.opportunityId, id: contacts.id, fullName: contacts.fullName, email: contacts.email, relationship: contacts.relationship })
        .from(opportunityContacts)
        .innerJoin(contacts, eq(contacts.id, opportunityContacts.contactId))
        .where(inArray(opportunityContacts.opportunityId, activeIds))
    : [];
  const contactFor = new Map<string, { id: string; fullName: string; email: string | null }>();
  for (const c of contactRows.sort((a, b) => Number(b.relationship === "RECRUITER") - Number(a.relationship === "RECRUITER"))) {
    if (!contactFor.has(c.opportunityId)) contactFor.set(c.opportunityId, { id: c.id, fullName: c.fullName, email: c.email });
  }

  const items: TodayItem[] = [];

  for (const a of active) {
    const o = a.opp;
    // Follow-ups
    if (o.nextFollowUpAt && !o.followUpPaused && o.nextFollowUpAt <= horizon) {
      items.push({
        key: `followup:${o.id}`,
        kind: "FOLLOW_UP",
        date: o.nextFollowUpAt,
        title: t("followUp", { name: a.orgName ?? o.title }),
        subtitle: [o.title, o.followUpCount ? t("followUpsSent", { count: o.followUpCount }) : null, o.appliedAt ? (diffDays(today, o.appliedAt) > 0 ? t("appliedDaysAgo", { days: diffDays(today, o.appliedAt) }) : t("appliedTodayShort")) : null].filter(Boolean).join(" · "),
        due: dueStatus(o.nextFollowUpAt, today),
        opportunity: refOf(a),
        contact: contactFor.get(o.id) ?? null,
      });
    }
    // Deadlines (only before submission)
    if (o.deadline && PRE_SUBMIT.includes(a.category) && o.deadline <= deadlineHorizon && diffDays(today, o.deadline) <= 30) {
      items.push({
        key: `deadline:${o.id}`,
        kind: "DEADLINE",
        date: o.deadline,
        time: o.deadlineTime,
        title: t("deadline", { title: o.title }),
        subtitle: [a.orgName, a.stageLabel].filter(Boolean).join(" · "), // the time is shown next to the title
        due: dueStatus(o.deadline, today),
        opportunity: refOf(a),
      });
    }
    // Application windows opening
    if (o.applicationOpensAt && PRE_SUBMIT.includes(a.category) && o.applicationOpensAt >= today && o.applicationOpensAt <= horizon) {
      items.push({
        key: `opens:${o.id}`,
        kind: "OPENS",
        date: o.applicationOpensAt,
        title: t("opens", { title: o.title }),
        subtitle: a.orgName,
        due: dueStatus(o.applicationOpensAt, today),
        opportunity: refOf(a),
      });
    }
    // Announced decision dates
    if (o.expectedResponseAt && o.expectedResponseAt >= addDays(today, -3) && o.expectedResponseAt <= horizon) {
      items.push({
        key: `decision:${o.id}`,
        kind: "DECISION",
        date: o.expectedResponseAt,
        title: t("decision", { name: a.orgName ?? o.title }),
        subtitle: o.title,
        due: dueStatus(o.expectedResponseAt, today),
        opportunity: refOf(a),
      });
    }
  }

  // Interviews (scheduled, from 12h ago to horizon)
  const interviewRows = await db
    .select({ interview: interviews, opportunityId: opportunities.id })
    .from(interviews)
    .innerJoin(opportunities, eq(opportunities.id, interviews.opportunityId))
    .where(
      and(
        eq(interviews.status, "SCHEDULED"),
        gte(interviews.scheduledAt, new Date(Date.now() - 36 * 3600_000)),
        lte(interviews.scheduledAt, new Date(`${addDays(horizon, 1)}T00:00:00Z`)),
        isNull(opportunities.deletedAt),
      ),
    )
    .orderBy(asc(interviews.scheduledAt));
  for (const { interview, opportunityId } of interviewRows) {
    const a = byId.get(opportunityId);
    if (!a || !interview.scheduledAt) continue;
    const parts = instantToZonedParts(interview.scheduledAt, tz);
    const ended = interview.scheduledAt.getTime() + (interview.durationMinutes ?? 60) * 60_000 < Date.now();
    items.push({
      key: `interview:${interview.id}`,
      kind: ended ? "OUTCOME" : "INTERVIEW",
      date: parts.date,
      time: parts.time,
      title: ended ? t("outcome", { kind: kindTitle(interview.kind), name: a.orgName ?? a.opp.title }) : t("interview", { kind: kindTitle(interview.kind), name: a.orgName ?? a.opp.title }),
      subtitle: `${a.opp.title}${interview.location ? ` · ${interview.location}` : ""}`,
      due: dueStatus(parts.date, today),
      opportunity: refOf(a),
      interviewId: interview.id,
      meetingUrl: interview.meetingUrl,
    });
  }

  // Tasks with a due date
  const taskRows = await db
    .select({ task: tasks })
    .from(tasks)
    .leftJoin(opportunities, eq(opportunities.id, tasks.opportunityId))
    .where(and(eq(tasks.done, false), lte(tasks.dueDate, horizon), isNull(opportunities.deletedAt)))
    .orderBy(asc(tasks.dueDate));
  for (const { task } of taskRows) {
    if (!task.dueDate) continue;
    const a = task.opportunityId ? byId.get(task.opportunityId) : undefined;
    if (task.opportunityId && !a) continue; // closed or archived opportunity
    items.push({
      key: `task:${task.id}`,
      kind: "TASK",
      date: task.dueDate,
      title: task.title,
      subtitle: a ? `${a.orgName ? `${a.orgName} · ` : ""}${a.opp.title}` : null,
      due: dueStatus(task.dueDate, today),
      opportunity: a ? refOf(a) : null,
      taskId: task.id,
      meta: { kind: task.kind },
    });
  }

  // Offers being decided: answer deadline, contract still to review.
  for (const a of active.filter((x) => x.category === "OFFER")) {
    const offer = parseOffer(a.opp.details);
    const who = a.orgName ?? a.opp.title;
    if (offer?.decisionDeadline && offer.decisionDeadline <= horizon) {
      items.push({ key: `offer:${a.opp.id}`, kind: "OFFER", date: offer.decisionDeadline, title: t("offerAnswer", { name: who }), subtitle: a.opp.title, due: dueStatus(offer.decisionDeadline, today), opportunity: refOf(a), href: `/applications/${a.opp.id}?tab=offer` });
    } else if (!offer?.signedAt) {
      const review = reviewProgress(offer?.reviewChecklist);
      const left = review.total - review.done;
      items.push({
        key: `offer:${a.opp.id}`,
        kind: "OFFER",
        date: today,
        title: offer?.contractDocumentVersionId || offer?.contractAnalysis ? t("contractReview", { name: who }) : t("offerReceived", { name: who }),
        subtitle:
          offer?.contractAnalysis || left < review.total
            ? [t("pointsToCheck", { count: left }), review.warnings ? t("pointsOfAttention", { count: review.warnings }) : null].filter(Boolean).join(" · ")
            : t("offerTerms"),
        due: dueStatus(today, today),
        opportunity: refOf(a),
        href: `/applications/${a.opp.id}?tab=offer`,
      });
    }
  }

  // Installation projects: visits and housing to contact.
  const moveViews = (await listMoves()).filter((m) => m.status !== "DONE" && m.status !== "MOVED");
  const openProcedures = await activeProcedures();
  const paperwork = (moveId: string): TodayMove["procedures"] => {
    const list = openProcedures.filter((p) => p.moveId === moveId);
    if (!list.length) return undefined;
    const o = moveProceduresOverview(list, today);
    return { open: o.open, waiting: o.waiting, next: o.next ? { title: o.next.step.title, procedureTitle: o.next.procedure.title } : null };
  };
  const movesCard: TodayMove[] = moveViews.map((m) => ({
    id: m.id,
    title: m.title,
    arrivalDate: m.arrivalDate,
    daysUntilArrival: m.summary.daysUntilArrival,
    toContact: m.summary.toContact,
    waitingReply: m.summary.waitingReply,
    visitsPlanned: m.summary.visitsPlanned,
    chosen: m.summary.chosen?.title ?? null,
    bestSavings: m.summary.bestSavings?.savings ?? null,
    currency: m.currency,
    procedures: paperwork(m.id),
  }));
  let housing = 0;
  for (const m of moveViews) {
    for (const l of m.listings) {
      if (l.status !== "VISIT_PLANNED" || !l.visitDate || l.visitDate < addDays(today, -1) || l.visitDate > horizon) continue;
      items.push({ key: `visit:${l.id}`, kind: "VISIT", date: l.visitDate, time: l.visitTime, title: t("visit", { title: l.title }), subtitle: [l.address ?? l.district, m.title].filter(Boolean).join(" · "), due: dueStatus(l.visitDate, today), href: `/moves/${m.id}?tab=housing&listing=${l.id}` });
      housing++;
    }
    // Booking steps with a date (a payment, a signature…) of the homes still considered, overdue ones included.
    for (const l of m.listings) {
      if (!l.open) continue;
      for (const step of datedBookingSteps(normalizeBooking(l.booking))) {
        if (step.dueDate! > horizon) continue;
        items.push({ key: `booking:${l.id}:${step.id}`, kind: "HOUSING", date: step.dueDate!, title: t("bookingStep", { title: step.title }), subtitle: [l.title, m.title].join(" · "), due: dueStatus(step.dueDate!, today), href: `/moves/${m.id}?tab=housing&listing=${l.id}` });
        housing++;
      }
    }
    if (m.summary.toContact > 0 && !m.summary.chosen) {
      const n = m.summary.toContact;
      items.push({ key: `housing:${m.id}`, kind: "HOUSING", date: today, title: t("housingToContact", { count: n, move: m.title }), subtitle: t("housingDrafts"), due: dueStatus(today, today), href: `/moves/${m.id}?tab=housing` });
      housing++;
    }
  }

  // Trips of the moves in the coming days (departure, and the return of a round trip), with where the user stands.
  for (const { trip, moveId, moveTitle } of await datedTrips(addDays(today, -1), horizon)) {
    const chosen = chosenOption(trip.options);
    const where = chosen?.status === "BOOKED" ? t("tripBooked", { option: chosen.title }) : chosen ? t("tripChosen", { option: chosen.title }) : t("tripToChoose", { count: trip.options.length });
    for (const day of tripDays(trip)) {
      if (day.date < addDays(today, -1) || day.date > horizon) continue;
      const booking = chosen?.status === "BOOKED" && chosen.booking?.date === day.date ? chosen.booking : null;
      items.push({
        key: `trip:${trip.id}:${day.leg}`,
        kind: "TRIP",
        date: day.date,
        time: booking?.time ?? null,
        title: t(day.leg === "BACK" ? "tripBack" : "trip", { title: trip.title, from: trip.origin, to: trip.destination }),
        subtitle: [where, moveTitle].join(" · "),
        due: dueStatus(day.date, today),
        href: `/moves/${moveId}?tab=travel&trip=${trip.id}`,
      });
    }
  }

  // Administrative procedures without steps, with a due date (open ones, overdue included).
  for (const { procedure: p, moveTitle } of await dueProcedures(horizon)) {
    items.push({ key: `procedure:${p.id}`, kind: "PROCEDURE", date: p.dueDate!, title: p.title, subtitle: moveTitle, due: dueStatus(p.dueDate!, today), href: `/moves/${p.moveId}?tab=procedures` });
  }
  // Procedures with steps: the next step of each (dated in the coming days → with the other dated items, else in
  // the Démarches section), and the steps waiting longer than expected for an answer.
  const procedureItems: TodayItem[] = [];
  for (const e of procedureTodayEntries(openProcedures, today)) {
    const step: TodayProcedureStep = {
      kind: e.kind,
      procedureId: e.procedure.id,
      procedureTitle: e.procedure.title,
      moveId: e.procedure.moveId,
      stepId: e.step.id,
      stepTitle: e.step.title,
      position: e.index + 1,
      total: e.procedure.steps.length,
      moveTitle: e.procedure.moveTitle,
      ...(e.kind === "WAITING_TOO_LONG" ? { waitingDays: e.waitingDays, expectedDays: e.expectedDays } : {}),
    };
    const date = e.kind === "NEXT_STEP" ? e.dueDate : e.step.waitingSince;
    const item: TodayItem = {
      key: `procedure-step:${e.step.id}`,
      kind: "PROCEDURE",
      date: date ?? today,
      title: e.step.title,
      subtitle: `${e.procedure.title} · ${e.procedure.moveTitle}`,
      due: dueStatus(date ?? today, today),
      href: `/moves/${e.procedure.moveId}?tab=procedures&step=${e.step.id}`,
      meta: { procedureStep: step, dated: e.kind === "NEXT_STEP" && !!e.dueDate },
    };
    if (e.kind === "NEXT_STEP" && e.dueDate && e.dueDate <= horizon) items.push(item);
    else procedureItems.push(item);
  }
  // Waiting too long first, then the dated next steps (soonest first), then the others in the list order.
  const rank = (i: TodayItem) => ((i.meta?.procedureStep as TodayProcedureStep).kind === "WAITING_TOO_LONG" ? 0 : i.meta?.dated ? 1 : 2);
  procedureItems.sort((x, y) => rank(x) - rank(y) || (rank(x) === 1 ? x.date.localeCompare(y.date) : 0));

  const sortItems = (list: TodayItem[]) =>
    list.sort((x, y) => (x.date === y.date ? (x.time ?? "99:99").localeCompare(y.time ?? "99:99") : x.date.localeCompare(y.date)));

  const overdue = sortItems(items.filter((i) => i.date < today && i.kind !== "DECISION"));
  const dueToday = sortItems(items.filter((i) => i.date === today || (i.kind === "OUTCOME" && i.date <= today && !overdue.includes(i))));
  const upcoming = sortItems(items.filter((i) => i.date > today));

  // Waiting for an answer
  const waiting: TodayItem[] = active
    .filter((a) => a.category === "APPLIED" && !a.opp.firstResponseAt && a.opp.appliedAt)
    .map((a) => {
      const since = diffDays(today, a.opp.appliedAt!);
      return {
        key: `waiting:${a.opp.id}`,
        kind: "WAITING" as const,
        date: a.opp.appliedAt!,
        title: since === 0 ? t("appliedToday", { name: a.orgName ?? a.opp.title }) : since === 1 ? t("appliedYesterday", { name: a.orgName ?? a.opp.title }) : t("appliedAgo", { name: a.orgName ?? a.opp.title, days: since }),
        subtitle: [a.opp.title, a.opp.nextFollowUpAt ? t("nextFollowUp", { date: formatISODate(a.opp.nextFollowUpAt, "medium", settings.general.dateLocale) }) : null].filter(Boolean).join(" · "),
        due: dueStatus(a.opp.appliedAt!, today),
        opportunity: refOf(a),
        meta: { days: since, followUps: a.opp.followUpCount, nextFollowUpAt: a.opp.nextFollowUpAt, overThreshold: since >= settings.followUp.waitingThresholdDays },
      };
    })
    .sort((x, y) => x.date.localeCompare(y.date));

  // Missing documents (open DOCUMENT tasks on opportunities being prepared)
  const preSubmitIds = active.filter((a) => a.category === "TO_APPLY" || a.category === "PREPARING").map((a) => a.opp.id);
  const docTasks = preSubmitIds.length
    ? await db
        .select({ opportunityId: tasks.opportunityId, title: tasks.title })
        .from(tasks)
        .where(and(inArray(tasks.opportunityId, preSubmitIds), eq(tasks.kind, "DOCUMENT"), eq(tasks.done, false)))
    : [];
  const missingByOpp = new Map<string, string[]>();
  for (const d of docTasks) {
    if (!d.opportunityId) continue;
    missingByOpp.set(d.opportunityId, [...(missingByOpp.get(d.opportunityId) ?? []), d.title]);
  }
  const missingDocuments: TodayItem[] = [...missingByOpp.entries()]
    .map(([id, list]) => {
      const a = byId.get(id)!;
      const date = a.opp.deadline ?? addDays(today, 365);
      return {
        key: `docs:${id}`,
        kind: "DOCUMENTS" as const,
        date,
        title: `${a.opp.title}${a.orgName ? ` — ${a.orgName}` : ""}`,
        subtitle: list.join(" · "),
        due: dueStatus(date, today),
        opportunity: refOf(a),
        meta: { missing: list, hasDeadline: !!a.opp.deadline },
      };
    })
    .sort((x, y) => x.date.localeCompare(y.date));

  const [inboxCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(inboxItems)
    .where(inArray(inboxItems.status, ["NEW", "QUEUED", "PROCESSING", "READY", "FAILED"]));

  const suggestions = await listNotifications({ limit: 20 });
  const all = [...overdue, ...dueToday, ...upcoming];
  return {
    today,
    overdue,
    dueToday,
    upcoming,
    waiting,
    missingDocuments,
    procedures: procedureItems,
    moves: movesCard,
    suggestions,
    counts: {
      overdue: overdue.length,
      dueToday: dueToday.length,
      followUpsDue: all.filter((i) => i.kind === "FOLLOW_UP" && i.date <= today).length,
      interviewsUpcoming: all.filter((i) => i.kind === "INTERVIEW").length,
      deadlinesSoon: all.filter((i) => i.kind === "DEADLINE" && i.due.days <= 7).length,
      missingDocuments: missingDocuments.reduce((n, i) => n + ((i.meta?.missing as string[])?.length ?? 0), 0),
      waiting: waiting.length,
      inbox: inboxCount?.count ?? 0,
      housing,
    },
  };
}

/** Lightweight counts for the sidebar badges. */
export async function getBadgeCounts() {
  const settings = await getSettings();
  const today = todayISO(settings.general.timezone);
  const [row] = await db
    .select({
      followUps: sql<number>`count(*) filter (where ${opportunities.nextFollowUpAt} <= ${today} and not ${opportunities.followUpPaused})::int`,
      deadlines: sql<number>`count(*) filter (where ${opportunities.deadline} <= ${addDays(today, 1)} and ${opportunities.deadline} >= ${addDays(today, -30)} and ${pipelineStages.category} in ('BACKLOG','TO_APPLY','PREPARING'))::int`,
    })
    .from(opportunities)
    .innerJoin(pipelineStages, eq(pipelineStages.id, opportunities.stageId))
    .where(and(isNull(opportunities.deletedAt), isNull(opportunities.archivedAt), sql`${pipelineStages.category} not in ('WON','LOST')`));
  const [taskRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(tasks)
    .leftJoin(opportunities, eq(opportunities.id, tasks.opportunityId))
    .leftJoin(pipelineStages, eq(pipelineStages.id, opportunities.stageId))
    .where(
      and(
        eq(tasks.done, false),
        lte(tasks.dueDate, today),
        isNull(opportunities.deletedAt),
        sql`(${tasks.opportunityId} is null or (${pipelineStages.category} not in ('WON','LOST') and ${opportunities.archivedAt} is null))`,
      ),
    );
  const [inboxRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(inboxItems)
    .where(inArray(inboxItems.status, ["NEW", "QUEUED", "PROCESSING", "READY", "FAILED"]));
  const [interviewRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(interviews)
    .innerJoin(opportunities, eq(opportunities.id, interviews.opportunityId))
    .where(
      and(
        eq(interviews.status, "SCHEDULED"),
        gte(interviews.scheduledAt, new Date()),
        lte(interviews.scheduledAt, new Date(`${addDays(today, 2)}T00:00:00Z`)),
        isNull(opportunities.deletedAt),
      ),
    );
  return {
    today: (row?.followUps ?? 0) + (row?.deadlines ?? 0) + (taskRow?.count ?? 0) + (interviewRow?.count ?? 0),
    inbox: inboxRow?.count ?? 0,
  };
}
