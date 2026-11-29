import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getToday } from "@/server/services/today";
import { evaluateRulesThrottled } from "@/server/services/rules";
import { getSettings } from "@/server/services/settings";
import { TodayView } from "@/components/today/today-view";
import { listTasks } from "@/server/services/tasks";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("today");
  return { title: t("meta.title") };
}

export default async function TodayPage() {
  await evaluateRulesThrottled();
  const [data, settings, tasks] = await Promise.all([getToday(), getSettings(), listTasks({ status: "open", limit: 300 })]);
  return <TodayView data={JSON.parse(JSON.stringify(data))} tasks={JSON.parse(JSON.stringify(tasks))} userName={settings.general.userName} />;
}
