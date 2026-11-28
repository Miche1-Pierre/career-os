"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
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

const monthsConfig = {
  applications: { label: "Candidatures envoyées", color: "var(--chart-1)" },
  added: { label: "Opportunités ajoutées", color: "var(--chart-2)" },
} satisfies ChartConfig;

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

export function AnalyticsView({ data, family, segments }: { data: Analytics; family: string; segments: { key: string; label: string }[] }) {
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
        title="Statistiques"
        description="Des chiffres objectifs : Career OS ne tire jamais de conclusions à ta place."
        actions={
          <Tabs value={family} onValueChange={(v) => set("family", v)}>
            <TabsList>
              <TabsTrigger value="ALL">Tout</TabsTrigger>
              <TabsTrigger value="JOB">Emplois</TabsTrigger>
              <TabsTrigger value="EDUCATION">Études</TabsTrigger>
            </TabsList>
          </Tabs>
        }
      />
      {data.totalTracked === 0 ? (
        family === "ALL" ? (
          <EmptyState icon={BarChart3} title="Pas encore de statistiques" description="Elles apparaissent dès que tu suis ta première candidature.">
            <Button variant="outline" asChild>
              <Link href="/applications">Voir mes candidatures</Link>
            </Button>
          </EmptyState>
        ) : (
          <EmptyState icon={BarChart3} title="Rien à compter ici" description={family === "JOB" ? "Aucun emploi, stage ou VIE suivi pour l’instant." : "Aucune formation suivie pour l’instant."}>
            <Button variant="outline" onClick={() => set("family", "ALL")}>
              Tout afficher
            </Button>
          </EmptyState>
        )
      ) : (
        <AnalyticsBody data={data} family={family} segments={segments} set={set} />
      )}
    </PageContainer>
  );
}

function AnalyticsBody({ data, family, segments, set }: { data: Analytics; family: string; segments: { key: string; label: string }[]; set: (key: string, value: string) => void }) {
  const o = data.overall;
  const { rows: segmentRows, sort, onSort } = useTableSort(data.segments, SEGMENT_COLUMNS);
  const head = { sort, onSort };
  const funnelMax = Math.max(1, o.applications);
  const funnel = [
    { label: "Candidatures envoyées", value: o.applications },
    { label: "Réponses", value: o.responses },
    { label: "Entretiens", value: o.interviews },
    { label: "Offres / admissions", value: o.offers },
    { label: "Acceptées", value: o.accepted },
  ];
  return (
    <>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat label="Candidatures envoyées" value={o.applications} hint={`${data.totalTracked} suivies au total`} />
        <Stat label="Taux de réponse" value={o.responseRate} suffix="%" hint={`${o.responses} réponse${o.responses > 1 ? "s" : ""}`} />
        <Stat label="Taux d’entretien" value={o.interviewRate} suffix="%" hint={`${o.interviews} avec entretien`} />
        <Stat label="Offres / admissions" value={o.offers} hint={o.offerRate != null ? `${o.offerRate} % des candidatures` : undefined} />
        <Stat label="Délai moyen de réponse" value={o.avgResponseDays} suffix="j" />
        <Stat label="Délai moyen avant 1er entretien" value={o.avgDaysToInterview} suffix="j" />
        <Stat label="Relances / candidature" value={o.followUpsPerApplication} hint={`${o.followUps} relance${o.followUps > 1 ? "s" : ""} envoyée${o.followUps > 1 ? "s" : ""}`} />
      </div>

      <div className="mt-8 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Par mois</CardTitle>
            <CardDescription>12 derniers mois</CardDescription>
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
            <CardTitle>Entonnoir</CardTitle>
            <CardDescription>De la candidature à la décision</CardDescription>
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
                <p className="mb-1 font-medium text-foreground">Études</p>
                {data.education.tracked} programme(s) suivi(s) · {data.education.applications} candidature(s) · {data.education.admissions} admission(s) · {data.education.rejections} refus · {data.education.waiting} en attente
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle>Répartition : {data.segmentLabel}</CardTitle>
            <CardDescription>Volumes et taux par segment (candidatures envoyées uniquement)</CardDescription>
          </div>
          <Select value={data.segmentKey} onValueChange={(v) => set("segment", v)}>
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {segments.map((s) => (
                <SelectItem key={s.key} value={s.key}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardHeader>
        <CardContent>
          {data.segments.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune candidature envoyée pour l’instant.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="text-xs">
                  <SortableHead column="key" {...head}>
                    {data.segmentLabel}
                  </SortableHead>
                  {(
                    [
                      ["applications", "Candidatures"],
                      ["responses", "Réponses"],
                      ["interviews", "Entretiens"],
                      ["offers", "Offres"],
                      ["responseRate", "Taux de réponse"],
                      ["interviewRate", "Taux d’entretien"],
                      ["avgResponseDays", "Délai moyen"],
                    ] as const
                  ).map(([column, label]) => (
                    <SortableHead key={column} column={column} {...head} align="right" className="text-right">
                      {label}
                    </SortableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {segmentRows.map((s) => (
                  <TableRow key={s.key}>
                    <TableCell className="font-medium">
                      {s.key}
                      {s.applications < 5 && <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">petit échantillon</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{s.applications}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.responses}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.interviews}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.offers}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.responseRate != null ? `${s.responseRate} %` : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.interviewRate != null ? `${s.interviewRate} %` : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.avgResponseDays != null ? `${s.avgResponseDays} j` : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <p className="mt-4 flex items-start gap-2 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" />
        Une réponse = tout retour (positif ou négatif), un entretien, une offre ou une liste d’attente. Les taux calculés sur moins de ~5 candidatures ne sont pas significatifs.
      </p>
    </>
  );
}
