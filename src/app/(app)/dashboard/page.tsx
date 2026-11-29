import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDashboard } from "@/server/services/analytics";
import { getToday } from "@/server/services/today";
import { getMapPlaces } from "@/server/services/map-places";
import { DashboardView } from "@/components/dashboard/dashboard-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard.meta");
  return { title: t("title") };
}

export default async function DashboardPage() {
  const [dashboard, today, places] = await Promise.all([getDashboard(), getToday({ horizonDays: 14 }), getMapPlaces()]);
  const upcoming = [...today.dueToday, ...today.upcoming].filter((i) => i.kind === "INTERVIEW" || i.kind === "DEADLINE" || i.kind === "OPENS" || i.kind === "DECISION").slice(0, 8);
  return <DashboardView data={JSON.parse(JSON.stringify(dashboard))} upcoming={JSON.parse(JSON.stringify(upcoming))} overdue={today.counts.overdue} places={places} />;
}
