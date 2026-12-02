import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, useTempStorage } from "./helpers/db";
import { USER } from "@/server/context";
import { DOCUMENT_KINDS, type DocumentKind } from "@/lib/constants";
import {
  ALL_KINDS_GROUPED,
  CV_SECTION_HREF,
  DOCUMENT_GROUPS,
  MAX_THUMB_BYTES,
  buildCatalog,
  countByGroup,
  cvEditorHref,
  extensionLabel,
  fileFamilyOf,
  groupCatalog,
  groupOfKind,
  isCvEditorPath,
  isThumbnailKey,
  parseKindFilter,
  previewKindOf,
  sniffImageType,
  thumbnailKey,
  thumbnailUrl,
} from "@/lib/documents-catalog";
import { LEGACY_REDIRECTS, resolveLegacyRedirect } from "@/lib/legacy-routes";

const SHA = "a".repeat(64);
const doc = (id: string, kind: DocumentKind, createdAt: string | null, name = id) => ({ id, kind, name, tags: [], archivedAt: null, latest: createdAt ? { fileName: `${name}.pdf`, createdAt } : null });
const cv = (id: string, documentId: string | null, updatedAt: string) => ({ id, name: id, documentId, updatedAt });

describe("kind groups", () => {
  it("puts every document kind in exactly one group (contracts included)", () => {
    expect(ALL_KINDS_GROUPED).toBe(true);
    const all = DOCUMENT_GROUPS.flatMap((g) => g.kinds as readonly string[]);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual([...DOCUMENT_KINDS].sort());
    expect(groupOfKind("CONTRACT")).toBe("admin");
    expect(groupOfKind("ID_DOCUMENT")).toBe("admin");
    expect(groupOfKind("DIPLOMA")).toBe("academic");
    expect(groupOfKind("SOMETHING_NEW")).toBe("other");
  });

  it("reads the ?kind= filter of the page, anything unknown meaning everything", () => {
    expect(parseKindFilter("cv")).toBe("cv");
    expect(parseKindFilter("academic")).toBe("academic");
    expect(parseKindFilter("CV")).toBe("all");
    expect(parseKindFilter("../etc")).toBe("all");
    expect(parseKindFilter(undefined)).toBe("all");
    expect(parseKindFilter(null)).toBe("all");
  });
});

describe("catalog", () => {
  const docs = [
    doc("exported", "CV", "2026-11-20T10:00:00Z", "CV · Produit"),
    doc("uploaded-cv", "CV", "2026-10-01T10:00:00Z"),
    doc("letter", "COVER_LETTER", "2026-11-25T10:00:00Z"),
    doc("contract", "CONTRACT", "2026-09-01T10:00:00Z"),
    doc("empty", "DIPLOMA", null),
  ];
  const cvs = [cv("editor-cv", "exported", "2026-11-28T09:00:00.000Z"), cv("never-exported", null, "2026-08-01T09:00:00.000Z"), cv("lost-doc", "deleted-doc", "2026-07-01T09:00:00.000Z")];

  it("shows a CV of the editor and the PDFs exported from it as one card", () => {
    const items = buildCatalog(docs, cvs);
    expect(items.filter((i) => i.doc?.id === "exported")).toHaveLength(1);
    const merged = items.find((i) => i.type === "cv" && i.cv.id === "editor-cv");
    expect(merged).toMatchObject({ type: "cv", group: "cv", doc: { id: "exported" } });
    expect(items.find((i) => i.type === "cv" && i.cv.id === "never-exported")?.doc).toBeNull();
    // A CV whose document is gone (deleted, archived and hidden) still has its card.
    expect(items.find((i) => i.type === "cv" && i.cv.id === "lost-doc")?.doc).toBeNull();
    // An uploaded CV (not made in the editor) is a document of the CV group.
    expect(items.find((i) => i.key === "doc:uploaded-cv")).toMatchObject({ type: "doc", group: "cv" });
    expect(items).toHaveLength(7);
  });

  it("groups in the order of the sections, most recent first, empty groups left out", () => {
    const groups = groupCatalog(buildCatalog(docs, cvs));
    expect(groups.map((g) => g.key)).toEqual(["cv", "coverLetters", "academic", "admin"]);
    expect(groups[0].items.map((i) => i.key)).toEqual(["cv:editor-cv", "doc:uploaded-cv", "cv:never-exported", "cv:lost-doc"]);
    expect(groupCatalog(buildCatalog(docs, cvs), "admin").map((g) => g.key)).toEqual(["admin"]);
    expect(groupCatalog(buildCatalog(docs, cvs), "portfolio")).toEqual([]);
  });

  it("counts the items of each group for the filter chips", () => {
    const counts = countByGroup(buildCatalog(docs, cvs));
    expect(counts).toMatchObject({ cv: 4, coverLetters: 1, academic: 1, admin: 1, certificates: 0, portfolio: 0, other: 0 });
  });
});

