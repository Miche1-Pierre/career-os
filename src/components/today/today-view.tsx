"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { TasksPanel } from "./tasks-panel";
import type { TaskListItem } from "@/server/services/tasks";
import Link from "next/link";
import {
  AlarmClock,
  BellRing,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  DoorOpen,
  ExternalLink,
  FileSignature,
  FileWarning,
  Home,
  Hourglass,
  Inbox,
  Landmark,
  ListTodo,
  Mail,
  MessageSquareReply,
  MapPin,
  MoreHorizontal,
  PartyPopper,
  Plane,
  Send,
  TrainFront,
  Video,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { formatISODate } from "@/lib/dates";
import type { TodayData, TodayItem, TodayMove, TodayProcedureStep } from "@/server/services/today";
import { PageContainer } from "@/components/app/page-header";
import { DueBadge, StageBadge } from "@/components/app/badges";
import { EmptyState } from "@/components/app/empty-state";
import { List, ListIcon, SectionHeader, ValueCard } from "@/components/app/sparkle";
import { useAppData } from "@/components/app/app-data";
import { useQuickImport } from "@/components/app/quick-import";
import { useAction } from "@/hooks/use-action";
import { followUpAction, updateTaskAction } from "@/app/actions/opportunities";
import { dismissNotificationAction, runNotificationAction } from "@/app/actions/settings";
import { EmailDialog } from "@/components/opportunities/email-dialog";

const KIND_ICON: Record<TodayItem["kind"], React.ComponentType<{ className?: string }>> = {
  FOLLOW_UP: MessageSquareReply,
  TASK: ListTodo,
  INTERVIEW: Video,
  OUTCOME: CalendarCheck2,
  DEADLINE: AlarmClock,
  OPENS: DoorOpen,
  DECISION: Hourglass,
  WAITING: Clock,
  DOCUMENTS: FileWarning,
  OFFER: FileSignature,
  VISIT: MapPin,
  HOUSING: Home,
  PROCEDURE: Landmark,
  TRIP: TrainFront,
};

/** "Bonjour" during the day, "Bonsoir" in the evening and at night. */
function greetingKey(userName: string) {
  const h = new Date().getHours();
  const evening = h < 5 || h >= 18;
  return userName ? (evening ? "eveningNamed" : "dayNamed") : evening ? "evening" : "day";
}

export function TodayView({ data, tasks, userName }: { data: TodayData; tasks: TaskListItem[]; userName: string }) {
  const t = useTranslations("today");
  const { dateLocale } = useAppData();
  const quickImport = useQuickImport();
  const c = data.counts;
  const stats = [
    { key: "overdue", n: c.overdue, label: t("stats.overdue"), href: "#overdue", icon: AlarmClock, variant: "warning" as const },
    { key: "followUps", n: c.followUpsDue, label: c.followUpsDue === 1 ? t("stats.followUpsOne") : t("stats.followUpsMany"), href: "#today", icon: MessageSquareReply },
    { key: "interviews", n: c.interviewsUpcoming, label: c.interviewsUpcoming === 1 ? t("stats.interviewsOne") : t("stats.interviewsMany"), href: "#upcoming", icon: Video },
    { key: "deadlines", n: c.deadlinesSoon, label: c.deadlinesSoon === 1 ? t("stats.deadlinesOne") : t("stats.deadlinesMany"), href: "#upcoming", icon: CalendarCheck2 },
    { key: "documents", n: c.missingDocuments, label: c.missingDocuments === 1 ? t("stats.documentsOne") : t("stats.documentsMany"), href: "#documents", icon: FileWarning },
    { key: "housing", n: c.housing, label: c.housing === 1 ? t("stats.housingOne") : t("stats.housingMany"), href: "#today", icon: Home },
    { key: "waiting", n: c.waiting, label: t("stats.waiting"), href: "#waiting", icon: Clock },
    { key: "inbox", n: c.inbox, label: t("stats.inbox"), href: "/inbox", icon: Inbox },
  ].filter((x) => x.n > 0);
  const nothing = !data.overdue.length && !data.dueToday.length && !data.upcoming.length && !data.waiting.length && !data.missingDocuments.length && !data.procedures.length && !data.suggestions.length && !data.moves.length;

  return (
    <PageContainer>
      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
      <div className="mb-8 space-y-1.5">
        <p className="label-sm text-muted-foreground">{formatISODate(data.today, "long", dateLocale)}</p>
        <h1 className="heading-3xl text-foreground">{t(`greeting.${greetingKey(userName)}`, { name: userName })}</h1>
        <p className="copy-base text-muted-foreground">{stats.length > 0 ? t("attention") : t("calm")}</p>
      </div>

      {data.moves.length > 0 && (
        <div className="mb-8 space-y-2">
          {data.moves.map((m) => (
            <MoveCard key={m.id} move={m} />
          ))}
        </div>
      )}

      {stats.length > 0 && (
        <div className="mb-10 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {stats.map((stat) => (
            <ValueCard key={stat.key} title={stat.label} value={stat.n} icon={stat.icon} href={stat.href} variant={stat.variant} />
          ))}
        </div>
      )}

      {nothing && (
        <EmptyState icon={PartyPopper} title={t("emptyTitle")} description={t("emptyDescription")}>
          <Button variant="highlight" onClick={() => quickImport.open()}>
            <Inbox /> {t("quickImport")}
          </Button>
        </EmptyState>
      )}

      <div className="space-y-10">
        <TodaySection id="overdue" title={t("sections.overdue")} items={data.overdue} tone="danger" />
        <TodaySection id="today" title={t("sections.today")} items={data.dueToday} tone="warning" empty={data.overdue.length || data.upcoming.length ? t("sections.nothingToday") : undefined} />
        {data.suggestions.length > 0 && <Suggestions items={data.suggestions} />}
        <TodaySection id="upcoming" title={t("sections.upcoming")} items={data.upcoming} />
        <TodaySection id="waiting" title={t("sections.waiting")} items={data.waiting} compact />
        <TodaySection id="documents" title={t("sections.documents")} items={data.missingDocuments} compact />
        <ProceduresSection items={data.procedures} />
      </div>
        </div>
        <aside className="min-w-0 xl:sticky xl:top-20 xl:self-start">
          <TasksPanel tasks={tasks} />
        </aside>
      </div>
    </PageContainer>
  );
}

