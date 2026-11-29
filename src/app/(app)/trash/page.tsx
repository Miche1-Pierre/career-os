import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { listOpportunities } from "@/server/services/opportunities";
import { listOrganizations } from "@/server/services/organizations";
import { listContacts } from "@/server/services/contacts";
import { listDocuments } from "@/server/services/documents";
import { TrashView } from "@/components/app/trash-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app.trash");
  return { title: t("metaTitle") };
}

export default async function TrashPage() {
  const t = await getTranslations("app.trash");
  const [opps, orgs, contacts, docs] = await Promise.all([
    listOpportunities({ deleted: true, limit: 500 }),
    listOrganizations({ deleted: true }),
    listContacts({ deleted: true }),
    listDocuments({ deleted: true, withStatus: false }),
  ]);
  const items = [
    ...opps.map((o) => ({ type: "opportunity" as const, id: o.id, title: o.title, subtitle: o.organization?.name ?? null, deletedAt: o.deletedAt })),
    ...orgs.map((o) => ({ type: "organization" as const, id: o.id, title: o.name, subtitle: o.kind === "INSTITUTION" ? t("institution") : t("company"), deletedAt: o.deletedAt })),
    ...contacts.map((c) => ({ type: "contact" as const, id: c.id, title: c.fullName, subtitle: c.organizationName, deletedAt: c.deletedAt })),
    ...docs.map((d) => ({ type: "document" as const, id: d.id, title: d.name, subtitle: t("versions", { count: d.versions.length }), deletedAt: d.deletedAt })),
  ].sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
  return <TrashView items={JSON.parse(JSON.stringify(items))} />;
}
