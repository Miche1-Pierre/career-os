"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { BarChart3, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/app/empty-state";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { ValueCard } from "@/components/app/sparkle";
import { SortableHead, useTableSort, type SortColumn } from "@/components/app/sortable-table";
import type { getAnalytics } from "@/server/services/analytics";

type Analytics = Awaited<ReturnType<typeof getAnalytics>>;
type Segment = Analytics["segments"][number];

type SegmentColumn = "key" | "applications" | "responses" | "interviews" | "offers" | "responseRate" | "interviewRate" | "avgResponseDays";
const SEGMENT_COLUMNS: Record<SegmentColumn, SortColumn<Segment>> = {
  key: { value: (s) => s.key },
  applications: { value: (s) => s.applications, firstDir: "desc" },
  responses: { value: (s) => s.responses, firstDir: "desc" },
  interviews: { value: (s) => s.interviews, firstDir: "desc" },
  offers: { value: (s) => s.offers, firstDir: "desc" },
  responseRate: { value: (s) => s.responseRate, firstDir: "desc" },
  interviewRate: { value: (s) => s.interviewRate, firstDir: "desc" },
  avgResponseDays: { value: (s) => s.avgResponseDays },
};

const SEGMENT_KEYS = ["source", "type", "industry", "country", "remote", "cv", "size", "tag"] as const;
type SegmentKey = (typeof SEGMENT_KEYS)[number];
const isSegmentKey = (value: string): value is SegmentKey => (SEGMENT_KEYS as readonly string[]).includes(value);

function Stat({ label, value, suffix, hint }: { label: string; value: number | null; suffix?: string; hint?: string }) {
  return (
    <ValueCard
      title={label}
      value={
        <>
          {value == null ? "—" : value}
          {value != null && suffix && <span className="ml-0.5 text-base font-normal text-muted-foreground">{suffix}</span>}
        </>
      }
      subtitle={hint}
    />
  );
}

export function AnalyticsView({ data, family, segments }: { data: Analytics; family: string; segments: string[] }) {
  const t = useTranslations("analytics");
  const tl = useTranslations("labels");
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const set = (key: string, value: string) => {
    const params = new URLSearchParams(sp.toString());
    params.set(key, value);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };
  return (
    <PageContainer wide>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Tabs value={family} onValueChange={(v) => set("family", v)}>
            <TabsList>
              <TabsTrigger value="ALL">{t("all")}</TabsTrigger>
              <TabsTrigger value="JOB">{tl("family.JOB")}</TabsTrigger>
              <TabsTrigger value="EDUCATION">{tl("family.EDUCATION")}</TabsTrigger>
            </TabsList>
          </Tabs>
        }
      />
      {data.totalTracked === 0 ? (
        family === "ALL" ? (
          <EmptyState icon={BarChart3} title={t("empty.title")} description={t("empty.description")}>
            <Button variant="outline" asChild>
              <Link href="/applications">{t("empty.action")}</Link>
            </Button>
          </EmptyState>
        ) : (
          <EmptyState icon={BarChart3} title={t("emptyFamily.title")} description={family === "JOB" ? t("emptyFamily.job") : t("emptyFamily.education")}>
            <Button variant="outline" onClick={() => set("family", "ALL")}>
              {t("emptyFamily.showAll")}
            </Button>
          </EmptyState>
        )
      ) : (
        <AnalyticsBody data={data} family={family} segments={segments} set={set} />
      )}
    </PageContainer>
  );
}

