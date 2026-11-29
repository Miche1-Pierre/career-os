/**
 * The documents catalog: every document of the person in one place (CV made in the editor, files they added),
 * grouped by kind, with a preview per document version. Pure and client-safe; tested in tests/documents-catalog.test.ts.
 */
import { DOCUMENT_KINDS, type DocumentKind } from "./constants";
import { extensionOf } from "./document-guess";

// ---------------------------------------------------------------------------
// Kind groups (the filter chips and the sections of the catalog)
// ---------------------------------------------------------------------------

export const DOCUMENT_GROUPS = [
  { key: "cv", kinds: ["CV"] },
  { key: "coverLetters", kinds: ["COVER_LETTER"] },
  { key: "academic", kinds: ["TRANSCRIPT", "DIPLOMA", "RECOMMENDATION"] },
  { key: "certificates", kinds: ["CERTIFICATE", "LANGUAGE_CERT"] },
  { key: "portfolio", kinds: ["PORTFOLIO", "PRESENTATION"] },
  { key: "admin", kinds: ["CONTRACT", "ID_DOCUMENT"] },
  { key: "other", kinds: ["OTHER"] },
] as const satisfies readonly { key: string; kinds: readonly DocumentKind[] }[];

export type DocumentGroupKey = (typeof DOCUMENT_GROUPS)[number]["key"];
export const DOCUMENT_GROUP_KEYS = DOCUMENT_GROUPS.map((g) => g.key) as DocumentGroupKey[];

const GROUP_OF = new Map<DocumentKind, DocumentGroupKey>(DOCUMENT_GROUPS.flatMap((g) => g.kinds.map((k) => [k, g.key] as const)));

/** Section of the catalog a document kind belongs to (unknown kinds land in « Autres »). */
export function groupOfKind(kind: DocumentKind | string): DocumentGroupKey {
  return GROUP_OF.get(kind as DocumentKind) ?? "other";
}

/** Every kind has exactly one group (checked by the tests). */
export const ALL_KINDS_GROUPED = DOCUMENT_KINDS.every((k) => GROUP_OF.has(k));

/** The `?kind=` filter of the Documents page: a group key, or everything. */
export type KindFilter = DocumentGroupKey | "all";
export function parseKindFilter(value: string | null | undefined): KindFilter {
  const v = (value ?? "").trim();
  return (DOCUMENT_GROUP_KEYS as string[]).includes(v) ? (v as DocumentGroupKey) : "all";
}

// ---------------------------------------------------------------------------
// Catalog items: a CV made in the editor and the PDFs exported from it are one card
// ---------------------------------------------------------------------------

export interface CatalogDoc {
  id: string;
  kind: DocumentKind;
  name: string;
  tags: string[];
  archivedAt: string | Date | null;
  latest: { fileName: string | null; createdAt: string | Date } | null;
}

export interface CatalogCv {
  id: string;
  name: string;
  documentId: string | null;
  updatedAt: string;
}

export type CatalogItem<D extends CatalogDoc = CatalogDoc, C extends CatalogCv = CatalogCv> =
  | { type: "cv"; key: string; group: "cv"; cv: C; doc: D | null; sortAt: string }
  | { type: "doc"; key: string; group: DocumentGroupKey; doc: D; sortAt: string };

const iso = (d: string | Date | null | undefined) => (d ? new Date(d).toISOString() : "");

/**
 * Builds the catalog: one card per CV of the editor (with the document holding its exported PDFs, when there is one),
 * then one card per other document. A CV's exported document is not shown twice. Within a group, the most recently
 * changed comes first.
 */
export function buildCatalog<D extends CatalogDoc, C extends CatalogCv>(docs: D[], cvs: C[]): CatalogItem<D, C>[] {
  const byId = new Map(docs.map((d) => [d.id, d]));
  const linked = new Set<string>();
  const items: CatalogItem<D, C>[] = [];
  for (const cv of cvs) {
    const doc = cv.documentId ? (byId.get(cv.documentId) ?? null) : null;
    if (doc) linked.add(doc.id);
    const sortAt = [cv.updatedAt, iso(doc?.latest?.createdAt)].sort().at(-1) ?? "";
    items.push({ type: "cv", key: `cv:${cv.id}`, group: "cv", cv, doc, sortAt });
  }
  for (const doc of docs) {
    if (linked.has(doc.id)) continue;
    items.push({ type: "doc", key: `doc:${doc.id}`, group: groupOfKind(doc.kind), doc, sortAt: iso(doc.latest?.createdAt) });
  }
  return items.sort((a, b) => (a.sortAt === b.sortAt ? 0 : a.sortAt < b.sortAt ? 1 : -1));
}

