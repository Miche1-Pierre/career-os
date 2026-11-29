import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { listDocuments } from "@/server/services/documents";
import { listCvCards, listEntries } from "@/server/services/cv";
import { versionsWithThumbnail } from "@/server/services/thumbnails";
import { libraryStatus } from "@/server/storage";
import { cvBlockSchema, cvHeaderSchema, cvStyleSchema } from "@/lib/cv";
import { cvDesignSchema } from "@/lib/cv-design";
import { DocumentsLibrary, type CvCard } from "@/components/documents/documents-library";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("documents"))("meta.list") };
}

/** Every document in one place: the CVs made in the editor and the files the person added. */
export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ new?: string; archived?: string; kind?: string }> }) {
  const sp = await searchParams;
  const showArchived = sp.archived === "1";
  const [docs, library, cards, entries] = await Promise.all([listDocuments({ includeArchived: showArchived }), libraryStatus(), listCvCards(), listEntries()]);
  const thumbs = await versionsWithThumbnail(docs.flatMap((d) => (d.latest ? [d.latest] : [])));
  const cvs: CvCard[] = cards.map((c) => {
    const design = c.design ? cvDesignSchema.safeParse(c.design) : null;
    return {
      id: c.id,
      name: c.name,
      lang: c.lang,
      design: design?.success ? design.data : null,
      header: cvHeaderSchema.parse(c.header),
      sections: z.array(cvBlockSchema).catch([]).parse(c.sections),
      style: cvStyleSchema.parse(c.style ?? {}),
      documentId: c.documentId,
      updatedAt: new Date(c.updatedAt).toISOString(),
    };
  });
  return (
    <DocumentsLibrary
      docs={JSON.parse(JSON.stringify(docs))}
      cvs={cvs}
      entries={entries}
      thumbs={thumbs}
      library={library}
      openNew={sp.new === "1"}
      showArchived={showArchived}
      initialKind={sp.kind}
    />
  );
}
