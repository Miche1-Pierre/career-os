/**
 * Thumbnails of document versions (the pictures of the Documents catalog). The browser draws the first page of a PDF
 * or a reduced image once, sends the picture here, and every later visit gets it from this cache: nothing is drawn on
 * the server (no native image library to ship in the Store, Windows and Docker builds).
 *
 * Stored in APP_DATA_DIR/thumbs/<2 first hex>/<key>, where the key comes from the version's SHA-256 (see
 * `thumbnailKey`). It is a cache: never exported nor backed up, safe to delete.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { documentVersions } from "@/server/db/schema";
import { AppError, notFound } from "@/server/context";
import { statSafe, storageConfig } from "@/server/storage";
import { isThumbnailKey, MAX_THUMB_BYTES, previewKindOf, sniffImageType, thumbnailKey } from "@/lib/documents-catalog";

function thumbAbs(key: string): string {
  if (!isThumbnailKey(key)) throw new AppError("FORBIDDEN", "Invalid thumbnail key");
  return path.join(storageConfig.dataDir, "thumbs", key.slice(0, 2), key);
}

/** Cache key of a version that can have a picture (a PDF or an image Career OS keeps a copy of), else null. */
function keyFor(v: { checksum: string | null; fileName: string | null; storage: string }): string | null {
  const kind = previewKindOf(v.fileName);
  return v.storage === "EXTERNAL" || (kind !== "pdf" && kind !== "image") ? null : thumbnailKey(v);
}

async function versionKey(versionId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(versionId)) throw notFound("Version");
  const [version] = await db
    .select({ id: documentVersions.id, checksum: documentVersions.checksum, fileName: documentVersions.fileName, storage: documentVersions.storage })
    .from(documentVersions)
    .where(eq(documentVersions.id, versionId));
  if (!version) throw notFound("Version");
  return { version, key: keyFor(version) };
}

/**
 * Which of these versions already have a thumbnail (the catalog then shows the picture directly, and draws only the
 * missing ones). One file check per version, no database access.
 */
export async function versionsWithThumbnail(versions: { id: string; checksum: string | null; fileName: string | null; storage: string }[]): Promise<string[]> {
  const found = await Promise.all(
    versions.map(async (v) => {
      const key = keyFor(v);
      return key && (await statSafe(thumbAbs(key))) ? v.id : null;
    }),
  );
  return found.filter((id): id is string => !!id);
}

/** The cached thumbnail of a version, or null when it has not been drawn yet. */
export async function readThumbnail(versionId: string): Promise<{ bytes: Buffer; type: string } | null> {
  const { key } = await versionKey(versionId);
  if (!key) return null;
  const abs = thumbAbs(key);
  if (!(await statSafe(abs))) return null;
  const bytes = await fs.readFile(abs);
  const type = sniffImageType(bytes);
  return type ? { bytes, type } : null;
}

/**
 * Keeps the thumbnail drawn by the browser. Only a JPEG, PNG or WebP picture of reasonable size is accepted, for a
 * version that can have one; the file name comes from the version, never from the request.
 */
export async function saveThumbnail(versionId: string, bytes: Uint8Array): Promise<{ saved: boolean }> {
  const { key } = await versionKey(versionId);
  if (!key) throw new AppError("VALIDATION", "This version has no preview");
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_THUMB_BYTES) throw new AppError("VALIDATION", "Thumbnail too large");
  if (!sniffImageType(bytes)) throw new AppError("VALIDATION", "Not an image");
  const abs = thumbAbs(key);
  if (await statSafe(abs)) return { saved: false };
  await fs.mkdir(path.dirname(abs), { recursive: true });
  // Written next to its final place then renamed: a reader never sees half a picture.
  const tmp = `${abs}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, bytes);
  try {
    await fs.rename(tmp, abs);
  } catch (error) {
    await fs.rm(tmp, { force: true });
    if (!(await statSafe(abs))) throw error;
  }
  return { saved: true };
}
