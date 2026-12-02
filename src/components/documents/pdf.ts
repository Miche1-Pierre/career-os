"use client";

/**
 * Drawing PDFs in the browser with PDF.js. Why in the browser: the server has no canvas library (a native one would
 * have to ship in the Store, Windows and Docker builds), and phones cannot show a PDF inside a page, so the viewer
 * draws the pages itself.
 *
 * The official build is loaded at run time from the app (/pdfjs/<version>/, see lib/pdfjs-assets.ts), not bundled:
 * it reads the files in its own worker thread and has the decoders of scanned pages (the light copy bundled with
 * `unpdf`, still used on the server to read text, has none, so scans showed only their pale background). Documents
 * are opened one at a time for thumbnails (see `queue`), and only the pages on screen are drawn.
 */
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { MAX_THUMB_SOURCE_BYTES, THUMB_WIDTH, previewKindOf, thumbnailUrl } from "@/lib/documents-catalog";
import { PDFJS_BASE } from "@/lib/pdfjs-assets";

export type { PDFDocumentProxy, PDFPageProxy };

type PdfJs = typeof import("pdfjs-dist");

let pdfjs: Promise<PdfJs> | null = null;
function loadPdfJs(): Promise<PdfJs> {
  pdfjs ??= (import(/* webpackIgnore: true */ /* turbopackIgnore: true */ `${PDFJS_BASE}build/pdf.min.mjs`) as Promise<PdfJs>).then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}build/pdf.worker.min.mjs`;
    return lib;
  });
  // A failed load (app restarting during an update…) is tried again at the next document.
  pdfjs.catch(() => (pdfjs = null));
  return pdfjs;
}

/** Opens a PDF from its bytes. Only the app's own PDF.js files are fetched (decoders, fonts), never the internet. */
export async function openPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  const { getDocument } = await loadPdfJs();
  return getDocument({
    data: new Uint8Array(data),
    useSystemFonts: true,
    disableAutoFetch: true,
    disableStream: true,
    stopAtErrors: false,
    wasmUrl: `${PDFJS_BASE}wasm/`,
    standardFontDataUrl: `${PDFJS_BASE}standard_fonts/`,
    cMapUrl: `${PDFJS_BASE}cmaps/`,
    cMapPacked: true,
    iccUrl: `${PDFJS_BASE}iccs/`,
  }).promise;
}

/** Draws a page on a canvas at a given CSS width (sharp on high-density screens). White behind transparent pages. */
export async function drawPage(page: PDFPageProxy, canvas: HTMLCanvasElement, cssWidth: number, pixelRatio = typeof window === "undefined" ? 1 : Math.min(window.devicePixelRatio || 1, 2)) {
  const base = page.getViewport({ scale: 1 });
  const scale = (cssWidth / base.width) * pixelRatio;
  const viewport = page.getViewport({ scale });
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No canvas");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const task = page.render({ canvas, canvasContext: ctx, viewport, background: "#ffffff" });
  return task;
}

// ---------------------------------------------------------------------------
// Thumbnails: drawn once in the browser, then kept by the server
// ---------------------------------------------------------------------------

let chain: Promise<unknown> = Promise.resolve();
/** One drawing at a time, with a breath between them so the page stays responsive. */
function queue<T>(job: () => Promise<T>): Promise<T> {
  const run = chain.then(() => new Promise((r) => setTimeout(r, 40))).then(job);
  chain = run.catch(() => undefined);
  return run;
}

const drawn = new Map<string, Promise<string | null>>();

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
}

async function drawThumbnail(versionId: string, fileName: string): Promise<string | null> {
  const kind = previewKindOf(fileName);
  if (kind !== "pdf" && kind !== "image") return null;
  const res = await fetch(`/api/files/versions/${versionId}?source=snapshot`);
  if (!res.ok) return null;
  if (Number(res.headers.get("content-length") ?? 0) > MAX_THUMB_SOURCE_BYTES) return null;
  const blob = await res.blob();
  const canvas = document.createElement("canvas");
  if (kind === "pdf") {
    const pdf = await openPdf(await blob.arrayBuffer());
    try {
      const task = await drawPage(await pdf.getPage(1), canvas, THUMB_WIDTH, 1);
      await task.promise;
    } finally {
      void pdf.loadingTask.destroy();
    }
  } else {
    const bitmap = await createImageBitmap(blob);
    const ratio = Math.min(1, THUMB_WIDTH / bitmap.width);
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(Math.min(bitmap.height * ratio, THUMB_WIDTH * 2)));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, bitmap.width * ratio, bitmap.height * ratio);
    bitmap.close();
  }
  const jpeg = await toJpeg(canvas);
  if (!jpeg) return null;
  // Kept by the server for the next visits (best effort: the picture is shown either way).
  void fetch(thumbnailUrl(versionId), { method: "PUT", body: jpeg, headers: { "content-type": "image/jpeg" } }).catch(() => undefined);
  return URL.createObjectURL(jpeg);
}

/** A picture of a version's first page (PDF) or of the image itself; null when it cannot be drawn. */
export function thumbnailFor(versionId: string, fileName: string): Promise<string | null> {
  let p = drawn.get(versionId);
  if (!p) {
    p = queue(() => drawThumbnail(versionId, fileName)).catch(() => null);
    drawn.set(versionId, p);
  }
  return p;
}

/** Sends a thumbnail drawn elsewhere (the viewer already drew the first page). */
export async function keepThumbnailFrom(versionId: string, source: HTMLCanvasElement) {
  if (drawn.has(versionId)) return;
  const canvas = document.createElement("canvas");
  const ratio = THUMB_WIDTH / source.width;
  canvas.width = THUMB_WIDTH;
  canvas.height = Math.round(source.height * ratio);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const jpeg = await toJpeg(canvas);
  if (!jpeg) return;
  drawn.set(versionId, Promise.resolve(URL.createObjectURL(jpeg)));
  void fetch(thumbnailUrl(versionId), { method: "PUT", body: jpeg, headers: { "content-type": "image/jpeg" } }).catch(() => undefined);
}
