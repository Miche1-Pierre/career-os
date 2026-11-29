import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getAnalytics, SEGMENTS, type SegmentKey } from "@/server/services/analytics";
import { AnalyticsView } from "@/components/analytics/analytics-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("analytics.meta");
  return { title: t("title") };
}

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ family?: string; segment?: string }> }) {
  const sp = await searchParams;
  const family = sp.family === "JOB" || sp.family === "EDUCATION" ? sp.family : "ALL";
  const segment = (Object.keys(SEGMENTS) as SegmentKey[]).includes(sp.segment as SegmentKey) ? (sp.segment as SegmentKey) : "source";
  const data = await getAnalytics({ family, segment });
  return <AnalyticsView data={JSON.parse(JSON.stringify(data))} family={family} segments={Object.keys(SEGMENTS)} />;
}
