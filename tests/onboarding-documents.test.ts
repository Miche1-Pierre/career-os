import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { gzipSync, strToU8, unzipSync, strFromU8 } from "fflate";
import { createTestDb, useTempStorage } from "./helpers/db";
import { USER } from "@/server/context";
import * as s from "@/server/db/schema";
import { createTranslator } from "next-intl";
import messagesFr from "../messages/fr/index";
import messagesEn from "../messages/en/index";
import { describeUnsupported, guessKindFromPath, isSystemFile, isSupportedFile, suggestedNameFromPath, unsupportedReason } from "@/lib/document-guess";
import { importDocumentFile, listDocumentCards } from "@/server/services/documents";
import { createBackup, exportAll, exportSheetsZip, importAll, importUpload, listBackups } from "@/server/services/data-transfer";
import { getSettings, invalidateSettingsCache, patchSettingsSection } from "@/server/services/settings";
import { certificationSchema, profilePatchSchema, profileSchema } from "@/lib/schemas";
import { handleMcpPayload } from "@/server/mcp/server";
import { dispatch } from "@/server/api/router";
import { canOpenLibraryFolder, isLoopbackHost, libraryLocation, openFolderCommand } from "@/server/open-folder";
import { backupDateText, backupKindOf, backupLabel, backupScheduleText, restorableBackups } from "@/lib/backups";

