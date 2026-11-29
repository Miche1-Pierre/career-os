import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import path from "node:path";
import { AppError } from "@/server/context";
import { resolveVersionFile } from "@/server/services/documents";
import { isInlineSafe, mimeFor, resolveLibraryPath, statSafe } from "@/server/storage";
import { backupPath } from "@/server/services/data-transfer";
import { readThumbnail, saveThumbnail } from "@/server/services/thumbnails";
import { MAX_THUMB_BYTES } from "@/lib/documents-catalog";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ path: string[] }> };

function contentDisposition(fileName: string, download: boolean) {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  return `${download ? "attachment" : "inline"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

function stream(abs: string, fileName: string, size: number, download: boolean) {
  const inline = !download && isInlineSafe(fileName);
  const body = Readable.toWeb(createReadStream(abs)) as ReadableStream;
  const headers: Record<string, string> = {
    "content-type": inline ? mimeFor(fileName) : "application/octet-stream",
    "content-length": String(size),
    "content-disposition": contentDisposition(fileName, !inline),
    "x-content-type-options": "nosniff",
    "cache-control": "private, max-age=0, must-revalidate",
  };
  // PDFs need the browser's built-in viewer (a sandbox CSP would break it); other inline types are sandboxed.
  if (!fileName.toLowerCase().endsWith(".pdf")) headers["content-security-policy"] = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox";
  return new Response(body, { headers });
}

/**
 * GET /api/files/versions/:id?source=snapshot|current&download=1  — a registered document version
 * GET /api/files/versions/:id/thumb                                — its thumbnail (404 until the browser drew it)
 * GET /api/files/library?path=CV/file.pdf                          — a raw file of the documents library
 * GET /api/files/backups/:name                                     — a backup file
 */
export async function GET(request: Request, { params }: Params) {
  const { path: segments } = await params;
  const url = new URL(request.url);
  const download = url.searchParams.get("download") === "1";
  try {
    if (segments[0] === "versions" && segments[1] && segments[2] === "thumb") {
      const thumb = await readThumbnail(segments[1]);
      // Not drawn yet: the catalog draws it and sends it back (never cached, so the picture shows up next time).
      if (!thumb) return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
      return new Response(new Uint8Array(thumb.bytes), {
        headers: {
          "content-type": thumb.type,
          "content-length": String(thumb.bytes.byteLength),
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; sandbox",
          // A version never changes and the drawing revision is in the address.
          "cache-control": "private, max-age=31536000, immutable",
        },
      });
    }
    if (segments[0] === "versions" && segments[1] && !segments[2]) {
      const source = url.searchParams.get("source") === "current" ? "current" : "snapshot";
      const file = await resolveVersionFile(segments[1], source);
      return stream(file.path, file.fileName, file.size, download);
    }
    if (segments[0] === "library") {
      const rel = url.searchParams.get("path") ?? "";
      const abs = resolveLibraryPath(rel);
      const st = await statSafe(abs);
      if (!st) throw new AppError("NOT_FOUND", "File not found");
      return stream(abs, path.basename(abs), st.size, download);
    }
    if (segments[0] === "backups" && segments[1]) {
      const abs = backupPath(segments[1]);
      const st = await statSafe(abs);
      if (!st) throw new AppError("NOT_FOUND", "Backup not found");
      return stream(abs, segments[1], st.size, true);
    }
    return new Response("Not found", { status: 404 });
  } catch (error) {
    const status = error instanceof AppError ? error.status : 500;
    return new Response(error instanceof AppError ? error.message : "Error", { status });
  }
}

/** PUT /api/files/versions/:id/thumb — the thumbnail drawn by the browser (JPEG, PNG or WebP, small). */
export async function PUT(request: Request, { params }: Params) {
  const { path: segments } = await params;
  if (segments[0] !== "versions" || !segments[1] || segments[2] !== "thumb" || segments.length !== 3) return new Response("Not found", { status: 404 });
  try {
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (declared > MAX_THUMB_BYTES) throw new AppError("VALIDATION", "Thumbnail too large");
    const bytes = new Uint8Array(await request.arrayBuffer());
    const result = await saveThumbnail(segments[1], bytes);
    return Response.json({ data: result });
  } catch (error) {
    const status = error instanceof AppError ? error.status : 500;
    return Response.json({ error: { message: error instanceof AppError ? error.message : "Error" } }, { status });
  }
}
