"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Briefcase, CalendarClock, Flag, GraduationCap, Hourglass, LayoutDashboard, MessageSquareReply, PartyPopper, Plus, Target, ThumbsDown } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { DueBadge } from "@/components/app/badges";
import { ValueCard } from "@/components/app/sparkle";
import { useAppData } from "@/components/app/app-data";
import { EmptyState } from "@/components/app/empty-state";
import { useQuickImport } from "@/components/app/quick-import";
import type { MapPlacesResult } from "@/server/services/map-places";
import { PlacesMap } from "./places-map";
import { formatInstant } from "@/lib/dates";
import type { getDashboard } from "@/server/services/analytics";
import type { TodayItem } from "@/server/services/today";

type Dashboard = Awaited<ReturnType<typeof getDashboard>>;

export function DashboardView({ data, upcoming, overdue, places }: { data: Dashboard; upcoming: TodayItem[]; overdue: number; places: MapPlacesResult }) {
  const t = useTranslations("dashboard");
  const tl = useTranslations("labels");
  const { timezone, dateLocale } = useAppData();
  const quickImport = useQuickImport();
  const chartConfig = {
    jobs: { label: tl("family.JOB"), color: "var(--chart-1)" },
    education: { label: tl("family.EDUCATION"), color: "var(--chart-2)" },
  } satisfies ChartConfig;
  const pipeline = data.pipeline.map((p) => ({ ...p, label: tl(`stageCategory.${p.category}`) }));
  const k = data.kpis;
  const delta = k.appliedThisMonth - k.appliedLastMonth;
  return (
    <PageContainer wide>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Button variant="outline" asChild>
            <Link href="/analytics">
              {t("detailedStats")} <ArrowRight />
            </Link>
          </Button>
        }
      />

      {data.total === 0 && (
        <EmptyState icon={LayoutDashboard} title={t("empty.title")} description={t("empty.description")} className="mb-6 surface py-10">
          <Button variant="highlight" onClick={() => quickImport.open()}>
            <Plus /> {t("empty.add")}
          </Button>
        </EmptyState>
      )}

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <ValueCard title={t("kpi.active")} value={k.active} icon={Briefcase} href="/applications?closed=0" subtitle={t("kpi.activeSubtitle", { jobs: k.jobsActive, education: k.educationActive })} />
        <ValueCard
          title={t("kpi.appliedThisMonth")}
          value={k.appliedThisMonth}
          icon={delta >= 0 ? ArrowUpRight : ArrowDownRight}
          subtitle={t("kpi.lastMonth", { count: k.appliedLastMonth })}
        />
        <ValueCard title={t("kpi.interviewsUpcoming")} value={k.interviewsUpcoming} icon={CalendarClock} href="/calendar" variant={k.interviewsUpcoming ? "highlight" : "default"} />
        <ValueCard title={t("kpi.followUpsDue")} value={k.followUpsDue} icon={MessageSquareReply} href="/today" variant={k.followUpsDue ? "warning" : "default"} />
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 lg:grid-cols-4">
        <ValueCard title={t("kpi.pending")} value={k.pending} icon={Hourglass} href="/applications?categories=APPLIED" variant="white" />
        <ValueCard
          title={t("kpi.deadlinesSoon")}
          value={k.deadlinesSoon}
          icon={Flag}
          href="/applications?sort=deadline&closed=0"
          variant={k.deadlinesSoon ? "info" : "white"}
          subtitle={k.overdueDeadlines ? t("kpi.overdueDeadlines", { count: k.overdueDeadlines }) : undefined}
        />
        <ValueCard title={t("kpi.offers")} value={k.offers} icon={PartyPopper} href="/applications?categories=OFFER,WON" variant="white" />
        <ValueCard title={t("kpi.rejections")} value={k.rejections} icon={ThumbsDown} href="/applications?stages=REJECTED" variant="white" />
      </div>

      <div className="mt-8 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>{t("pipeline.title")}</CardTitle>
            <CardDescription>{t("pipeline.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={chartConfig} className="h-64 w-full">
              <BarChart data={pipeline} margin={{ left: -20 }}>
                <CartesianGrid vertical={false} stroke="var(--separator)" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={12} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Bar dataKey="jobs" stackId="a" fill="var(--color-jobs)" radius={[0, 0, 6, 6]} />
                <Bar dataKey="education" stackId="a" fill="var(--color-education)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t("upcoming.title")}</CardTitle>
            <CardDescription>{overdue ? t("upcoming.descriptionOverdue", { count: overdue }) : t("upcoming.description")}</CardDescription>
          </CardHeader>
          <CardContent className="px-2">
            {upcoming.length === 0 && <p className="px-3 text-sm text-muted-foreground">{t("upcoming.none")}</p>}
            <div className="flex flex-col gap-0.5">
              {upcoming.map((i) => (
                <Link
                  key={i.key}
                  href={i.opportunity ? `/applications/${i.opportunity.id}` : "/today"}
                  className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 transition-colors hover:bg-primary-100"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-foreground">{i.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{i.subtitle}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {i.time && <span className="text-xs font-medium text-muted-foreground tabular-nums">{i.time}</span>}
                    <DueBadge date={i.date} />
                  </span>
                </Link>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Target className="size-4 text-muted-foreground" /> {t("goals.title")}
            </CardTitle>
            <CardAction>
              <Button variant="ghost-secondary" size="xs" asChild>
                <Link href="/settings/goals">{t("goals.manage")}</Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="space-y-5">
            {data.goals.length === 0 && <p className="text-sm text-muted-foreground">{t("goals.none")}</p>}
            {data.goals.map((g) => (
              <div key={g.goal.id} className="space-y-2">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-medium text-foreground">{g.goal.title}</span>
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">
                    {g.current} / {g.goal.target}
                  </span>
                </div>
                <Progress value={g.percent} />
              </div>
            ))}
          </CardContent>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>{t("recent.title")}</CardTitle>
          </CardHeader>
          <CardContent className="px-2">
            {data.recent.length === 0 && <p className="px-3 text-sm text-muted-foreground">{t("recent.none")}</p>}
            <ul className="flex flex-col gap-0.5">
              {data.recent.map(({ event, opportunityTitle, organizationName }) => (
                <li key={event.id}>
                  <Link
                    href={event.opportunityId ? `/applications/${event.opportunityId}` : "/applications"}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 transition-colors hover:bg-primary-100"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-foreground">{event.title}</span>
                      {event.opportunityId && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {organizationName ? `${organizationName} · ` : ""}
                          {opportunityTitle}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
                      {formatInstant(event.occurredAt, { timeZone: timezone, locale: dateLocale, style: "dayMonth" })}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
      <PlacesMap initial={places} />
      <p className="mt-6 flex items-center gap-1.5 text-xs text-faint">
        <GraduationCap className="size-3.5" /> {t("footnote")}
      </p>
    </PageContainer>
  );
}
