/**
 * Guessing a document's kind and name from its file name (and the folders it came from), plus the file types the
 * documents library accepts. Pure and client-safe: the drop zone filters files before sending them, the server decides.
 */
import { DOCUMENT_KIND_META, type DocumentKind } from "./constants";
import { normalizeText } from "./text";
import type { Translator } from "./translator";

/** File types the library accepts (documents, images, presentations, spreadsheets, e-mails). */
export const SUPPORTED_EXTENSIONS = [
  ".pdf", ".doc", ".docx", ".odt", ".rtf", ".txt", ".md", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".ppt", ".pptx", ".odp", ".xls", ".xlsx", ".ods", ".csv", ".key", ".pages", ".eml",
] as const;

const SUPPORTED = new Set<string>(SUPPORTED_EXTENSIONS);

export function extensionOf(fileName: string): string {
  const base = fileName.replace(/\\/g, "/").split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot).toLowerCase() : "";
}

export function isSupportedFile(fileName: string): boolean {
  return SUPPORTED.has(extensionOf(fileName));
}

/** Files the system writes on its own (folder settings, thumbnails, Office lock files): skipped without a word. */
export function isSystemFile(fileName: string): boolean {
  const base = (fileName.replace(/\\/g, "/").split("/").pop() ?? "").toLowerCase();
  return !base || base.startsWith(".") || base.startsWith("~$") || base === "desktop.ini" || base === "thumbs.db" || base === "icon\r";
}

/** Why a file cannot be added (worded by `describeUnsupported`, or by the drop zone: documents.drop.reasons). */
export type UnsupportedReason = "noExtension" | "unsupportedType" | "empty" | "tooBig";

/** Why a file cannot be added; null when it can. Same answer on both sides (the drop zone right away, the server again). */
export function unsupportedReason(file: { name: string; size: number }, maxBytes: number): UnsupportedReason | null {
  const ext = extensionOf(file.name);
  if (!ext) return "noExtension";
  if (!SUPPORTED.has(ext)) return "unsupportedType";
  if (file.size === 0) return "empty";
  if (file.size > maxBytes) return "tooBig";
  return null;
}

/** The same, in plain words in the translator's language (`server.lib.documentGuess`); null when the file can be added. */
export function describeUnsupported(file: { name: string; size: number }, maxBytes: number, t: Translator<"server.lib.documentGuess">): string | null {
  const reason = unsupportedReason(file, maxBytes);
  return reason ? t(reason, { max: Math.round(maxBytes / 1048576) }) : null;
}

// ---------------------------------------------------------------------------
// Kind
// ---------------------------------------------------------------------------

/** Word boundaries that also work around "_", "-", digits ("CV_2026", "lm-roche"). */
const word = (w: string) => `(^|[^a-z])(${w})([^a-z]|$)`;

/** Checked in order on the accent-free, lower-case text; the first match wins. */
const RULES: [DocumentKind, RegExp][] = [
  ["RECOMMENDATION", /(recommand|recommend|lettre de reference|reference letter)/],
  ["COVER_LETTER", /(motivation|cover)/],
  ["CONTRACT", /(contrat|contract|convention de stage|convention d'immersion|avenant|promesse d'embauche|offer letter|lettre d'offre)/],
  ["OTHER", new RegExp(`(releve d'identite bancaire|${word("rib|iban")})`)],
  ["COVER_LETTER", new RegExp(`(lettre|letter|${word("lm")})`)],
  ["CV", new RegExp(word("cv|resume|curriculum"))],
  ["TRANSCRIPT", /(transcript|releve|bulletin|notes)/],
  ["LANGUAGE_CERT", new RegExp(`(toefl|ielts|toeic|cambridge|goethe|langue|language|${word("delf|dalf|dele|tcf|tef|cils|hsk|jlpt")})`)],
  ["DIPLOMA", /(diplom|degree|baccalaureat|attestation de reussite)/],
  ["CERTIFICATE", /(certif|attestation|badge)/],
  ["PORTFOLIO", /portfolio/],
  ["PRESENTATION", /(presentation|slides|pitch|deck)/],
  // i18n-ignore: detection words (file names in French and English), not text shown to the user
  ["ID_DOCUMENT", new RegExp(`(passport|passeport|identite|identity|titre de sejour|carte de sejour|permis de conduire|driving licen|${word("cni")})`)],
];

/** The library's own sub-folders (and their French names) when the file name says nothing. */
const FOLDER_KINDS: [RegExp, DocumentKind][] = [
  [/^(cv|resumes?)$/, "CV"],
  [/^(cover letters?|lettres?|lettres de motivation)$/, "COVER_LETTER"],
  [/^(academic|diplomes?|etudes|scolarite)$/, "DIPLOMA"],
  [/^(certificates?|certificats?|certifications?)$/, "CERTIFICATE"],
  [/^(recommendations?|recommandations?)$/, "RECOMMENDATION"],
  [/^portfolios?$/, "PORTFOLIO"],
  [/^(presentations?)$/, "PRESENTATION"],
  [/^(admin|administratif|identite)$/, "ID_DOCUMENT"],
  [/^(contracts?|contrats?)$/, "CONTRACT"],
];

function kindFromText(text: string): DocumentKind | null {
  const t = normalizeText(text.replace(/[_]+/g, " "));
  for (const [kind, re] of RULES) if (re.test(t)) return kind;
  return null;
}

/**
 * Kind of a file from its path: the file name first ("Lettre_Roche.pdf"), then its folders from the nearest one
 * ("Diplômes/scan 1.pdf", the library's "Cover Letters/"). OTHER when nothing says.
 */
export function guessKindFromPath(relativePath: string): DocumentKind {
  const segments = relativePath.replace(/\\/g, "/").split("/").filter(Boolean);
  const file = segments.pop() ?? "";
  const stem = file.replace(/\.[^.]+$/, "");
  const fromName = kindFromText(stem);
  if (fromName) return fromName;
  for (const folder of segments.reverse()) {
    const f = normalizeText(folder);
    for (const [re, kind] of FOLDER_KINDS) if (re.test(f)) return kind;
    const fromFolder = kindFromText(folder);
    if (fromFolder && fromFolder !== "OTHER") return fromFolder;
  }
  return "OTHER";
}

/** Readable name from a file name: no extension, no underscores, a capital first letter ("cv_marie_2026.pdf" → "CV marie 2026"). */
export function suggestedNameFromPath(relativePath: string): string {
  const file = relativePath.replace(/\\/g, "/").split("/").pop() ?? "";
  let name = file.replace(/\.[^.]+$/, "").replace(/_+/g, " ");
  // "lettre-motivation-roche" reads better with spaces; "Jean-Pierre" keeps its hyphen.
  if (!name.includes(" ") && (name.match(/-/g)?.length ?? 0) >= 2) name = name.replace(/-+/g, " ");
  name = name.replace(/\s+/g, " ").trim();
  if (!name) return "Document";
  if (/^cv([^a-z]|$)/i.test(name)) return `CV${name.slice(2)}`;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The library sub-folder of a kind (CV, Cover Letters, Academic, Certificates…). */
export function folderForKind(kind: DocumentKind): string {
  return DOCUMENT_KIND_META[kind].folder;
}
