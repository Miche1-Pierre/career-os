/**
 * PDF.js in the browser: the official build (package `pdfjs-dist`), served by the app itself under
 * /pdfjs/<version>/… (route src/app/pdfjs/[...path]). It brings the parts a light copy leaves out: its own worker
 * thread, and the decoders of scanned pages (JBIG2 / CCITT black-and-white text, JPEG 2000 pictures, ICC colors).
 * Without them, a page scanned by an office printer shows its pale background and none of its text.
 *
 * Pure and client-safe. The version is fixed here so the viewer can build its addresses without loading the
 * package; a test checks it matches the installed `pdfjs-dist`.
 */
export const PDFJS_VERSION = "6.1.200";

/** Address of the served files, with the version in it so browsers can keep them for good. */
export const PDFJS_BASE = `/pdfjs/${PDFJS_VERSION}/`;

const FOLDERS = ["wasm", "standard_fonts", "cmaps", "iccs"] as const;
const ENTRY_FILES = new Set(["build/pdf.min.mjs", "build/pdf.worker.min.mjs"]);

const TYPES: Record<string, string> = {
  mjs: "text/javascript; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  wasm: "application/wasm",
  bcmap: "application/octet-stream",
  pfb: "application/octet-stream",
  ttf: "font/ttf",
  icc: "application/vnd.iccprofile",
};

/**
 * Content type of a file of the package the app may serve (path relative to the package), null for anything else:
 * a closed list (the two entry scripts, then plain file names in four folders), never a path that leaves them.
 */
export function pdfjsAssetType(relative: string): string | null {
  if (ENTRY_FILES.has(relative)) return TYPES.mjs;
  const parts = relative.split("/");
  if (parts.length !== 2 || !(FOLDERS as readonly string[]).includes(parts[0])) return null;
  const name = parts[1];
  if (!/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(name) || name.includes("..")) return null;
  if (/^LICENSE(_[A-Z0-9_]+)?$/.test(name)) return "text/plain; charset=utf-8";
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return TYPES[ext] ?? null;
}
