import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getSettings } from "@/server/services/settings";
import { listSearches } from "@/server/services/discovery";
import { listThreads } from "@/server/chat/chat";
import { listMoves } from "@/server/services/moves";
import { firstSteps } from "@/server/services/onboarding";
import { HomeHub } from "@/components/home/home-hub";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("home");
  return { title: t("metaTitle") };
}

/** Home: where everything starts (chat bar in the middle, quick actions, saved searches, recent chats). */
export default async function HomePage() {
  const [settings, searches, threads, moves, steps] = await Promise.all([getSettings(), listSearches(), listThreads(6), listMoves(), firstSteps()]);
  const name = (settings.general.userName || settings.profile.fullName || "").split(/\s+/)[0] || null;
  return (
    <HomeHub
      name={name}
      // « Par où commencer ? » until the first own application.
      start={steps.applications === 0 ? { documents: steps.documents, demo: steps.demo } : null}
      moveId={moves[0]?.id ?? null}
      searches={searches.map((s) => ({
        id: s.id,
        name: s.name,
        domain: s.domain,
        lastRun: s.lastRun ? { startedAt: new Date(s.lastRun.startedAt).toISOString(), resultsNew: s.lastRun.resultsNew, status: s.lastRun.status } : null,
      }))}
      threads={threads.map((t) => ({ id: t.id, title: t.title, updatedAt: new Date(t.updatedAt).toISOString() }))}
    />
  );
}
