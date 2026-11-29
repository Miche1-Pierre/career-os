import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { listOrganizations } from "@/server/services/organizations";
import { OPPORTUNITY_TYPES, type OpportunityType } from "@/lib/constants";
import { emptyOpportunityInput } from "@/lib/opportunity-input";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { OpportunityForm } from "@/components/opportunities/opportunity-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("applications.meta");
  return { title: t("new") };
}

export default async function NewOpportunityPage({ searchParams }: { searchParams: Promise<{ type?: string; org?: string }> }) {
  const sp = await searchParams;
  const t = await getTranslations("applications");
  const type: OpportunityType = OPPORTUNITY_TYPES.includes(sp.type as OpportunityType) ? (sp.type as OpportunityType) : "JOB";
  const orgs = await listOrganizations({ includeArchived: true });
  const initial = emptyOpportunityInput(type);
  if (sp.org) {
    const org = orgs.find((o) => o.id === sp.org);
    if (org) Object.assign(initial, { organizationId: org.id, organizationName: org.name });
  }
  return (
    <PageContainer className="max-w-4xl">
      <PageHeader title={t("newPage.title")} description={t("newPage.description")} />
      <OpportunityForm mode="create" initial={initial} organizations={orgs.map((o) => ({ id: o.id, label: o.name, hint: o.kind === "INSTITUTION" ? t("institution") : o.city }))} />
    </PageContainer>
  );
}
