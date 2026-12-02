import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PDFJS_BASE, PDFJS_VERSION, pdfjsAssetType } from "@/lib/pdfjs-assets";
import { GET } from "@/app/pdfjs/[...path]/route";

const pkgDir = path.join(process.cwd(), "node_modules", "pdfjs-dist");
const get = (...segments: string[]) => GET(new Request(`http://localhost${PDFJS_BASE}`), { params: Promise.resolve({ path: segments }) });

describe("PDF.js of the document viewer", () => {
  it("is the installed pdfjs-dist version (the viewer builds its addresses from it)", () => {
    const installed = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8")).version;
    expect(PDFJS_VERSION).toBe(installed);
    expect(PDFJS_BASE).toBe(`/pdfjs/${installed}/`);
  });

  it("ships the decoders of scanned pages (JBIG2 / CCITT, JPEG 2000, ICC) and the worker", () => {
    for (const f of ["build/pdf.min.mjs", "build/pdf.worker.min.mjs", "wasm/jbig2.wasm", "wasm/jbig2_nowasm_fallback.js", "wasm/openjpeg.wasm", "wasm/openjpeg_nowasm_fallback.js", "wasm/qcms_bg.wasm"]) {
      expect(fs.existsSync(path.join(pkgDir, f)), f).toBe(true);
      expect(pdfjsAssetType(f), f).not.toBeNull();
    }
  });

  it("serves only the listed files of the package", () => {
    expect(pdfjsAssetType("wasm/jbig2.wasm")).toBe("application/wasm");
    expect(pdfjsAssetType("build/pdf.worker.min.mjs")).toMatch(/^text\/javascript/);
    expect(pdfjsAssetType("cmaps/78-EUC-H.bcmap")).toBe("application/octet-stream");
    expect(pdfjsAssetType("wasm/LICENSE_JBIG2")).toMatch(/^text\/plain/);
    for (const bad of ["package.json", "build/pdf.mjs.map", "build/pdf.mjs", "wasm/../package.json", "../next/package.json", "wasm/.hidden", "wasm/a/b.wasm", "web/viewer.html", "wasm/quickjs-eval.unknown", ""]) {
      expect(pdfjsAssetType(bad), bad).toBeNull();
    }
  });

  it("answers with the file and a long cache, 404 for another version or path", async () => {
    const ok = await get(PDFJS_VERSION, "wasm", "jbig2.wasm");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("application/wasm");
    expect(ok.headers.get("cache-control")).toContain("immutable");
    expect((await ok.arrayBuffer()).byteLength).toBe(fs.statSync(path.join(pkgDir, "wasm", "jbig2.wasm")).size);
    expect((await get("0.0.1", "wasm", "jbig2.wasm")).status).toBe(404);
    expect((await get(PDFJS_VERSION, "..", "package.json")).status).toBe(404);
    expect((await get(PDFJS_VERSION, "wasm", "missing.wasm")).status).toBe(404);
  });
});