let db: Awaited<ReturnType<typeof createTestDb>>["db"];
let root: string;
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n${text}\n%%EOF`);
const lib = (rel: string) => path.join(root, "documents", rel);

beforeAll(async () => {
  root = useTempStorage();
  ({ db } = await createTestDb());
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.MAX_UPLOAD_MB;
});

describe("guessing a document from its file name", () => {
  it("finds the kind from the name first, then from the folders", () => {
    expect(guessKindFromPath("CV_Marie_Dupont_2026.pdf")).toBe("CV");
    expect(guessKindFromPath("Curriculum vitae.docx")).toBe("CV");
    expect(guessKindFromPath("Lettre de motivation - Roche.docx")).toBe("COVER_LETTER");
    expect(guessKindFromPath("LM_Zefir.pdf")).toBe("COVER_LETTER");
    expect(guessKindFromPath("Lettre de recommandation Prof. Martin.pdf")).toBe("RECOMMENDATION"); // not a cover letter
    expect(guessKindFromPath("Relevé de notes S1.pdf")).toBe("TRANSCRIPT");
    expect(guessKindFromPath("Diplôme Master.pdf")).toBe("DIPLOMA");
    expect(guessKindFromPath("Attestation de réussite licence.pdf")).toBe("DIPLOMA");
    expect(guessKindFromPath("Certificat TOEIC 2025.pdf")).toBe("LANGUAGE_CERT");
    expect(guessKindFromPath("delf-b2.jpg")).toBe("LANGUAGE_CERT");
    expect(guessKindFromPath("AWS certification.png")).toBe("CERTIFICATE");
    expect(guessKindFromPath("Passeport.jpg")).toBe("ID_DOCUMENT");
    expect(guessKindFromPath("Convention de stage signée.pdf")).toBe("CONTRACT");
    expect(guessKindFromPath("RIB.pdf")).toBe("OTHER");
    expect(guessKindFromPath("scan 1.pdf")).toBe("OTHER");
    // A neutral name in a telling folder (the library's own, or the user's).
    expect(guessKindFromPath("Cover Letters/Roche.pdf")).toBe("COVER_LETTER");
    expect(guessKindFromPath("Mes papiers/Diplômes/scan 1.pdf")).toBe("DIPLOMA");
    expect(guessKindFromPath("Academic/scan.pdf")).toBe("DIPLOMA");
    expect(guessKindFromPath("Certificates/scan.pdf")).toBe("CERTIFICATE");
    // The file name wins over the folder.
    expect(guessKindFromPath("CV/lettre_motivation.pdf")).toBe("COVER_LETTER");
  });

  it("makes a readable name, keeping hyphens inside names", () => {
    expect(suggestedNameFromPath("cv_marie_dupont_2026.pdf")).toBe("CV marie dupont 2026");
    expect(suggestedNameFromPath("Diplômes/lettre-motivation-roche.docx")).toBe("Lettre motivation roche");
    expect(suggestedNameFromPath("Jean-Pierre CV.pdf")).toBe("Jean-Pierre CV");
    expect(suggestedNameFromPath(".pdf")).toBe("Document");
  });

  it("explains in plain words why a file is refused", () => {
    const max = 25 * 1048576;
    expect(unsupportedReason({ name: "cv.pdf", size: 1000 }, max)).toBeNull();
    expect(unsupportedReason({ name: "setup.exe", size: 1000 }, max)).toBe("unsupportedType");
    expect(unsupportedReason({ name: "README", size: 1000 }, max)).toBe("noExtension");
    expect(unsupportedReason({ name: "vide.pdf", size: 0 }, max)).toBe("empty");
    expect(unsupportedReason({ name: "scan.pdf", size: max + 1 }, max)).toBe("tooBig");
    const fr = createTranslator({ locale: "fr", messages: messagesFr, namespace: "server.lib.documentGuess" });
    const en = createTranslator({ locale: "en", messages: messagesEn as typeof messagesFr, namespace: "server.lib.documentGuess" });
    expect(describeUnsupported({ name: "cv.pdf", size: 1000 }, max, fr)).toBeNull();
    expect(describeUnsupported({ name: "vide.pdf", size: 0 }, max, fr)).toBe("Ce fichier est vide.");
    expect(describeUnsupported({ name: "scan.pdf", size: max + 1 }, max, fr)).toBe("Ce fichier est trop lourd (25 Mo au maximum).");
    expect(describeUnsupported({ name: "scan.pdf", size: max + 1 }, max, en)).toBe("This file is too large (25 MB at most).");
    expect(isSupportedFile("photo.JPEG")).toBe(true);
    expect(isSystemFile("desktop.ini")).toBe(true);
    expect(isSystemFile("Thumbs.db")).toBe(true);
    expect(isSystemFile("~$lettre.docx")).toBe(true);
    expect(isSystemFile("MesDocs/.DS_Store")).toBe(true);
    expect(isSystemFile("cv.pdf")).toBe(false);
  });
});

describe("adding dropped files to the library", () => {
  it("saves a file in its kind's folder, checked, and registers it as a document", async () => {
    const content = pdf("cv one");
    const r = await importDocumentFile({ buffer: content, fileName: "CV_Marie_2026.pdf" }, USER);
    expect(r).toMatchObject({ status: "added", name: "CV Marie 2026", kind: "CV" });
    expect(fs.readFileSync(lib("CV/CV_Marie_2026.pdf")).equals(content)).toBe(true);
    const docId = (r as { documentId: string }).documentId;
    const [version] = await db.select().from(s.documentVersions).where(eq(s.documentVersions.documentId, docId));
    expect(version).toMatchObject({ storage: "LIBRARY", relativePath: "CV/CV_Marie_2026.pdf", sizeBytes: content.byteLength, fileName: "CV_Marie_2026.pdf" });
    expect(version.snapshotKey).toBeTruthy();
  });

  it("reports the same content as already there, whatever its name", async () => {
    const r = await importDocumentFile({ buffer: pdf("cv one"), fileName: "copie du cv.pdf" }, USER);
    expect(r).toMatchObject({ status: "duplicate", name: "CV Marie 2026" });
    expect(fs.existsSync(lib("CV/copie du cv.pdf"))).toBe(false);
    expect(fs.existsSync(lib("Other/copie du cv.pdf"))).toBe(false);
  });

  it("never overwrites a file: same name, other content → a second file next to it", async () => {
    const r = await importDocumentFile({ buffer: pdf("cv two"), fileName: "CV_Marie_2026.pdf" }, USER);
    expect(r.status).toBe("added");
    expect(fs.readFileSync(lib("CV/CV_Marie_2026.pdf"), "utf8")).toContain("cv one");
    expect(fs.readFileSync(lib("CV/CV_Marie_2026 (1).pdf"), "utf8")).toContain("cv two");
  });

  it("uses the folder the file came from to guess its kind", async () => {
    const r = await importDocumentFile({ buffer: pdf("diploma"), fileName: "scan 3.pdf", relativePath: "Mes papiers/Diplômes/scan 3.pdf" }, USER);
    expect(r).toMatchObject({ status: "added", kind: "DIPLOMA", name: "Scan 3" });
    expect(fs.existsSync(lib("Academic/scan 3.pdf"))).toBe(true);
  });

  it("registers an identical file already in the folder instead of copying it", async () => {
    const content = pdf("certificate by hand");
    fs.mkdirSync(lib("Certificates"), { recursive: true });
    fs.writeFileSync(lib("Certificates/aws.pdf"), content);
    const r = await importDocumentFile({ buffer: content, fileName: "AWS certification.pdf" }, USER);
    expect(r).toMatchObject({ status: "added", kind: "CERTIFICATE" });
    expect(fs.readdirSync(lib("Certificates"))).toEqual(["aws.pdf"]);
    const [version] = await db.select().from(s.documentVersions).where(eq(s.documentVersions.documentId, (r as { documentId: string }).documentId));
    expect(version.relativePath).toBe("Certificates/aws.pdf");
  });

  it("refuses unsupported, empty and too large files with a reason, writing nothing", async () => {
    expect(await importDocumentFile({ buffer: Buffer.from("MZ"), fileName: "setup.exe" }, USER)).toMatchObject({ status: "unsupported", reason: expect.stringMatching(/pas pris en charge/) });
    expect(await importDocumentFile({ buffer: Buffer.alloc(0), fileName: "vide.pdf" }, USER)).toEqual({ status: "unsupported", reason: "Ce fichier est vide." });
    process.env.MAX_UPLOAD_MB = "1";
    expect(await importDocumentFile({ buffer: Buffer.alloc(1048577, 1), fileName: "gros scan.pdf" }, USER)).toEqual({ status: "unsupported", reason: "Ce fichier est trop lourd (1 Mo au maximum)." });
    expect(fs.existsSync(lib("Other/setup.exe"))).toBe(false);
    expect(fs.existsSync(lib("Other/gros scan.pdf"))).toBe(false);
  });

  it("does not count a copy that reads back different: nothing kept", async () => {
    const real = fsp.writeFile.bind(fsp);
    vi.spyOn(fsp, "writeFile").mockImplementationOnce(((file: string, _data: unknown, options: unknown) => real(file, "corrupted", options as never)) as never);
    const before = (await db.select().from(s.documents)).length;
    const r = await importDocumentFile({ buffer: pdf("portfolio"), fileName: "portfolio.pdf" }, USER);
    expect(r.status).toBe("failed");
    expect(fs.existsSync(lib("Portfolio/portfolio.pdf"))).toBe(false);
    expect((await db.select().from(s.documents)).length).toBe(before);
  });

  it("adds two copies sent at the same time only once", async () => {
    const content = pdf("lettre unique");
    const [a, b] = await Promise.all([
      importDocumentFile({ buffer: content, fileName: "Lettre Roche.pdf" }, USER),
      importDocumentFile({ buffer: content, fileName: "Lettre Roche copie.pdf" }, USER),
    ]);
    expect([a.status, b.status].sort()).toEqual(["added", "duplicate"]);
  });

  it("answers the drop zone over the REST API", async () => {
    const form = new FormData();
    form.set("file", new File([new Uint8Array(pdf("releve"))], "Relevé de notes L3.pdf", { type: "application/pdf" }));
    form.set("relativePath", "Relevé de notes L3.pdf");
    const res = await dispatch(new Request("http://localhost/api/v1/documents/import", { method: "POST", body: form }), ["documents", "import"]);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: unknown }).data).toMatchObject({ status: "added", kind: "TRANSCRIPT" });
  });

  it("lists the document cards of the profile with their latest version", async () => {
    const cards = await listDocumentCards(["CV"]);
    expect(cards.length).toBe(2);
    expect(cards.every((c) => c.kind === "CV" && c.versionId && c.fileName?.endsWith(".pdf"))).toBe(true);
  });
});

describe("certifications in the profile", () => {
  it("defaults to none, for profiles saved before they existed", () => {
    expect(profileSchema.parse({ fullName: "Marie" }).certifications).toEqual([]);
    expect(certificationSchema.parse({ name: "AWS Cloud Practitioner" })).toEqual({ name: "AWS Cloud Practitioner", issuer: "", credentialId: "", issuedOn: null, expiresOn: null, documentId: null });
    expect(certificationSchema.parse({ name: "TOEIC", issuedOn: "2025-05" }).issuedOn).toBe("2025-05");
    expect(certificationSchema.safeParse({ name: "TOEIC", issuedOn: "mai 2025" }).success).toBe(false);
    expect(certificationSchema.safeParse({ name: "" }).success).toBe(false);
  });

  it("patches only the fields sent (absent fields keep their saved value)", () => {
    expect(profilePatchSchema.parse({ skills: ["Python"] })).toEqual({ skills: ["Python"] });
  });

  it("reads and writes them over MCP without touching the rest of the profile", async () => {
    await patchSettingsSection("profile", { fullName: "Marie Dupont", headline: "Data analyst", skills: ["SQL"] }, USER);
    const [doc] = await listDocumentCards(["CERTIFICATE"]);
    const call = (await handleMcpPayload({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "update_profile", arguments: { patch: { certifications: [{ name: "AWS Cloud Practitioner", issuer: "Amazon Web Services", credentialId: "ABC-123", issuedOn: "2025-03-14", expiresOn: "2028-03", documentId: doc.id }] } } },
    })) as { result: { isError?: boolean; content: { text: string }[] } };
    expect(call.result.isError).toBeFalsy();
    const read = (await handleMcpPayload({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "get_profile", arguments: {} } })) as { result: { content: { text: string }[] } };
    const profile = JSON.parse(read.result.content[0].text).profile;
    expect(profile).toMatchObject({ fullName: "Marie Dupont", headline: "Data analyst", skills: ["SQL"] });
    expect(profile.certifications).toEqual([{ name: "AWS Cloud Practitioner", issuer: "Amazon Web Services", credentialId: "ABC-123", issuedOn: "2025-03-14", expiresOn: "2028-03", documentId: doc.id }]);
  });

  it("travels with the export and comes back with a restore", async () => {
    const file = JSON.parse(JSON.stringify(await exportAll()));
    await patchSettingsSection("profile", { certifications: [] }, USER);
    expect((await getSettings()).profile.certifications).toEqual([]);
    await importAll(file, "replace", USER);
    invalidateSettingsCache();
    expect((await getSettings()).profile.certifications[0]).toMatchObject({ name: "AWS Cloud Practitioner", credentialId: "ABC-123" });
  });
});

describe("opening the documents folder", () => {
  it("starts each system's file explorer on the folder", () => {
    expect(openFolderCommand("win32", "C:/Users/marie/Documents/CareerOS/documents")).toEqual({ command: "explorer.exe", args: ["C:\\Users\\marie\\Documents\\CareerOS\\documents"] });
    expect(openFolderCommand("darwin", "/Users/marie/Documents/CareerOS/documents")).toEqual({ command: "open", args: ["/Users/marie/Documents/CareerOS/documents"] });
    expect(openFolderCommand("linux", "/home/marie/Documents/CareerOS/documents")).toEqual({ command: "xdg-open", args: ["/home/marie/Documents/CareerOS/documents"] });
    expect(openFolderCommand("aix", "/x")).toBeNull();
    expect(openFolderCommand("win32", "")).toBeNull();
  });

  it("only offers it on this computer, outside a container", () => {
    expect(isLoopbackHost("localhost:3300")).toBe(true);
    expect(isLoopbackHost("127.0.0.1:3000")).toBe(true);
    expect(isLoopbackHost("[::1]:3000")).toBe(true);
    expect(isLoopbackHost("app.localhost")).toBe(true);
    expect(isLoopbackHost("192.168.1.20:3000")).toBe(false);
    expect(isLoopbackHost("career.example.org")).toBe(false);
    expect(isLoopbackHost(null)).toBe(false);
    expect(canOpenLibraryFolder("localhost:3300", { platform: "win32", docker: false })).toBe(true);
    expect(canOpenLibraryFolder("localhost:3000", { platform: "linux", docker: true })).toBe(false);
    expect(canOpenLibraryFolder("192.168.1.20:3300", { platform: "win32", docker: false })).toBe(false);
  });

  it("says where the folder is without a path", () => {
    expect(libraryLocation("C:/Users/marie/Documents/CareerOS/documents", "C:\\Users\\marie")).toEqual({ inDocuments: true, folder: "CareerOS" });
    expect(libraryLocation("C:\\Users\\marie\\OneDrive\\Documents\\CareerOS\\documents", "C:\\Users\\marie")).toEqual({ inDocuments: true, folder: "CareerOS" });
    expect(libraryLocation("/home/marie/Documents/CareerOS/documents", "/home/marie")).toEqual({ inDocuments: true, folder: "CareerOS" });
    expect(libraryLocation("/data/documents", "/root")).toEqual({ inDocuments: false });
    expect(libraryLocation("C:/Candidature/documents", "C:\\Users\\marie")).toEqual({ inDocuments: false });
  });
});

describe("backups in plain words", () => {
  it("labels each kind of backup", () => {
    expect(backupKindOf("career-os-auto-20261128-140500.json.gz")).toBe("auto");
    expect(backupKindOf("career-os-manual-20261128-140500.json.gz")).toBe("manual");
    expect(backupKindOf("career-os-pre-restore-20261128-140500.json.gz")).toBe("pre-restore");
    expect(backupKindOf("careeros-20261128.dump")).toBeNull();
    expect(backupLabel("auto")).toBe("automatique");
    expect(backupLabel("manual")).toBe("faite par toi");
    expect(backupLabel("pre-restore")).toBe("avant une restauration");
    expect(backupLabel("pre")).toBe("avant une restauration");
    expect(restorableBackups([{ name: "a", size: 1, createdAt: "", kind: "auto" }, { name: "b.dump", size: 1, createdAt: "", kind: "pg_dump" }]).map((b) => b.name)).toEqual(["a"]);
  });

  it("describes the schedule and the date simply", () => {
    expect(backupScheduleText(24)).toBe("Career OS sauvegarde automatiquement toutes tes données chaque jour.");
    expect(backupScheduleText(12)).toBe("Career OS sauvegarde automatiquement toutes tes données toutes les 12 heures.");
    expect(backupScheduleText(48)).toBe("Career OS sauvegarde automatiquement toutes tes données tous les 2 jours.");
    expect(backupScheduleText(0)).toBe("Les sauvegardes automatiques sont désactivées sur cet ordinateur.");
    expect(backupDateText("2026-11-28T13:05:00.000Z", "Europe/Paris")).toBe("28 novembre 2026 à 14:05");
  });

  it("lists the files with a clean kind", async () => {
    await createBackup("manual");
    await createBackup("pre-restore");
    const kinds = (await listBackups()).map((b) => b.kind);
    expect(kinds).toEqual(expect.arrayContaining(["manual", "pre-restore"]));
    expect(kinds).not.toContain("pre");
  });
});

describe("exports and imports", () => {
  it("puts every spreadsheet in « Exporter pour Excel »", async () => {
    const entries = unzipSync(await exportSheetsZip());
    expect(Object.keys(entries)).toEqual(expect.arrayContaining(["opportunities.csv", "contacts.csv", "interviews.csv", "document-versions.csv"]));
    expect(strFromU8(entries["document-versions.csv"])).toContain("CV Marie 2026");
  });

  it("refuses a file that is not a backup, in plain words, before changing anything", async () => {
    const before = (await listBackups()).length;
    await expect(importUpload(strToU8("hello"), "notes.json", "merge", USER)).rejects.toThrow("Ce fichier n'est pas une sauvegarde de Career OS.");
    await expect(importUpload(new Uint8Array([1, 2, 3]), "x.zip", "merge", USER)).rejects.toThrow("Ce fichier n'est pas une sauvegarde de Career OS.");
    const future = { app: "career-os", schemaVersion: 999, exportedAt: "", counts: {}, data: {} };
    await expect(importUpload(gzipSync(strToU8(JSON.stringify(future))), "b.json.gz", "merge", USER)).rejects.toThrow(/version plus récente/);
    expect((await listBackups()).length).toBe(before);
  });

  it("imports a backup file (.json.gz) after a safety backup", async () => {
    const file = gzipSync(strToU8(JSON.stringify(await exportAll())));
    fs.rmSync(path.join(root, "backups"), { recursive: true, force: true });
    const r = await importUpload(file, "career-os-manual-20261128-140500.json.gz", "merge", USER);
    expect(r.counts).toBeTruthy();
    expect((await listBackups()).map((b) => b.kind)).toEqual(["pre-restore"]);
  });
});