/** Installation project: countdown to arrival and where the housing search stands. */
function MoveCard({ move }: { move: TodayMove }) {
  const t = useTranslations("today.move");
  const { dateLocale } = useAppData();
  const money = (n: number) => new Intl.NumberFormat(dateLocale, { style: "currency", currency: move.currency, maximumFractionDigits: 0 }).format(n);
  const d = move.daysUntilArrival;
  const facts = [
    move.chosen ? t("chosen", { title: move.chosen }) : null,
    !move.chosen && move.toContact ? t("toContact", { count: move.toContact }) : null,
    !move.chosen && move.waitingReply ? t("waitingReply", { count: move.waitingReply }) : null,
    move.visitsPlanned ? t("visits", { count: move.visitsPlanned }) : null,
    !move.chosen && move.bestSavings !== null ? t("bestSavings", { amount: money(move.bestSavings) }) : null,
    move.procedures?.open ? t("procedures", { count: move.procedures.open }) : null,
    move.procedures?.waiting ? t("proceduresWaiting", { count: move.procedures.waiting }) : null,
  ].filter(Boolean);
  return (
    <Link href={`/moves/${move.id}`} className="flex items-center gap-4 rounded-2xl border border-border bg-background px-4 py-3.5 transition-colors hover:bg-muted-background">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-highlight-50 text-highlight-700">
        <Plane className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{move.title}</p>
        <p className="truncate text-xs text-muted-foreground">{facts.length ? facts.join(" · ") : t("noHousing")}</p>
        {move.procedures?.next && <p className="truncate text-xs text-muted-foreground">{t("nextStep", { title: move.procedures.next.title })}</p>}
      </div>
      {d !== null && (
        <div className="shrink-0 text-right">
          <p className="heading-lg text-foreground tabular-nums">{d > 0 ? t("countdown", { days: d }) : d === 0 ? t("dDay") : t("arrived")}</p>
          {move.arrivalDate && <p className="text-xs text-muted-foreground">{formatISODate(move.arrivalDate, "medium", dateLocale)}</p>}
        </div>
      )}
    </Link>
  );
}

/** Paperwork: the first next steps (waiting too long first); the others are one click away, in the move. */
function ProceduresSection({ items }: { items: TodayItem[] }) {
  const t = useTranslations("today");
  const SHOWN = 5;
  const moveIds = [...new Set(items.map((i) => (i.meta?.procedureStep as TodayProcedureStep | undefined)?.moveId).filter(Boolean))];
  const more = items.length - SHOWN;
  return (
    <TodaySection id="procedures" title={t("sections.procedures")} items={items.slice(0, SHOWN)} count={items.length} compact>
      {more > 0 && (
        <Link href={moveIds.length === 1 ? `/moves/${moveIds[0]}?tab=procedures` : "/moves"} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground hover:underline">
          {t("procedureStep.more", { count: more })}
        </Link>
      )}
    </TodaySection>
  );
}

