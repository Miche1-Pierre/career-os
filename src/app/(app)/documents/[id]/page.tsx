import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { getDocument } from "@/server/services/documents";
import { listVariants } from "@/server/services/cv";
import { versionsWithThumbnail } from "@/server/services/thumbnails";
import { AppError } from "@/server/context";
import { DocumentDetailView } from "@/components/documents/document-detail";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("documents"))("meta.detail") };
}

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getDocument(id).catch((e) => {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  // A CV exported from the editor: the page offers to go back to editing it.
  const [variants, thumbs] = await Promise.all([listVariants(), versionsWithThumbnail(data.versions)]);
  const cvId = variants.find((v) => v.documentId === id)?.id ?? null;
  return <DocumentDetailView data={JSON.parse(JSON.stringify(data))} cvId={cvId} thumbs={thumbs} />;
}
