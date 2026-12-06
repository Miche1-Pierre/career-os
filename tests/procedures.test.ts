import { EXPORT_SCHEMA_VERSION } from "@/lib/constants";
import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, useTempStorage } from "./helpers/db";
import { USER } from "@/server/context";
import {
  appliesTo,
  countryCode,
  expectedAnswerDate,
  keepLinksFor,
  moveProceduresOverview,
  procedureProgress,
  procedureTemplateSchema,
  proceduresFromResearch,
  proceduresFromTemplate,
  procedureTodayEntries,
  requiredDocumentsState,
  statusFromSteps,
  stepStatusChange,
  stepStatusOf,
  templatesFor,
  waitingTooLong,
  type ProcedureTemplate,
} from "@/lib/procedures";
import { PROCEDURE_TEMPLATES } from "@/lib/procedure-templates";
import { createMove } from "@/server/services/moves";
import { addProcedures, addProceduresFromTemplates, listProcedures, moveStep, reorderSteps, updateProcedure, updateStep } from "@/server/services/procedures";
import { applyInboxToStep, inboxProcedureProposal, matchInboxWithAssistant, verifyStepMatch } from "@/server/services/procedure-inbox";
import { convertedTarget, createCapture, getInboxItem, storedResult, submitAnalysis } from "@/server/services/inbox";
import { getDocument } from "@/server/services/documents";
import { quoteFound, siteOf, stepCandidates, suggestedEffect } from "@/lib/procedure-match";
import { db as testDb } from "@/server/db";
import { procedureSteps } from "@/server/db/schema";
import { eq } from "drizzle-orm";
import { getToday } from "@/server/services/today";
import { exportAll, importAll, parseExport } from "@/server/services/data-transfer";
import { addDays, todayISO } from "@/lib/dates";

const TEMPLATE: ProcedureTemplate = procedureTemplateSchema.parse({
  key: "FR-XX",
  from: "FR",
  to: "XX",
  title: "France → Testland",
  checkedAt: "2026-11-23",
  procedures: [
    { key: "register", title: "S'inscrire à la mairie", category: "RESIDENCE", when: 8, officialUrl: "https://example.gov/register", steps: [{ title: "Prendre rendez-vous" }, { title: "Recevoir la carte", requiredDocuments: ["Passeport"] }] },
    { key: "bank", title: "Ouvrir un compte", category: "BANK", steps: [] },
  ],
});
const GENERIC: ProcedureTemplate = procedureTemplateSchema.parse({ key: "FR-GENERIC-TEST", from: "FR", to: "*", title: "Quitter la France", checkedAt: "2026-11-23", procedures: [{ key: "mail", title: "Faire suivre son courrier", category: "OTHER", when: -15 }] });

