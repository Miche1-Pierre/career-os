import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, useTempStorage } from "./helpers/db";
import { USER } from "@/server/context";
import * as s from "@/server/db/schema";
import { addVersionFromPath, attachDocument, createDocument, getDocument, listDocuments } from "@/server/services/documents";
import { createOpportunity, getOpportunity } from "@/server/services/opportunities";
import { csvFiles } from "@/server/services/data-transfer";
import { versionDisplayPath } from "@/server/storage";

let db: Awaited<ReturnType<typeof createTestDb>>["db"];
let root: string;

beforeAll(async () => {
  root = useTempStorage();
  ({ db } = await createTestDb());
});

const OLD = "C:\\Users\\Léa\\OneDrive\\Documents\\CareerOS\\documents";
const NEW = "C:\\Users\\Léa\\CareerOS\\documents";

describe("document paths after the library moved out of Documents", () => {
  it("shows a library file at the library's current place, without rewriting what is stored", async () => {
    // Registered while the library was in Documents\CareerOS (OneDrive).
    process.env.DOCUMENTS_HOST_PATH = OLD;
    const lib = process.env.DOCUMENTS_ROOT!;
    fs.mkdirSync(path.join(lib, "CV"), { recursive: true });
    fs.writeFileSync(path.join(lib, "CV", "cv.pdf"), "mon CV");
    const doc = await createDocument({ name: "CV", kind: "CV" }, USER);
    const v = await addVersionFromPath(doc.id, { path: "CV/cv.pdf" }, USER);
    expect(v.displayPath).toBe(`${OLD}\\CV\\cv.pdf`);
    const external = await addVersionFromPath(doc.id, { path: "D:\\Archives\\cv-2019.pdf" }, USER);
    const opp = await createOpportunity({ type: "JOB", title: "Chargée de projet", organizationName: "Ville de Lyon" }, USER);
    await attachDocument({ opportunityId: opp.opportunity!.id, documentVersionId: v.id, role: "CV" }, USER);

    // The files moved (same relative paths) and the settings now name the new folder.
    const moved = path.join(root, "nouveau", "documents");
    fs.mkdirSync(path.join(moved, "CV"), { recursive: true });
    fs.renameSync(path.join(lib, "CV", "cv.pdf"), path.join(moved, "CV", "cv.pdf"));
    process.env.DOCUMENTS_ROOT = moved;
    process.env.DOCUMENTS_HOST_PATH = NEW;

    const detail = await getDocument(doc.id);
    const library = detail.versions.find((x) => x.id === v.id)!;
    expect(library.displayPath).toBe(`${NEW}\\CV\\cv.pdf`);
    expect(library.fileStatus).toBe("ok");
    expect(detail.versions.find((x) => x.id === external.id)!.displayPath).toBe("D:\\Archives\\cv-2019.pdf");

    const listed = (await listDocuments()).find((d) => d.id === doc.id)!;
    expect(listed.versions.find((x) => x.id === v.id)!.displayPath).toBe(`${NEW}\\CV\\cv.pdf`);

    // An application's documents, which the assistant also reads (MCP get_opportunity).
    const o = await getOpportunity(opp.opportunity!.id);
    expect(o.documents[0].version.displayPath).toBe(`${NEW}\\CV\\cv.pdf`);

    const csv = (await csvFiles())["document-versions.csv"];
    expect(csv).toContain(`${NEW}\\CV\\cv.pdf`);
    expect(csv).not.toContain(OLD);

    // The stored row is left as it was: only what is shown is worked out.
    const [row] = await db.select().from(s.documentVersions).where(eq(s.documentVersions.id, v.id));
    expect(row.displayPath).toBe(`${OLD}\\CV\\cv.pdf`);
  });

  it("works out a library path only for library files", () => {
    process.env.DOCUMENTS_HOST_PATH = "/home/lea/CareerOS/documents";
    expect(versionDisplayPath({ storage: "LIBRARY", relativePath: "Cover Letters/lettre.docx", displayPath: "/old/lettre.docx" })).toBe("/home/lea/CareerOS/documents/Cover Letters/lettre.docx");
    expect(versionDisplayPath({ storage: "UPLOAD", relativePath: "Demo/cv.pdf", displayPath: "data/uploads/Demo/cv.pdf" })).toBe("data/uploads/Demo/cv.pdf");
    expect(versionDisplayPath({ storage: "EXTERNAL", relativePath: null, displayPath: "D:\\cv.pdf" })).toBe("D:\\cv.pdf");
    expect(versionDisplayPath({ storage: "LIBRARY", relativePath: null, displayPath: null })).toBeNull();
  });
});
