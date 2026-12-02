import fs from "node:fs/promises";
import path from "node:path";
import { PDFJS_VERSION, pdfjsAssetType } from "@/lib/pdfjs-assets";

export const dynamic = "force-dynamic";

/** Folder of the installed `pdfjs-dist` (the self-contained server runs from its own folder, with it traced in). */
const packageDir = () => path.join(process.cwd(), "node_modules", "pdfjs-dist");

/**
 * GET /pdfjs/<version>/<file> — the files of PDF.js the document viewer loads in the browser (library, worker,
 * scan decoders, fonts, character maps). Only the listed files of the installed version are served, kept by the
 * browser for good since the version is in the address.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const [version, ...rest] = (await params).path;
  const relative = rest.join("/");
  const type = version === PDFJS_VERSION ? pdfjsAssetType(relative) : null;
  if (!type) return new Response("Not found", { status: 404 });
  try {
    const body = await fs.readFile(path.join(packageDir(), ...rest));
    return new Response(new Uint8Array(body), {
      headers: {
        "content-type": type,
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
