import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { convertedTarget, getInboxItem, storedResult } from "@/server/services/inbox";
import { listOrganizations } from "@/server/services/organizations";
import { opportunityOptions } from "@/server/services/opportunities";
import { listMoves } from "@/server/services/moves";
import { getSettings } from "@/server/services/settings";
import { AppError } from "@/server/context";
import { draftFromCapture } from "@/lib/capture-mapping";
import { CaptureReview } from "@/components/inbox/capture-review";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("inbox"))("meta.review") };
}

export default async function InboxItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const item = await getInboxItem(id).catch((e) => {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  const [orgs, opps, moves, settings, filed, t] = await Promise.all([
    listOrganizations({ includeArchived: true }),
    opportunityOptions({ limit: 300 }),
    listMoves(),
    getSettings(),
    item.status === "CONVERTED" ? convertedTarget(item) : null,
    getTranslations("inbox"),
  ]);
  const result = storedResult(item);
  const draft = result ? draftFromCapture(result, item, { timeZone: settings.general.timezone, by: item.resultMeta?.by === "CLAUDE" ? "CLAUDE" : "AI" }) : null;
  return (
    <CaptureReview
      item={JSON.parse(JSON.stringify(item))}
      result={result ? JSON.parse(JSON.stringify(result)) : null}
      draft={draft ? JSON.parse(JSON.stringify(draft)) : null}
      organizations={orgs.map((o) => ({ id: o.id, label: o.name, hint: o.kind === "INSTITUTION" ? t("review.institution") : o.city }))}
      opportunities={opps.map((o) => ({ id: o.id, label: o.organizationName ? `${o.organizationName} — ${o.title}` : o.title, hint: o.stageLabel }))}
      moves={moves.map((m) => ({ id: m.id, title: m.title, city: m.city, country: m.country, currency: m.currency }))}
      filed={filed}
    />
  );
}