/** Items of each group, in the order of the groups, empty groups left out. */
export function groupCatalog<T extends { group: DocumentGroupKey }>(items: T[], filter: KindFilter = "all"): { key: DocumentGroupKey; items: T[] }[] {
  return DOCUMENT_GROUPS.filter((g) => filter === "all" || g.key === filter)
    .map((g) => ({ key: g.key as DocumentGroupKey, items: items.filter((i) => i.group === g.key) }))
    .filter((g) => g.items.length > 0);
}

/** Number of items per group (the counters of the filter chips). */
export function countByGroup(items: { group: DocumentGroupKey }[]): Record<DocumentGroupKey, number> {
  const counts = Object.fromEntries(DOCUMENT_GROUP_KEYS.map((k) => [k, 0])) as Record<DocumentGroupKey, number>;
  for (const i of items) counts[i.group]++;
  return counts;
}

// ---------------------------------------------------------------------------
// Previews
// ---------------------------------------------------------------------------

/** How a file can be shown in the app: drawn (PDF), as a picture, as plain text, or only as an icon. */
export type PreviewKind = "pdf" | "image" | "text" | "other";

const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
const TEXT_EXT = new Set([".txt", ".md", ".csv"]);

export function previewKindOf(fileName: string | null | undefined): PreviewKind {
  const ext = extensionOf(fileName ?? "");
  if (ext === ".pdf") return "pdf";
  if (IMAGE_EXT.has(ext)) return "image";
  if (TEXT_EXT.has(ext)) return "text";
  return "other";
}

/** Family of a file for its icon when there is no picture of it. */
export type FileFamily = "pdf" | "image" | "word" | "slides" | "sheet" | "text" | "email" | "other";

export function fileFamilyOf(fileName: string | null | undefined): FileFamily {
  const ext = extensionOf(fileName ?? "");
  if (ext === ".pdf") return "pdf";
  if (IMAGE_EXT.has(ext)) return "image";
  if ([".doc", ".docx", ".odt", ".rtf", ".pages"].includes(ext)) return "word";
  if ([".ppt", ".pptx", ".odp", ".key"].includes(ext)) return "slides";
  if ([".xls", ".xlsx", ".ods", ".csv"].includes(ext)) return "sheet";
  if (TEXT_EXT.has(ext)) return "text";
  if (ext === ".eml") return "email";
  return "other";
}

/** Short type label shown on a card without a picture (« PDF », « DOCX »…). */
export function extensionLabel(fileName: string | null | undefined): string {
  return extensionOf(fileName ?? "").slice(1).toUpperCase();
}

/** Width (px) of the stored thumbnails: sharp on high-density screens for a ~240 px wide card. */
export const THUMB_WIDTH = 480;
/** Bumped when the way thumbnails are drawn changes: older cached pictures are then ignored. */
export const THUMB_REVISION = 1;
/** Largest thumbnail accepted from the browser. */
export const MAX_THUMB_BYTES = 600 * 1024;
/** Files above this size are not opened in the browser just to draw a thumbnail. */
export const MAX_THUMB_SOURCE_BYTES = 30 * 1024 * 1024;

/**
 * Cache key of a version's thumbnail. A version never changes (its content is fixed by its SHA-256), so the key is
 * the content's fingerprint plus how it was drawn: two versions with the same file share one picture, and a new
 * drawing method makes new pictures. Null when the version has no fingerprint (a path Career OS cannot read).
 */
export function thumbnailKey(version: { checksum: string | null | undefined }, revision = THUMB_REVISION, width = THUMB_WIDTH): string | null {
  const sha = version.checksum?.toLowerCase() ?? "";
  if (!/^[a-f0-9]{64}$/.test(sha)) return null;
  return `${sha}-w${width}-r${revision}`;
}

export function isThumbnailKey(key: string): boolean {
  return /^[a-f0-9]{64}-w\d{2,4}-r\d{1,3}$/.test(key);
}

/** Address of a version's thumbnail (the revision is in the address so browsers never keep an outdated one). */
export function thumbnailUrl(versionId: string): string {
  return `/api/files/versions/${versionId}/thumb?r=${THUMB_REVISION}`;
}

/** Image type of stored bytes from their signature, or null: only JPEG, PNG and WebP thumbnails are kept. */
export function sniffImageType(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) return "image/png";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

// ---------------------------------------------------------------------------
// Addresses: the CV editor lives under Documents
// ---------------------------------------------------------------------------

/** The CV section of the Documents page. */
export const CV_SECTION_HREF = "/documents?kind=cv";

/** The editor of a CV. */
export function cvEditorHref(id: string): string {
  return `/documents/cv/${encodeURIComponent(id)}`;
}

/** Where an old « /cv » address now lives (bookmarks, links in older messages). */
export function legacyCvRedirect(segments: string[]): string {
  const [id] = segments.filter(Boolean);
  return id ? cvEditorHref(id) : CV_SECTION_HREF;
}

/** The CV editor takes the whole screen (no chat bar, no sidebar shortcuts). */
export function isCvEditorPath(pathname: string): boolean {
  return /^\/documents\/cv\/[^/]+\/?$/.test(pathname);
}
