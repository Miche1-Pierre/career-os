import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { getOpportunity } from "@/server/services/opportunities";
import { listVersionOptions } from "@/server/services/documents";
import { listContacts } from "@/server/services/contacts";
import { listAudit } from "@/server/services/audit";
import { getSettings } from "@/server/services/settings";
import { findMoveForOpportunity } from "@/server/services/moves";
import { AppError } from "@/server/context";
import { computeSkillMatch } from "@/lib/matching";
import { resolveFollowUpInterval } from "@/lib/followups";
import { OpportunityDetailView } from "@/components/opportunities/opportunity-detail";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const t = await getTranslations("applications.meta");
  try {
    const o = await getOpportunity(id);
    return { title: o.organization ? t("detailWithOrg", { title: o.title, organization: o.organization.name }) : o.title };
  } catch {
    return { title: t("detail") };
  }
}

export default async function OpportunityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id } = await params;
  const { tab } = await searchParams;
  const opp = await getOpportunity(id).catch((e) => {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  const [versions, contacts, audit, settings, move] = await Promise.all([listVersionOptions(), listContacts(), listAudit("opportunity", id, 200), getSettings(), findMoveForOpportunity(id)]);
  const skillMatch = computeSkillMatch([...opp.skills, ...opp.technologies], settings.profile.skills);
  const t = await getTranslations("applications.followUp.interval");
  const resolved = resolveFollowUpInterval(opp, settings.followUp, { afterInterview: opp.stage.category === "INTERVIEW" });
  const interval = resolved.days <= 0 ? t("none") : t(resolved.businessDays ? "businessDays" : "days", { days: resolved.days, reason: t(`reason.${resolved.reason}`) });
  return (
    <OpportunityDetailView
      opp={JSON.parse(JSON.stringify(opp))}
      versions={JSON.parse(JSON.stringify(versions))}
      contactOptions={contacts.map((c) => ({ id: c.id, label: c.fullName, hint: c.organizationName ?? c.role }))}
      audit={JSON.parse(JSON.stringify(audit))}
      skillMatch={skillMatch}
      profileHasSkills={settings.profile.skills.length > 0}
      intervalLabel={interval}
      initialTab={tab ?? "overview"}
      move={move}
    />
  );
}