function AnalyticsBody({ data, family, segments, set }: { data: Analytics; family: string; segments: string[]; set: (key: string, value: string) => void }) {
  const t = useTranslations("analytics");
  const tl = useTranslations("labels");
  const segmentName = (key: string) => (isSegmentKey(key) ? t(`segments.${key}`) : key);
  const monthsConfig = {
    applications: { label: t("months.applications"), color: "var(--chart-1)" },
    added: { label: t("months.added"), color: "var(--chart-2)" },
  } satisfies ChartConfig;
  const o = data.overall;
  const { rows: segmentRows, sort, onSort } = useTableSort(data.segments, SEGMENT_COLUMNS);
  const head = { sort, onSort };
  const funnelMax = Math.max(1, o.applications);
  const funnel = [
    { label: t("funnel.applications"), value: o.applications },
    { label: t("funnel.responses"), value: o.responses },
    { label: t("funnel.interviews"), value: o.interviews },
    { label: t("funnel.offers"), value: o.offers },
    { label: t("funnel.accepted"), value: o.accepted },
  ];
  return (
    <>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat label={t("stats.applications")} value={o.applications} hint={t("stats.trackedHint", { count: data.totalTracked })} />
        <Stat label={t("stats.responseRate")} value={o.responseRate} suffix="%" hint={t("stats.responsesHint", { count: o.responses })} />
        <Stat label={t("stats.interviewRate")} value={o.interviewRate} suffix="%" hint={t("stats.interviewsHint", { count: o.interviews })} />
        <Stat label={t("stats.offers")} value={o.offers} hint={o.offerRate != null ? t("stats.offerRateHint", { rate: o.offerRate }) : undefined} />
        <Stat label={t("stats.avgResponse")} value={o.avgResponseDays} suffix={t("stats.daysSuffix")} />
        <Stat label={t("stats.avgToInterview")} value={o.avgDaysToInterview} suffix={t("stats.daysSuffix")} />
        <Stat label={t("stats.followUps")} value={o.followUpsPerApplication} hint={t("stats.followUpsHint", { count: o.followUps })} />
      </div>

      <div className="mt-8 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>{t("byMonth")}</CardTitle>
            <CardDescription>{t("last12")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={monthsConfig} className="h-64 w-full">
              <BarChart data={data.months} margin={{ left: -20 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Bar dataKey="applications" fill="var(--color-applications)" radius={4} />
                <Bar dataKey="added" fill="var(--color-added)" radius={4} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t("funnelTitle")}</CardTitle>
            <CardDescription>{t("funnelDescription")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {funnel.map((f) => (
              <div key={f.label} className="space-y-1">
                <div className="flex justify-between text-sm">
                  <span>{f.label}</span>
                  <span className="tabular-nums">{f.value}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-highlight-500" style={{ width: `${(f.value / funnelMax) * 100}%` }} />
                </div>
              </div>
            ))}
            {family !== "JOB" && data.education.tracked > 0 && (
              <div className="rounded-lg border p-3 text-xs text-muted-foreground">
                <p className="mb-1 font-medium text-foreground">{tl("family.EDUCATION")}</p>
                {t("educationSummary", {
                  tracked: data.education.tracked,
                  applications: data.education.applications,
                  admissions: data.education.admissions,
                  rejections: data.education.rejections,
                  waiting: data.education.waiting,
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle>{t("breakdown.title", { segment: segmentName(data.segmentKey) })}</CardTitle>
            <CardDescription>{t("breakdown.description")}</CardDescription>
          </div>
          <Select value={data.segmentKey} onValueChange={(v) => set("segment", v)}>
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {segments.map((key) => (
                <SelectItem key={key} value={key}>
                  {segmentName(key)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardHeader>
        <CardContent>
          {data.segments.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("breakdown.none")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="text-xs">
                  <SortableHead column="key" {...head}>
                    {segmentName(data.segmentKey)}
                  </SortableHead>
                  {(
                    ["applications", "responses", "interviews", "offers", "responseRate", "interviewRate", "avgResponseDays"] as const
                  ).map((column) => (
                    <SortableHead key={column} column={column} {...head} align="right" className="text-right">
                      {t(`columns.${column}`)}
                    </SortableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {segmentRows.map((s) => (
                  <TableRow key={s.key}>
                    <TableCell className="font-medium">
                      {s.key}
                      {s.applications < 5 && <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">{t("breakdown.smallSample")}</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{s.applications}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.responses}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.interviews}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.offers}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.responseRate != null ? t("percent", { value: s.responseRate }) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.interviewRate != null ? t("percent", { value: s.interviewRate }) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.avgResponseDays != null ? t("days", { value: s.avgResponseDays }) : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <p className="mt-4 flex items-start gap-2 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" />
        {t("footnote")}
      </p>
    </>
  );
}