function TodaySection({
  id,
  title,
  items,
  tone,
  empty,
  compact,
  count,
  children,
}: {
  id: string;
  title: string;
  items: TodayItem[];
  tone?: "danger" | "warning";
  empty?: string;
  compact?: boolean;
  /** When only some of the items are shown. */
  count?: number;
  children?: React.ReactNode;
}) {
  if (!items.length && !empty) return null;
  return (
    <section id={id} className="scroll-mt-20 space-y-3">
      <SectionHeader title={title} count={count ?? items.length} tone={tone === "danger" ? "warning" : undefined} />
      {items.length ? (
        <List tone={tone === "danger" ? "warning" : undefined}>
          {items.map((item) => (
            <TodayRow key={item.key} item={item} compact={compact} />
          ))}
        </List>
      ) : (
        <p className="copy-sm text-muted-foreground">{empty}</p>
      )}
      {children}
    </section>
  );
}

function TodayRow({ item, compact }: { item: TodayItem; compact?: boolean }) {
  const t = useTranslations("today.row");
  const tc = useTranslations("common");
  const tp = useTranslations("today.procedureStep");
  const Icon = KIND_ICON[item.kind];
  const { run, pending } = useAction();
  // A step of an administrative procedure: the sentence is written here, in the interface language.
  const step = item.kind === "PROCEDURE" ? (item.meta?.procedureStep as TodayProcedureStep | undefined) : undefined;
  const title = step?.kind === "WAITING_TOO_LONG" ? tp("waitingTitle", { title: step.stepTitle }) : item.title;
  const subtitle = !step
    ? item.subtitle
    : step.kind === "WAITING_TOO_LONG"
      ? step.expectedDays
        ? tp("waitingSubExpected", { procedure: step.procedureTitle, days: step.waitingDays ?? 0, expected: step.expectedDays })
        : tp("waitingSub", { procedure: step.procedureTitle, days: step.waitingDays ?? 0 })
      : tp("next", { procedure: step.procedureTitle, position: step.position, total: step.total });
  const [emailOpen, setEmailOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const opp = item.opportunity;
  const href = item.href ?? (opp ? `/applications/${opp.id}${item.kind === "INTERVIEW" || item.kind === "OUTCOME" ? "?tab=interviews" : item.kind === "DOCUMENTS" ? "?tab=checklist" : ""}` : "/tasks");
  if (hidden) return null;
  const done = (fn: () => ReturnType<typeof followUpAction>, message: string) =>
    run(fn, {
      success: message,
      onSuccess: () => setHidden(true),
    });
  return (
    <div className={cn("group flex items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-muted-background", pending && "opacity-60")}>
      {item.kind === "TASK" && item.taskId ? (
        <span className="flex size-8 shrink-0 items-center justify-center">
          <Checkbox aria-label={t("markDone")} onCheckedChange={() => done(() => updateTaskAction(item.taskId!, { done: true }) as never, t("taskDone"))} />
        </span>
      ) : (
        <ListIcon icon={Icon} tone={item.due.kind === "overdue" ? "warning" : item.kind === "INTERVIEW" ? "highlight" : item.kind === "DEADLINE" ? "info" : undefined} />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link href={href} className="truncate text-sm font-medium text-foreground hover:underline">
            {title}
          </Link>
          {item.time && <span className="text-xs font-medium text-muted-foreground tabular-nums">{item.time}</span>}
          {!compact && <DueBadge date={item.date} time={item.time} />}
          {opp && !compact && item.kind !== "WAITING" && <StageBadge label={opp.stageLabel} category={opp.stageCategory} className="hidden sm:inline-flex" />}
        </div>
        {subtitle && <p className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</p>}
      </div>
      {opp && (item.kind === "FOLLOW_UP" || item.kind === "WAITING") && emailOpen && (
        <EmailDialog opportunityId={opp.id} open={emailOpen} onOpenChange={setEmailOpen} onSent={() => done(() => followUpAction(opp.id, { action: "done", channel: "EMAIL" }), t("followUpLogged"))} />
      )}
      <div className="flex shrink-0 items-center gap-1.5">
        {item.kind === "FOLLOW_UP" && opp && (
          <>
            <Button size="xs" variant="outline" onClick={() => setEmailOpen(true)} className="hidden sm:inline-flex">
              <Mail /> {t("draft")}
            </Button>
            <Button size="xs" onClick={() => done(() => followUpAction(opp.id, { action: "done" }), t("followUpLoggedNext"))}>
              <Send /> {t("done")}
            </Button>
          </>
        )}
        {item.kind === "INTERVIEW" && item.meetingUrl && (
          <Button size="xs" variant="outline" asChild>
            <a href={item.meetingUrl} target="_blank" rel="noopener noreferrer">
              <Video /> {t("join")}
            </a>
          </Button>
        )}
        {item.kind === "WAITING" && opp && (
          <Button size="xs" variant="outline" onClick={() => setEmailOpen(true)}>
            <Mail /> {t("followUp")}
          </Button>
        )}
        {item.kind === "WAITING" && (item.meta?.overThreshold as boolean) && (
          <span className="hidden text-xs font-medium text-info-800 tabular-nums sm:inline">{t("days", { days: String(item.meta?.days) })}</span>
        )}
        {(item.kind === "FOLLOW_UP" || item.kind === "TASK") && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-xs" variant="ghost-secondary" aria-label={t("moreActions")}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {item.kind === "FOLLOW_UP" && opp && (
                <>
                  <DropdownMenuLabel>{t("snooze")}</DropdownMenuLabel>
                  {[1, 3, 7, 14].map((d) => (
                    <DropdownMenuItem key={d} onClick={() => done(() => followUpAction(opp.id, { action: "snooze", days: d }), t("snoozed", { days: d }))}>
                      {t("plusDays", { days: d })}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => done(() => followUpAction(opp.id, { action: "pause" }), t("paused"))}>{t("pause")}</DropdownMenuItem>
                </>
              )}
              {item.kind === "TASK" && item.taskId && (
                <>
                  <DropdownMenuLabel>{t("postpone")}</DropdownMenuLabel>
                  {[1, 3, 7].map((d) => (
                    <DropdownMenuItem
                      key={d}
                      onClick={() => {
                        const next = new Date(`${item.date > new Date().toISOString().slice(0, 10) ? item.date : new Date().toISOString().slice(0, 10)}T12:00:00Z`);
                        next.setUTCDate(next.getUTCDate() + d);
                        done(() => updateTaskAction(item.taskId!, { dueDate: next.toISOString().slice(0, 10) }) as never, t("postponed"));
                      }}
                    >
                      {t("plusDays", { days: d })}
                    </DropdownMenuItem>
                  ))}
                </>
              )}
              {opp && (
                <DropdownMenuItem asChild>
                  <Link href={`/applications/${opp.id}`}>
                    <ExternalLink /> {tc("open")}
                  </Link>
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  );
}

function Suggestions({ items }: { items: TodayData["suggestions"] }) {
  const t = useTranslations("today");
  const tc = useTranslations("common");
  const { run } = useAction();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const visible = items.filter((n) => !hidden.has(n.id));
  if (!visible.length) return null;
  const hide = (id: string) => setHidden((s) => new Set(s).add(id));
  return (
    <section className="space-y-3">
      <SectionHeader title={t("sections.suggestions")} count={visible.length} countVariant="highlight" />
      <List>
        {visible.map((n) => (
          <div key={n.id} className="flex items-center gap-3 px-4 py-3">
            <ListIcon icon={BellRing} tone="highlight" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-foreground">{n.title}</p>
              {n.body && <p className="mt-0.5 text-xs text-muted-foreground">{n.body}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {n.action?.type === "SET_STATUS" && (
                <Button size="xs" variant="outline" onClick={() => run(() => runNotificationAction(n.id, n.action!), { success: t("suggestions.done"), onSuccess: () => hide(n.id) })}>
                  <CheckCircle2 /> {n.action.label}
                </Button>
              )}
              {n.action?.type === "OPEN_OPPORTUNITY" && (
                <Button size="xs" variant="outline" asChild>
                  <Link href={`/applications/${String(n.action.payload?.opportunityId)}?tab=interviews`}>{n.action.label}</Link>
                </Button>
              )}
              {n.entityType === "opportunity" && n.entityId && !n.action && (
                <Button size="xs" variant="ghost-secondary" asChild>
                  <Link href={`/applications/${n.entityId}`}>{tc("open")}</Link>
                </Button>
              )}
              <Button size="icon-xs" variant="ghost-secondary" aria-label={t("suggestions.dismiss")} onClick={() => run(() => dismissNotificationAction(n.id), { onSuccess: () => hide(n.id) })}>
                <X />
              </Button>
            </div>
          </div>
        ))}
      </List>
    </section>
  );
}
