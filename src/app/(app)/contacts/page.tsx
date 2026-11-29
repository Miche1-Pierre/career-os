import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { listContacts } from "@/server/services/contacts";
import { ContactsList } from "@/components/network/contacts-list";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("network.meta");
  return { title: t("contacts") };
}

export default async function ContactsPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const { new: isNew } = await searchParams;
  const rows = await listContacts();
  return <ContactsList rows={JSON.parse(JSON.stringify(rows))} openNew={isNew === "1"} />;
}
