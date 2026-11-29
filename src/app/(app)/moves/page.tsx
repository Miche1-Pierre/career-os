import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { listMoves } from "@/server/services/moves";
import { opportunityOptions } from "@/server/services/opportunities";
import { MovesList } from "@/components/moves/moves-list";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("moves");
  return { title: t("meta.title") };
}

export default async function MovesPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const { new: isNew } = await searchParams;
  const [moves, opps] = await Promise.all([listMoves(), opportunityOptions({ limit: 300 })]);
  return (
    <MovesList
      moves={JSON.parse(JSON.stringify(moves))}
      autoCreate={isNew === "1"}
      opportunities={opps.map((o) => ({ id: o.id, label: o.organizationName ? `${o.organizationName} — ${o.title}` : o.title, hint: o.stageLabel }))}
    />
  );
}