describe("previews", () => {
  it("knows which files can be drawn, shown, read or only represented by an icon", () => {
    expect(previewKindOf("CV.PDF")).toBe("pdf");
    expect(previewKindOf("diplome.jpeg")).toBe("image");
    expect(previewKindOf("notes.md")).toBe("text");
    expect(previewKindOf("lettre.docx")).toBe("other");
    expect(previewKindOf(null)).toBe("other");
    expect(fileFamilyOf("slides.pptx")).toBe("slides");
    expect(fileFamilyOf("budget.ods")).toBe("sheet");
    expect(fileFamilyOf("message.eml")).toBe("email");
    expect(fileFamilyOf("lettre.odt")).toBe("word");
    expect(extensionLabel("Lettre Roche.docx")).toBe("DOCX");
    expect(extensionLabel("sans-extension")).toBe("");
  });

  it("keys a thumbnail on the version's content, its width and how it was drawn", () => {
    // Revision 2: scans drawn with the decoders of the official PDF.js (older pictures of scans were almost blank).
    expect(thumbnailKey({ checksum: SHA })).toBe(`${SHA}-w480-r2`);
    expect(thumbnailKey({ checksum: SHA.toUpperCase() })).toBe(`${SHA}-w480-r2`);
    expect(thumbnailKey({ checksum: SHA }, 2)).not.toBe(thumbnailKey({ checksum: SHA }, 1));
    expect(thumbnailKey({ checksum: SHA }, 1, 240)).toBe(`${SHA}-w240-r1`);
    expect(thumbnailKey({ checksum: null })).toBeNull();
    expect(thumbnailKey({ checksum: "../../etc/passwd" })).toBeNull();
    expect(isThumbnailKey(`${SHA}-w480-r1`)).toBe(true);
    expect(isThumbnailKey(`${SHA}-w480-r1/../x`)).toBe(false);
    expect(isThumbnailKey("abc")).toBe(false);
    expect(thumbnailUrl("v1")).toBe("/api/files/versions/v1/thumb?r=2");
  });

  it("recognises JPEG, PNG and WebP pictures, nothing else", () => {
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe("image/jpeg");
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
    expect(sniffImageType(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(sniffImageType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(sniffImageType(new TextEncoder().encode("%PDF-1.4"))).toBeNull();
    expect(sniffImageType(new Uint8Array())).toBeNull();
  });
});

describe("addresses", () => {
  it("sends the old /cv addresses to Documents (same places as the app's own links)", () => {
    const id = "3f0e6a52-1111-4222-8333-944455556666";
    expect(resolveLegacyRedirect("/cv")).toBe(CV_SECTION_HREF);
    expect(resolveLegacyRedirect("/cv/")).toBe(CV_SECTION_HREF);
    expect(CV_SECTION_HREF).toBe("/documents?kind=cv");
    expect(resolveLegacyRedirect(`/cv/${id}`)).toBe(cvEditorHref(id));
    expect(resolveLegacyRedirect("/documents/cv")).toBe(CV_SECTION_HREF);
    expect(cvEditorHref("a b")).toBe("/documents/cv/a%20b");
    // Pages that did not move are left alone.
    expect(resolveLegacyRedirect(`/documents/cv/${id}`)).toBeNull();
    expect(resolveLegacyRedirect("/documents")).toBeNull();
    expect(resolveLegacyRedirect(`/cv/${id}/extra`)).toBeNull();
    expect(resolveLegacyRedirect("/cvs")).toBeNull();
    expect(LEGACY_REDIRECTS.every((r) => r.permanent === false)).toBe(true);
  });

  it("recognises the editor (full screen, no chat bar) but not the documents pages", () => {
    expect(isCvEditorPath("/documents/cv/3f0e6a52-1111-4222-8333-944455556666")).toBe(true);
    expect(isCvEditorPath("/documents/cv")).toBe(false);
    expect(isCvEditorPath("/documents/3f0e6a52-1111-4222-8333-944455556666")).toBe(false);
    expect(isCvEditorPath("/documents")).toBe(false);
  });
});

describe("thumbnail cache (server)", () => {
  let thumbs: typeof import("@/server/services/thumbnails");
  let documents: typeof import("@/server/services/documents");
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
  const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);

  beforeAll(async () => {
    useTempStorage();
    await createTestDb();
    thumbs = await import("@/server/services/thumbnails");
    documents = await import("@/server/services/documents");
  });

  const newVersion = async (name: string, fileName: string, content: Buffer) => {
    const d = await documents.createDocument({ name, kind: "CV" }, USER);
    return documents.addVersionFromUpload(d.id, { buffer: content, fileName }, USER);
  };

  it("keeps a picture sent by the browser and gives it back", async () => {
    const v = await newVersion("CV", "cv.pdf", pdf("one"));
    expect(await thumbs.readThumbnail(v.id)).toBeNull();
    expect(await thumbs.versionsWithThumbnail([v])).toEqual([]);
    expect(await thumbs.saveThumbnail(v.id, jpeg)).toEqual({ saved: true });
    const back = await thumbs.readThumbnail(v.id);
    expect(back?.type).toBe("image/jpeg");
    expect(back?.bytes.equals(jpeg)).toBe(true);
    expect(await thumbs.versionsWithThumbnail([v])).toEqual([v.id]);
    // Drawn once: a second copy is not written again.
    expect(await thumbs.saveThumbnail(v.id, jpeg)).toEqual({ saved: false });
  });

  it("shares one picture between versions with the same file", async () => {
    const a = await newVersion("A", "a.pdf", pdf("same"));
    const b = await newVersion("B", "b.pdf", pdf("same"));
    await thumbs.saveThumbnail(a.id, jpeg);
    expect((await thumbs.readThumbnail(b.id))?.type).toBe("image/jpeg");
  });

  it("refuses what is not a small picture, and files that have no preview", async () => {
    const v = await newVersion("C", "c.pdf", pdf("two"));
    await expect(thumbs.saveThumbnail(v.id, Buffer.from("<svg/>"))).rejects.toThrow(/image/i);
    await expect(thumbs.saveThumbnail(v.id, Buffer.alloc(MAX_THUMB_BYTES + 1, 0xff))).rejects.toThrow(/large/i);
    await expect(thumbs.saveThumbnail(v.id, Buffer.alloc(0))).rejects.toThrow(/large/i);
    const word = await newVersion("Lettre", "lettre.docx", Buffer.from("PK fake docx"));
    await expect(thumbs.saveThumbnail(word.id, jpeg)).rejects.toThrow(/preview/i);
    expect(await thumbs.readThumbnail(word.id)).toBeNull();
    await expect(thumbs.readThumbnail("not-a-uuid")).rejects.toThrow();
    await expect(thumbs.saveThumbnail("3f0e6a52-1111-4222-8333-944455556666", jpeg)).rejects.toThrow();
  });

  it("marks the current version of each document, the only one offered when applying", async () => {
    const d = await documents.createDocument({ name: "CV versions", kind: "CV" }, USER);
    const v1 = await documents.addVersionFromUpload(d.id, { buffer: pdf("v1"), fileName: "cv-v1.pdf" }, USER);
    const v2 = await documents.addVersionFromUpload(d.id, { buffer: pdf("v2"), fileName: "cv-v2.pdf" }, USER);
    const mine = (await documents.listVersionOptions()).filter((o) => o.documentId === d.id);
    expect(mine.map((o) => [o.versionId, o.latest])).toEqual([
      [v2.id, true],
      [v1.id, false],
    ]);
  });
});