describe("procedure logic", () => {
  it("dates a template from the arrival date and keeps its keys", () => {
    const list = proceduresFromTemplate(TEMPLATE, { arrivalDate: "2027-01-04", country: "Testland" });
    expect(list[0]).toMatchObject({ templateKey: "FR-XX", key: "register", dueDate: "2027-01-12", country: "Testland", source: "TEMPLATE", checkedAt: "2026-11-23" });
    expect(list[0].steps[1].requiredDocuments).toEqual(["Passeport"]);
    expect(list[1].dueDate).toBeNull(); // no timing given
    expect(proceduresFromTemplate(GENERIC, { arrivalDate: "2027-01-04", country: "Testland" })[0]).toMatchObject({ dueDate: "2026-12-20", country: "FR" });
    expect(proceduresFromTemplate(TEMPLATE, { arrivalDate: null, country: null })[0].dueDate).toBeNull();
  });

  it("picks the generic departure template and the destination one", () => {
    expect(templatesFor([TEMPLATE, GENERIC], "FR", "XX").map((t) => t.key)).toEqual(["FR-XX", "FR-GENERIC-TEST"]);
    expect(templatesFor([TEMPLATE, GENERIC], "FR", "JP").map((t) => t.key)).toEqual(["FR-GENERIC-TEST"]);
  });

  it("filters by destination and brings past due dates to today", () => {
    expect(appliesTo({ skipFor: ["EUROPE"] }, "BE")).toBe(false);
    expect(appliesTo({ skipFor: ["EUROPE"] }, "CA")).toBe(true);
    expect(appliesTo({ onlyFor: ["EUROPE"] }, "US")).toBe(false);
    expect(appliesTo({ onlyFor: ["EUROPE"] }, null)).toBe(true);
    const tpl = procedureTemplateSchema.parse({ ...GENERIC, procedures: [{ key: "idp", title: "Permis international", category: "TRANSPORT", when: -30, skipFor: ["EUROPE"] }, { key: "late", title: "Préavis du logement", category: "RESIDENCE", when: -90 }] });
    const list = proceduresFromTemplate(tpl, { arrivalDate: "2027-01-04", country: "Belgique" }, "TEMPLATE", { destination: "BE", today: "2026-11-23" });
    expect(list.map((p) => [p.key, p.dueDate])).toEqual([["late", "2026-11-23"]]); // 2026-10-06 is past
    // Destination template first, generic after.
    expect(templatesFor([GENERIC, TEMPLATE], "FR", "XX").map((t) => t.key)).toEqual(["FR-XX", "FR-GENERIC-TEST"]);
  });

  it("derives the status from the steps", () => {
    expect(statusFromSteps("TODO", [{ done: true }, { done: false }])).toBe("IN_PROGRESS");
    expect(statusFromSteps("IN_PROGRESS", [{ done: true }, { done: true }])).toBe("DONE");
    expect(statusFromSteps("DONE", [{ done: false }])).toBe("TODO");
    // Steps now say where they stand: a done step and the next one to do = in progress.
    expect(statusFromSteps("WAITING", [{ done: true }, { done: false }])).toBe("IN_PROGRESS");
    expect(statusFromSteps("NOT_NEEDED", [{ done: true }])).toBe("NOT_NEEDED");
    expect(statusFromSteps("TODO", [])).toBe("TODO");
    // Step statuses: waiting for an answer, not needed, in progress.
    expect(statusFromSteps("IN_PROGRESS", [{ status: "DONE" }, { status: "WAITING" }, { status: "TODO" }])).toBe("WAITING");
    expect(statusFromSteps("TODO", [{ status: "NOT_NEEDED" }, { status: "DONE" }])).toBe("DONE");
    expect(statusFromSteps("TODO", [{ status: "IN_PROGRESS" }, { status: "TODO" }])).toBe("IN_PROGRESS");
    expect(statusFromSteps("WAITING", [{ status: "TODO" }, { status: "TODO" }])).toBe("TODO");
    // A later step waiting while an earlier one is left to do: the earlier one is the current step.
    expect(statusFromSteps("TODO", [{ status: "TODO" }, { status: "WAITING" }])).toBe("IN_PROGRESS");
  });

  it("moves a step along: done follows, the waiting day is kept while it waits", () => {
    expect(stepStatusChange({ status: "TODO", waitingSince: null }, "WAITING", "2026-11-29")).toEqual({ status: "WAITING", done: false, waitingSince: "2026-11-29" });
    expect(stepStatusChange({ status: "WAITING", waitingSince: "2026-11-10" }, "WAITING", "2026-11-29").waitingSince).toBe("2026-11-10");
    expect(stepStatusChange({ status: "WAITING", waitingSince: "2026-11-10" }, "DONE", "2026-11-29")).toEqual({ status: "DONE", done: true, waitingSince: null });
    expect(stepStatusChange({ status: "TODO", waitingSince: null }, "NOT_NEEDED", "2026-11-29").done).toBe(true);
    expect(stepStatusOf({ done: true })).toBe("DONE");
    expect(stepStatusOf({ status: "WAITING", done: false })).toBe("WAITING");
  });

  it("says where a procedure stands and what comes next", () => {
    const today = "2026-11-29";
    const steps = [
      { id: "a", title: "Créer le profil", status: "DONE" as const },
      { id: "b", title: "Déposer la demande", status: "WAITING" as const, waitingSince: "2026-11-01", expectedDays: 21 },
      { id: "c", title: "Recevoir la lettre", status: "TODO" as const },
    ];
    const waiting = procedureProgress({ status: "WAITING", steps }, today);
    expect(waiting).toMatchObject({ state: "WAITING", total: 3, resolved: 1, next: null });
    expect(waiting.current).toMatchObject({ index: 1, status: "WAITING", waitingDays: 28, waitingTooLong: true });
    expect(expectedAnswerDate(steps[1])).toBe("2026-11-22");
    // Within the processing time: not too long yet; without one, two weeks.
    expect(waitingTooLong({ ...steps[1], waitingSince: "2026-11-20" }, today)).toBe(false);
    expect(waitingTooLong({ title: "x", status: "WAITING", waitingSince: "2026-11-14" }, today)).toBe(true);
    expect(waitingTooLong({ title: "x", status: "WAITING", waitingSince: "2026-11-16" }, today)).toBe(false);

    const doing = procedureProgress({ status: "IN_PROGRESS", steps: [steps[0], { ...steps[1], status: "DONE" as const }, steps[2]] }, today);
    expect(doing).toMatchObject({ state: "IN_PROGRESS", resolved: 2, next: { index: 2 } });
    expect(procedureProgress({ status: "TODO", steps: [{ title: "x", status: "TODO" as const }] }, today)).toMatchObject({ state: "TODO", next: { index: 0 } });
    expect(procedureProgress({ status: "NOT_NEEDED", steps }, today)).toMatchObject({ state: "NOT_NEEDED", current: null, next: null });
    expect(procedureProgress({ status: "DONE", steps: steps.map((s) => ({ ...s, status: "DONE" as const })) }, today)).toMatchObject({ state: "DONE", current: null, next: null });
    // No steps: the procedure's own status.
    expect(procedureProgress({ status: "WAITING", steps: [] }, today)).toMatchObject({ state: "WAITING", total: 0, current: null });
  });

  it("sums up a move and lists the next steps for Today", () => {
    const today = "2026-11-29";
    const visa = { id: "visa", title: "Visa", status: "WAITING" as const, dueDate: null, steps: [{ id: "v1", title: "Déposer", status: "WAITING" as const, waitingSince: "2026-11-01" }, { id: "v2", title: "Recevoir", status: "TODO" as const }] };
    const bank = { id: "bank", title: "Banque", status: "TODO" as const, dueDate: "2026-12-20", steps: [{ id: "b1", title: "Choisir", status: "TODO" as const }] };
    const health = { id: "health", title: "Santé", status: "IN_PROGRESS" as const, dueDate: null, steps: [{ id: "h1", title: "Formulaire", status: "DONE" as const }, { id: "h2", title: "Carte", status: "TODO" as const, dueDate: "2026-12-05" }] };
    const done = { id: "mail", title: "Courrier", status: "DONE" as const, dueDate: null, steps: [{ id: "m1", title: "Suivre", status: "DONE" as const }] };
    const bare = { id: "box", title: "Box", status: "TODO" as const, dueDate: "2026-12-01", steps: [] };
    const o = moveProceduresOverview([visa, bank, health, done, bare], today);
    expect(o).toMatchObject({ total: 5, open: 4, waiting: 1, waitingTooLong: 1, done: 1, steps: { total: 6, resolved: 2 } });
    expect(o.next).toMatchObject({ procedure: { id: "health" }, step: { id: "h2" }, dueDate: "2026-12-05" }); // soonest due
    const entries = procedureTodayEntries([visa, bank, health, done, bare], today);
    expect(entries.map((e) => [e.kind, e.step.id])).toEqual([
      ["WAITING_TOO_LONG", "v1"],
      ["NEXT_STEP", "b1"],
      ["NEXT_STEP", "h2"],
    ]);
    expect(entries[1]).toMatchObject({ dueDate: "2026-12-20" }); // the procedure's due day when the step has none
  });

  it("links the required documents by label", () => {
    expect(requiredDocumentsState({ requiredDocuments: ["Passeport valide", "CV"], documentLinks: [{ label: "passeport valide", documentId: "d1" }] })).toEqual([
      { label: "Passeport valide", documentId: "d1" },
      { label: "CV", documentId: null },
    ]);
    expect(keepLinksFor(["CV"], [{ label: "Passeport", documentId: "d1" }, { label: "cv", documentId: "d2" }])).toEqual([{ label: "cv", documentId: "d2" }]);
  });

  it("ships templates whose steps say what they bring only with allowed values", () => {
    let outcomes = 0;
    for (const t of PROCEDURE_TEMPLATES) {
      for (const p of t.procedures) {
        for (const s of p.steps) {
          if (s.outcomeKinds?.length) expect(s.outcome).toBeTruthy();
          if (s.outcome) {
            outcomes++;
            expect(s.outcome).not.toMatch(/—/);
          }
          if (s.expectedDays !== undefined && s.expectedDays !== null) expect(s.expectedDays).toBeGreaterThan(0);
        }
      }
    }
    expect(outcomes).toBeGreaterThan(50);
    // Carried to the steps of a move.
    const ca = PROCEDURE_TEMPLATES.find((t) => t.key === "FR-CA")!;
    const steps = proceduresFromTemplate(ca, { arrivalDate: "2027-03-01", country: "Canada" }).flatMap((p) => p.steps);
    expect(steps.some((s) => s.outcomeKinds.includes("DOCUMENT") && s.outcome)).toBe(true);
  });

  it("reads country names", () => {
    expect(countryCode("Belgique")).toBe("BE");
    expect(countryCode("États-Unis")).toBe("US");
    expect(countryCode("ca")).toBe("CA");
    expect(countryCode("Narnia")).toBeNull();
  });

  it("keeps only https links from a research", () => {
    const [p] = proceduresFromResearch(
      {
        country: "Japon",
        caveats: [],
        procedures: [
          {
            key: "visa",
            title: "Demander le visa",
            category: "VISA",
            summary: "…",
            appliesIf: null,
            when: -60,
            officialUrl: "http://insecure.example",
            sources: [
              { label: "MOFA", url: "https://www.mofa.go.jp/" },
              { label: "Blog", url: "javascript:alert(1)" },
            ],
            steps: [
              { title: "Remplir le formulaire", detail: null, officialUrl: "https://www.fr.emb-japan.go.jp/", requiredDocuments: [], expectedDays: 5, outcome: "Le visa est collé dans le passeport", outcomeKinds: ["DOCUMENT", "DOCUMENT"] },
              { title: "Payer", detail: null, officialUrl: null, requiredDocuments: [], expectedDays: 0, outcome: " ", outcomeKinds: ["EMAIL"] },
            ],
          },
        ],
      },
      { arrivalDate: "2027-04-01", country: "Japon" },
      "2026-11-23",
    );
    expect(p).toMatchObject({ source: "AI", officialUrl: null, dueDate: "2027-01-31", checkedAt: "2026-11-23" });
    expect(p.sources).toEqual([{ label: "MOFA", url: "https://www.mofa.go.jp/" }]);
    expect(p.steps[0].officialUrl).toBe("https://www.fr.emb-japan.go.jp/");
    expect(p.steps[0]).toMatchObject({ expectedDays: 5, outcome: "Le visa est collé dans le passeport", outcomeKinds: ["DOCUMENT"] });
    // No outcome: no kinds; an impossible processing time is dropped.
    expect(p.steps[1]).toMatchObject({ expectedDays: null, outcome: null, outcomeKinds: [] });
  });

  it("ships valid templates with official https links", () => {
    for (const t of PROCEDURE_TEMPLATES) {
      expect(t.procedures.length).toBeGreaterThan(0);
      for (const p of t.procedures) {
        if (p.officialUrl) expect(p.officialUrl).toMatch(/^https:\/\//);
        expect(p.title).not.toMatch(/—/);
      }
    }
  });
});

describe("procedures (database)", () => {
  let moveId: string;
  const today = todayISO("Europe/Paris");

  beforeAll(async () => {
    useTempStorage();
    await createTestDb();
    moveId = (await createMove({ title: "Stage · Bruxelles", city: "Bruxelles", country: "Belgique", arrivalDate: addDays(today, 30) }, USER)).id;
  });

  it("adds procedures, skips duplicates and follows the steps", async () => {
    const first = await addProcedures(moveId, [{ title: "Ouvrir un compte bancaire", category: "BANK", dueDate: addDays(today, 3), steps: [{ title: "Choisir la banque" }, { title: "Prendre rendez-vous" }] }], USER);
    expect(first.added).toBe(1);
    expect((await addProcedures(moveId, [{ title: "ouvrir un compte bancaire", category: "BANK" }], USER)).added).toBe(0);
    let [p] = await listProcedures(moveId);
    expect(p.steps.map((s) => s.title)).toEqual(["Choisir la banque", "Prendre rendez-vous"]);
    await updateStep(p.steps[0].id, { done: true });
    [p] = await listProcedures(moveId);
    expect(p.status).toBe("IN_PROGRESS");
    await updateStep(p.steps[1].id, { done: true });
    [p] = await listProcedures(moveId);
    expect(p.status).toBe("DONE");
  });

  it("marks researched procedures as to check until verified", async () => {
    const { ids } = await addProcedures(moveId, [{ title: "Demander la carte E", category: "RESIDENCE", officialUrl: "https://www.ibz.be/", sources: [{ label: "IBZ", url: "https://www.ibz.be/" }] }], USER, "AI");
    let p = (await listProcedures(moveId)).find((x) => x.id === ids[0])!;
    expect(p.toCheck).toBe(true);
    expect(p.sources).toEqual([{ label: "IBZ", url: "https://www.ibz.be/" }]);
    await updateProcedure(p.id, { verified: true }, USER);
    p = (await listProcedures(moveId)).find((x) => x.id === ids[0])!;
    expect(p.toCheck).toBe(false);
  });

  it("applies the templates that fit the destination once", async () => {
    const fitting = PROCEDURE_TEMPLATES.filter((t) => t.from === "FR" && (t.to === "*" || t.to === "BE"));
    const first = await addProceduresFromTemplates(moveId, null, USER);
    expect(first.templates.sort()).toEqual(fitting.map((t) => t.key).sort());
    const again = await addProceduresFromTemplates(moveId, null, USER);
    expect(again.added).toBe(0);
  });

  it("shows due procedures on Today and exports them", async () => {
    await addProcedures(moveId, [{ title: "Résilier la box internet", category: "OTHER", dueDate: addDays(today, 2) }], USER);
    const data = await getToday({ horizonDays: 7 });
    const item = [...data.overdue, ...data.dueToday, ...data.upcoming].find((i) => i.kind === "PROCEDURE" && i.title === "Résilier la box internet");
    expect(item).toMatchObject({ href: `/moves/${moveId}?tab=procedures`, subtitle: "Stage · Bruxelles" });

    const file = await exportAll();
    expect(file.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    expect(file.counts.procedures).toBeGreaterThan(0);
    expect(file.counts.procedureSteps).toBeGreaterThan(0);
    // A v2 export (before procedures) still imports.
    const v2 = parseExport({ app: "career-os", schemaVersion: 2, exportedAt: "2026-11-01T00:00:00Z", counts: {}, data: { moves: [] } });
    expect(v2.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    expect(v2.data.procedures).toEqual([]);
  });
});

describe("procedure steps, Today and the inbox (database)", () => {
  let moveId: string;
  let visaId: string;
  const today = todayISO("Europe/Paris");

  beforeAll(async () => {
    useTempStorage();
    await createTestDb();
    moveId = (await createMove({ title: "VIE · Montréal", city: "Montréal", country: "Canada", arrivalDate: addDays(today, 60) }, USER)).id;
    const { ids } = await addProcedures(
      moveId,
      [
        {
          title: "Obtenir le permis EIC",
          category: "VISA",
          officialUrl: "https://www.canada.ca/fr/immigration-refugies-citoyennete/services/travailler-canada/eic.html",
          steps: [
            { title: "Créer son profil EIC dans le compte IRCC", requiredDocuments: ["Passeport valide"] },
            { title: "Déposer la demande de permis", expectedDays: 56, outcome: "IRCC émet une lettre d'introduction une fois la demande approuvée", outcomeKinds: ["DECISION", "DOCUMENT"] },
            { title: "Recevoir la lettre d'introduction" },
          ],
        },
        { title: "Ouvrir un compte bancaire", category: "BANK", dueDate: addDays(today, 40), steps: [{ title: "Choisir la banque" }] },
      ],
      USER,
    );
    visaId = ids[0];
  });

  const visa = async () => (await listProcedures(moveId)).find((p) => p.id === visaId)!;

  it("moves steps along with their own status and keeps the procedure in step", async () => {
    let p = await visa();
    expect(p.steps[1]).toMatchObject({ status: "TODO", expectedDays: 56, outcomeKinds: ["DECISION", "DOCUMENT"] });
    await updateStep(p.steps[0].id, { status: "DONE" });
    await updateStep(p.steps[1].id, { status: "WAITING" });
    p = await visa();
    expect(p.status).toBe("WAITING");
    expect(p.steps[0]).toMatchObject({ status: "DONE", done: true });
    expect(p.steps[1]).toMatchObject({ status: "WAITING", done: false, waitingSince: today });
    // The older "tick" still works.
    await updateStep(p.steps[0].id, { done: false });
    p = await visa();
    expect(p.steps[0]).toMatchObject({ status: "TODO", done: false, doneAt: null });
    expect(p.status).toBe("IN_PROGRESS");
    await updateStep(p.steps[0].id, { done: true, notes: "Profil créé le 3 novembre" });
    p = await visa();
    expect(p.steps[0]).toMatchObject({ status: "DONE", notes: "Profil créé le 3 novembre" });
    expect(p.status).toBe("WAITING");
  });

  it("keeps document links only for documents still required, and reorders steps", async () => {
    let p = await visa();
    const docId = "00000000-0000-4000-8000-000000000001";
    await updateStep(p.steps[0].id, { documentLinks: [{ label: "Passeport valide", documentId: docId }, { label: "Autre", documentId: docId }] });
    p = await visa();
    expect(p.steps[0].documentLinks).toEqual([{ label: "Passeport valide", documentId: docId }]);
    await updateStep(p.steps[0].id, { requiredDocuments: ["Copie du passeport"] });
    p = await visa();
    expect(p.steps[0].documentLinks).toEqual([]);

    const [a, b, c] = p.steps.map((s) => s.id);
    await moveStep(c, -1);
    p = await visa();
    expect(p.steps.map((s) => s.id)).toEqual([a, c, b]);
    await reorderSteps(visaId, [a, b, c]);
    p = await visa();
    expect(p.steps.map((s) => s.id)).toEqual([a, b, c]);
  });

  it("shows the next step of each procedure on Today, and the ones waiting too long", async () => {
    let data = await getToday({ horizonDays: 7 });
    // The visa waits for an answer (within the processing time): nothing to do. The bank's step is due in 40 days.
    expect(data.procedures.map((i) => (i.meta?.procedureStep as { stepTitle: string }).stepTitle)).toEqual(["Choisir la banque"]);
    expect(data.moves[0].procedures).toMatchObject({ open: 2, waiting: 1, next: { title: "Choisir la banque", procedureTitle: "Ouvrir un compte bancaire" } });

    // Waiting for 60 days, for 56 expected: time to follow up.
    const p = await visa();
    await testDb.update(procedureSteps).set({ waitingSince: addDays(today, -60) }).where(eq(procedureSteps.id, p.steps[1].id));
    data = await getToday({ horizonDays: 7 });
    expect(data.procedures[0]).toMatchObject({ kind: "PROCEDURE", href: `/moves/${moveId}?tab=procedures&step=${p.steps[1].id}`, meta: { procedureStep: { kind: "WAITING_TOO_LONG", waitingDays: 60, expectedDays: 56, position: 2, total: 3 } } });

    // A next step due in the coming days goes with the other dated items.
    const bank = (await listProcedures(moveId)).find((x) => x.title === "Ouvrir un compte bancaire")!;
    await updateStep(bank.steps[0].id, { dueDate: addDays(today, 2) });
    data = await getToday({ horizonDays: 7 });
    expect(data.upcoming.find((i) => i.key === `procedure-step:${bank.steps[0].id}`)).toMatchObject({ date: addDays(today, 2), title: "Choisir la banque" });
    expect(data.procedures.some((i) => i.key === `procedure-step:${bank.steps[0].id}`)).toBe(false);
  });

  it("proposes the step an imported e-mail is about and applies it", async () => {
    const p = await visa();
    const mail = [
      "From: IRCC <noreply@cic.gc.ca>",
      "To: moi@example.com",
      "Subject: Votre demande de permis EIC a été approuvée",
      "Date: Mon, 23 Nov 2026 10:00:00 +0000",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Bonjour, votre demande de permis de travail EIC a été approuvée. Vous trouverez ci-joint votre lettre d'introduction.",
    ].join("\r\n");
    const { item } = await createCapture({ file: { buffer: Buffer.from(mail, "utf8"), fileName: "approbation.eml", mimeType: "message/rfc822" } }, USER, { analyze: false });
    expect(item.extras.file).toMatchObject({ fileName: "approbation.eml" });

    const proposal = await inboxProcedureProposal(item.id);
    expect(proposal.options.map((o) => o.procedureTitle)).toContain("Obtenir le permis EIC");
    expect(proposal.file).toEqual({ fileName: "approbation.eml" });
    expect(proposal.candidates[0]).toMatchObject({ stepId: p.steps[1].id, effect: "COMPLETES", by: "RULES" });
    expect(proposal.candidates[0].reasons).toEqual(expect.arrayContaining(["KEYWORDS", "WAITING_STEP"]));

    // The assistant's reading wins when it names a listed step; a quote not in the item is dropped.
    const agent = (async () => ({ data: { matched: true, stepId: p.steps[1].id, effect: "COMPLETES", confidence: "HIGH", evidence: "votre demande de permis de travail EIC a été approuvée", documentLabel: "Lettre d'introduction IRCC" }, meta: {} })) as never;
    const stored = await matchInboxWithAssistant(item.id, { agent });
    expect(stored.match).toMatchObject({ stepId: p.steps[1].id, procedureId: visaId, confidence: "HIGH", documentLabel: "Lettre d'introduction IRCC" });
    const again = await inboxProcedureProposal(item.id);
    expect(again.candidates[0]).toMatchObject({ stepId: p.steps[1].id, by: "ASSISTANT" });
    expect(again.candidates.filter((c) => c.stepId === p.steps[1].id)).toHaveLength(1);
    expect(verifyStepMatch({ matched: true, stepId: "unknown", effect: "COMPLETES", confidence: "HIGH", evidence: null, documentLabel: null }, new Map([[p.steps[1].id, visaId]]), "x")).toBeNull();
    expect(verifyStepMatch({ matched: true, stepId: p.steps[1].id, effect: "WAITING", confidence: "HIGH", evidence: "jamais écrit", documentLabel: null }, new Map([[p.steps[1].id, visaId]]), "texte")).toMatchObject({ confidence: "LOW", evidence: null });

    const r = await applyInboxToStep(item.id, { stepId: p.steps[1].id, status: "DONE", saveDocument: true, documentName: "Lettre d'introduction IRCC", note: "E-mail du 23 novembre : demande approuvée" }, USER);
    expect(r).toMatchObject({ procedureId: visaId, step: { status: "DONE", position: 2 }, next: { title: "Recevoir la lettre d'introduction", position: 3 }, procedureDone: false });
    const after = await visa();
    expect(after.steps[1]).toMatchObject({ status: "DONE", notes: "E-mail du 23 novembre : demande approuvée", receivedDocumentIds: [r.documentId] });
    expect(after.status).toBe("IN_PROGRESS");
    expect((await getDocument(r.documentId!)).document.name).toBe("Lettre d'introduction IRCC");
    const inbox = await getInboxItem(item.id);
    expect(inbox).toMatchObject({ status: "CONVERTED", convertedType: "procedure_step", convertedId: p.steps[1].id });
    expect((await inboxProcedureProposal(item.id)).applied).toMatchObject({ stepId: p.steps[1].id, procedureTitle: "Obtenir le permis EIC", moveId });
  });

  it("takes the procedure step found by the capture analysis, checked against the open steps", async () => {
    const p = await visa();
    const last = p.steps[2];
    const { item } = await createCapture({ text: "Bonjour, votre lettre d'introduction est disponible dans votre compte IRCC. Merci." }, USER, { analyze: false });
    const base = { kind: "EMAIL", kindConfidence: "HIGH", title: "IRCC", summary: null, opportunity: null, fieldSources: [], communication: null, note: null, contacts: [], warnings: [] };
    // An id that is not an open step is dropped; a quote not in the text loses its evidence.
    let row = await submitAnalysis(item.id, { ...base, procedureStep: { stepId: "00000000-0000-4000-8000-000000000009", effect: "COMPLETES", confidence: "HIGH", evidence: null, documentLabel: null } }, USER);
    expect(storedResult(row)?.procedureStep).toBeNull();
    expect((await inboxProcedureProposal(item.id)).assistantChecked).toBe(true);
    row = await submitAnalysis(item.id, { ...base, procedureStep: { stepId: last.id, effect: "COMPLETES", confidence: "HIGH", evidence: "votre lettre d'introduction est disponible", documentLabel: null } }, USER);
    expect(storedResult(row)?.procedureStep).toMatchObject({ stepId: last.id, procedureId: visaId, evidence: "votre lettre d'introduction est disponible", confidence: "HIGH" });
    const proposal = await inboxProcedureProposal(item.id);
    expect(proposal.candidates[0]).toMatchObject({ stepId: last.id, by: "ASSISTANT", effect: "COMPLETES" });
    expect(proposal.canAskAssistant).toBe(false);
    // An analysis made before (no procedureStep at all) leaves the assistant to be asked.
    const older = await submitAnalysis(item.id, base, USER);
    expect(storedResult(older)?.procedureStep).toBeNull();
    // Filed: the review links to the step.
    await applyInboxToStep(item.id, { stepId: last.id, status: "DONE" }, USER);
    expect(await convertedTarget(await getInboxItem(item.id))).toEqual({ type: "procedure_step", href: `/moves/${moveId}?tab=procedures&step=${last.id}` });
    await updateStep(last.id, { status: "TODO" });
  });

  it("matches on words, acronyms and the official site without the assistant", () => {
    const list = [
      { id: "visa", title: "Obtenir le permis EIC", status: "WAITING" as const, officialUrl: "https://www.canada.ca/eic", steps: [{ id: "s1", title: "Créer son profil EIC", status: "DONE" as const }, { id: "s2", title: "Déposer la demande de permis", status: "WAITING" as const }] },
      { id: "bank", title: "Ouvrir un compte bancaire", status: "TODO" as const, steps: [{ id: "b1", title: "Choisir la banque", status: "TODO" as const }] },
    ];
    const [best] = stepCandidates({ text: "Nous avons bien reçu votre demande de permis EIC. Elle est en cours de traitement. https://www.canada.ca/suivi" }, list);
    expect(best).toMatchObject({ procedureId: "visa", stepId: "s2", effect: null });
    expect(best.reasons).toEqual(expect.arrayContaining(["SAME_SITE", "KEYWORDS", "WAITING_STEP", "CURRENT_STEP"]));
    expect(stepCandidates({ text: "Votre colis arrive demain." }, list)).toEqual([]);
    expect(suggestedEffect("Il manque un document : veuillez fournir une copie du passeport.", { status: "WAITING" })).toBe("REQUEST");
    expect(suggestedEffect("Nous avons bien reçu votre demande.", { status: "IN_PROGRESS" })).toBe("WAITING");
    expect(siteOf("dofi.ibz.be")).toBe("ibz.be");
    expect(siteOf("noreply.cic.gc.ca")).toBe("cic.gc.ca");
    expect(quoteFound("demande APPROUVÉE", "Votre demande approuvee.")).toBe(true);
  });

  it("exports the steps and upgrades older files", async () => {
    const file = await exportAll();
    expect(file.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    const step = file.data.procedureSteps.find((s) => s.status === "DONE" && s.notes);
    expect(step).toMatchObject({ receivedDocumentIds: expect.any(Array), documentLinks: expect.any(Array) });
    // A v8 file (steps without a status): a ticked step comes back done.
    const v8 = parseExport({ app: "career-os", schemaVersion: 8, exportedAt: "2026-11-01T00:00:00Z", counts: {}, data: { procedureSteps: [{ id: "s1", done: true }, { id: "s2", done: false }] } });
    expect(v8.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    expect(v8.data.procedureSteps.map((s) => s.status)).toEqual(["DONE", "TODO"]);
    // Round trip: restoring this export keeps the steps as they were.
    await importAll(JSON.parse(JSON.stringify(file)), "replace", USER);
    const back = await visa();
    expect(back.steps.map((s) => s.status)).toEqual(["DONE", "DONE", "TODO"]);
    expect(back.steps[1].expectedDays).toBe(56);
  });
});
