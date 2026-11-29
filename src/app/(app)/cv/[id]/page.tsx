import { redirect } from "next/navigation";
import { legacyCvRedirect } from "@/lib/documents-catalog";

/** The CV editor now lives under Documents (old bookmarks and links keep working). */
export default async function LegacyCvEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(legacyCvRedirect([id]));
}
