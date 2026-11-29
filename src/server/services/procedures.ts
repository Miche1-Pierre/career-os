/**
 * Administrative procedures of an installation project (spec v2, P3): from versioned templates (FR → BE…), from a
 * Claude research on official sources (any country, marked "à vérifier"), or typed by hand. Each step has its own
 * status (to do, in progress, waiting for an answer, done, not needed), the documents it needs (linked to the library)
 * and what it brings (an e-mail, a letter, a card…); the procedure status follows the steps.
 */
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import { moves, opportunities, procedures, procedureSteps, type Procedure, type ProcedureStep } from "@/server/db/schema";
import {
  countryCode,
  isResolved,
  keepLinksFor,
  OPEN_PROCEDURE_STATUSES,
  procedureInputSchema,
  procedurePatchSchema,
  procedureProgress,
  proceduresFromResearch,
  proceduresFromTemplate,
  procedureTodayEntries,
  statusFromSteps,
  stepInputSchema,
  stepPatchSchema,
  stepStatusChange,
  templatesFor,
  type NewProcedure,
  type NewStep,
  type ProcedureStatus,
} from "@/lib/procedures";
import { parseOffer } from "@/lib/offer";
import { CONTRACT_LABEL } from "@/lib/constants";
import { normalizeText } from "@/lib/text";
import { todayISO } from "@/lib/dates";
import { notFound, type Ctx } from "@/server/context";
import { generateStructured } from "@/server/ai";
import { proceduresResearchSystemPrompt, proceduresResearchTask } from "@/server/ai/prompts";
import { getTemplate, procedureTemplates, templateProcedureTitles } from "@/lib/procedure-templates";
import { userLocale } from "@/server/i18n";
import { sourceForUrl, trustedPromptBlock, type TrustedSourceLike } from "@/lib/trusted-sources";
import { serverT } from "@/server/i18n";
import { logAudit } from "./audit";
import { getSettings } from "./settings";
import { trustedSourcesFor } from "./trusted-sources";
import { aiOutputLanguage } from "@/server/ai/text";

export type ProcedureView = Procedure & { steps: ProcedureStep[]; toCheck: boolean };

/** Country the user leaves from (templates are written for French citizens leaving France). */
const ORIGIN = "FR";

async function todayForUser() {
  const settings = await getSettings();
  return todayISO(settings.general.timezone);
}

async function loadMove(moveId: string) {
  const [move] = await db.select().from(moves).where(and(eq(moves.id, moveId), isNull(moves.deletedAt)));
  if (!move) throw notFound("Move");
  return move;
}

export async function listProcedures(moveId: string): Promise<ProcedureView[]> {
  const rows = await db
    .select()
    .from(procedures)
    .where(and(eq(procedures.moveId, moveId), isNull(procedures.deletedAt)))
    .orderBy(sql`${procedures.dueDate} asc nulls last`, asc(procedures.position), asc(procedures.createdAt));
  if (!rows.length) return [];
  const steps = await db.select().from(procedureSteps).where(inArray(procedureSteps.procedureId, rows.map((r) => r.id))).orderBy(asc(procedureSteps.position));
  return rows.map((p) => ({ ...p, steps: steps.filter((s) => s.procedureId === p.id), toCheck: p.source === "AI" && !p.verifiedAt }));
}

/** Templates that fit a move (generic departure + origin → destination) and the ones already applied. */
export async function procedureTemplatesFor(moveId: string) {
  const move = await loadMove(moveId);
  const code = countryCode(move.country);
  const applied = await db.selectDistinct({ key: procedures.templateKey }).from(procedures).where(and(eq(procedures.moveId, moveId), isNull(procedures.deletedAt)));
  const appliedKeys = new Set(applied.map((a) => a.key).filter(Boolean));
  const templates = procedureTemplates(await userLocale());
  return {
    countryCode: code,
    suggested: templatesFor(templates, ORIGIN, code).map((t) => t.key),
    all: templates.map((t) => ({ key: t.key, title: t.title, checkedAt: t.checkedAt, count: t.procedures.length, applied: appliedKeys.has(t.key), caveats: t.caveats })),
  };
}

function stepColumns(s: NewStep) {
  return { title: s.title, detail: s.detail, officialUrl: s.officialUrl, requiredDocuments: s.requiredDocuments, expectedDays: s.expectedDays, outcome: s.outcome, outcomeKinds: [...new Set(s.outcomeKinds)] };
}

/** A step given by Claude (MCP) or typed by hand, with only the fields a new step takes. */
function newStepFrom(s: z.infer<typeof stepInputSchema>): NewStep {
  return { title: s.title, detail: s.detail ?? null, officialUrl: s.officialUrl ?? null, requiredDocuments: s.requiredDocuments ?? [], expectedDays: s.expectedDays ?? null, outcome: s.outcome ?? null, outcomeKinds: s.outcomeKinds ?? [] };
}

async function insertProcedures(moveId: string, list: (NewProcedure & { sources?: { label: string; url: string }[] })[], ctx: Ctx) {
  const existing = await db.select({ templateKey: procedures.templateKey, key: procedures.key, title: procedures.title }).from(procedures).where(and(eq(procedures.moveId, moveId), isNull(procedures.deletedAt)));
  const seen = new Set(existing.flatMap((e) => [e.templateKey && e.key ? `${e.templateKey}:${e.key}` : null, normalizeText(e.title)]).filter(Boolean) as string[]);
  const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${procedures.position}), 0)::int` }).from(procedures).where(eq(procedures.moveId, moveId));
  let position = max;
  const created: string[] = [];
  for (const p of list) {
    const keys = [p.templateKey && p.key ? `${p.templateKey}:${p.key}` : null, normalizeText(p.title)].filter(Boolean) as string[];
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    const [row] = await db
      .insert(procedures)
      .values({
        moveId,
        templateKey: p.templateKey,
        key: p.key,
        title: p.title,
        category: p.category,
        country: p.country,
        summary: p.summary,
        appliesIf: p.appliesIf,
        dueDate: p.dueDate,
        officialUrl: p.officialUrl,
        sources: p.sources ?? [],
        source: p.source,
        checkedAt: p.checkedAt,
        position: ++position,
      })
      .returning();
    if (p.steps.length) await db.insert(procedureSteps).values(p.steps.map((s, i) => ({ procedureId: row.id, position: i + 1, ...stepColumns(s) })));
    created.push(row.id);
  }
  if (created.length) await logAudit(db, { entityType: "move", entityId: moveId, action: "UPDATE", summary: (await serverT("server.services.procedures"))("added", { count: created.length }) }, ctx);
  return created;
}

/** Adds the procedures of templates (default: those that fit the move). Already added ones are skipped. */
export async function addProceduresFromTemplates(moveId: string, templateKeys: string[] | null | undefined, ctx: Ctx) {
  const move = await loadMove(moveId);
  const destination = countryCode(move.country);
  // Written in the user's language at this moment; text already added to the move stays as it is.
  const locale = await userLocale();
  const fitting = templatesFor(procedureTemplates(locale), ORIGIN, destination);
  const chosen = templateKeys?.length ? templateKeys.map((k) => getTemplate(k, locale)).filter((t): t is NonNullable<typeof t> => !!t) : fitting;
  // Destination templates first: their country-specific version wins over the generic one.
  const templates = [...chosen].sort((a, b) => Number(a.to === "*") - Number(b.to === "*"));
  const today = await todayForUser();
  // A procedure already added in another language counts as there.
  const existing = new Set((await listProcedures(moveId)).map((p) => normalizeText(p.title)));
  const list = templates
    .flatMap((t) => proceduresFromTemplate(t, move, "TEMPLATE", { destination, today }))
    .filter((p) => !templateProcedureTitles(p.templateKey!, p.key!).some((title) => existing.has(normalizeText(title))));
  const created = await insertProcedures(moveId, list, ctx);
  return { added: created.length, templates: templates.map((t) => t.key) };
}

/** Trusted "visas et démarches" sources for a move: the destination's, the EU ones, then the origin's (FR). */
export async function trustedForMove(move: { country: string | null }) {
  return trustedSourcesFor({ countries: [countryCode(move.country), ORIGIN], categories: ["PROCEDURES"] });
}

/**
 * Sources of researched procedures named after the user's trusted sources (listed first) when they come from one.
 * Returns the names of the trusted sources used. Pure.
 */
export function labelTrustedSources<P extends { sources: { label: string; url: string }[]; officialUrl: string | null }>(list: P[], trusted: TrustedSourceLike[]): { procedures: P[]; used: string[] } {
  const used = new Set<string>();
  const procedures = list.map((p) => {
    const tagged = p.sources.map((s, i) => {
      const t = sourceForUrl(trusted, s.url);
      if (t) used.add(t.name);
      return { s: t ? { label: t.name, url: s.url } : s, rank: t ? trusted.indexOf(t) : trusted.length, i };
    });
    const official = sourceForUrl(trusted, p.officialUrl);
    if (official) used.add(official.name);
    tagged.sort((a, b) => a.rank - b.rank || a.i - b.i);
    return { ...p, sources: tagged.map((x) => x.s) };
  });
  return { procedures, used: [...used] };
}

/** Claude looks up the procedures on official sites (web search). Results are marked "à vérifier". */
export async function researchProcedures(moveId: string, ctx: Ctx, options: { agent?: typeof generateStructured } = {}) {
  const move = await loadMove(moveId);
  const settings = await getSettings();
  const trusted = await trustedForMove(move);
  const opp = move.opportunityId ? (await db.select().from(opportunities).where(eq(opportunities.id, move.opportunityId)))[0] : null;
  const offer = parseOffer(opp?.details);
  const current = await listProcedures(moveId);
  const situation = {
    nationality: "French",
    leavingFrom: "France",
    destination: [move.city, move.country].filter(Boolean).join(", "),
    arrivalDate: move.arrivalDate,
    departureDate: move.departureDate,
    contract: offer?.contractLabel ?? (offer?.contractType ? CONTRACT_LABEL[offer.contractType] : opp?.type ?? null),
    workAddress: move.workAddress,
  };
  const prompt = [
    `SITUATION:\n${JSON.stringify(situation, null, 1)}`,
    trustedPromptBlock(trusted, "official information on visas and administrative procedures"),
    `ALREADY IN THE USER'S LIST:\n${current.map((p) => `- ${p.title}`).join("\n") || "(none)"}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const agent = options.agent ?? generateStructured;
  const { data } = await agent({ ...proceduresResearchTask, system: proceduresResearchSystemPrompt(await aiOutputLanguage(settings)), prompt, timeoutMs: 900_000, webTools: true });
  const today = new Date().toISOString().slice(0, 10);
  const { procedures: list, used } = labelTrustedSources(proceduresFromResearch(data, move, today), trusted);
  const created = await insertProcedures(moveId, list, ctx);
  return { added: created.length, caveats: data.caveats, trustedUsed: used };
}

/** Adds procedures given by Claude Code (MCP) or typed by hand. */
export async function addProcedures(moveId: string, list: unknown[], ctx: Ctx, source: "AI" | "USER" = "USER") {
  await loadMove(moveId);
  const parsed = list.map((raw) => {
    const r = raw as Record<string, unknown>;
    const input = procedureInputSchema.parse(r);
    const steps = Array.isArray(r.steps) ? r.steps.map((s) => stepInputSchema.parse(s)) : [];
    const sources = Array.isArray(r.sources) ? (r.sources as { label?: string; url?: string }[]).filter((s) => typeof s.url === "string" && /^https:\/\//.test(s.url)).map((s) => ({ label: String(s.label ?? s.url), url: String(s.url) })) : [];
    return {
      templateKey: null,
      key: null,
      title: input.title,
      category: input.category,
      country: input.country ?? null,
      summary: input.summary ?? null,
      appliesIf: null,
      dueDate: input.dueDate ?? null,
      officialUrl: input.officialUrl ?? null,
      source,
      checkedAt: source === "AI" ? new Date().toISOString().slice(0, 10) : null,
      sources,
      steps: steps.map(newStepFrom),
    } satisfies NewProcedure & { sources: { label: string; url: string }[] };
  });
  const created = await insertProcedures(moveId, parsed, ctx);
  return { added: created.length, ids: created };
}

export async function updateProcedure(id: string, raw: unknown, ctx: Ctx) {
  const { verified, ...patch } = procedurePatchSchema.parse(raw);
  const [before] = await db.select().from(procedures).where(and(eq(procedures.id, id), isNull(procedures.deletedAt)));
  if (!before) throw notFound("Procedure");
  const values: Partial<typeof procedures.$inferInsert> = { ...patch };
  if (verified !== undefined) values.verifiedAt = verified ? new Date() : null;
  const [row] = await db.update(procedures).set(values).where(eq(procedures.id, id)).returning();
  await logAudit(db, { entityType: "move", entityId: before.moveId, action: "UPDATE", summary: (await serverT("server.services.procedures"))("updated", { title: row.title }) }, ctx);
  return row;
}

export async function deleteProcedure(id: string, ctx: Ctx) {
  const [row] = await db.update(procedures).set({ deletedAt: new Date() }).where(eq(procedures.id, id)).returning();
  if (!row) throw notFound("Procedure");
  await logAudit(db, { entityType: "move", entityId: row.moveId, action: "UPDATE", summary: (await serverT("server.services.procedures"))("removed", { title: row.title }) }, ctx);
  return { deleted: true };
}

async function syncStatus(procedureId: string) {
  const [p] = await db.select().from(procedures).where(eq(procedures.id, procedureId));
  if (!p) return;
  const steps = await db.select({ status: procedureSteps.status, done: procedureSteps.done }).from(procedureSteps).where(eq(procedureSteps.procedureId, procedureId));
  const next = statusFromSteps(p.status, steps);
  if (next !== p.status) await db.update(procedures).set({ status: next }).where(eq(procedures.id, procedureId));
}

async function assertProcedure(procedureId: string) {
  const [p] = await db.select().from(procedures).where(and(eq(procedures.id, procedureId), isNull(procedures.deletedAt)));
  if (!p) throw notFound("Procedure");
  return p;
}

export async function addStep(procedureId: string, raw: unknown) {
  await assertProcedure(procedureId);
  const input = stepInputSchema.parse(raw);
  const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${procedureSteps.position}), 0)::int` }).from(procedureSteps).where(eq(procedureSteps.procedureId, procedureId));
  const status: ProcedureStatus = input.status ?? (input.done ? "DONE" : "TODO");
  const change = stepStatusChange({ status: "TODO", waitingSince: null }, status, await todayForUser());
  const [row] = await db
    .insert(procedureSteps)
    .values({
      procedureId,
      position: max + 1,
      ...stepColumns(newStepFrom(input)),
      ...change,
      doneAt: change.done ? new Date() : null,
      dueDate: input.dueDate ?? null,
      documentVersionIds: input.documentVersionIds ?? [],
      documentLinks: keepLinksFor(input.requiredDocuments ?? [], input.documentLinks ?? []),
      receivedDocumentIds: input.receivedDocumentIds ?? [],
      notes: input.notes ?? null,
    })
    .returning();
  await syncStatus(procedureId);
  return row;
}

/**
 * Changes a step. `status` moves it along (waiting day and `done` follow); the older `done` flag still works
 * (true = done, false = back to do). Links to library documents are kept only for documents still required.
 */
export async function updateStep(stepId: string, raw: unknown) {
  const { done, status, ...patch } = stepPatchSchema.parse(raw);
  const [before] = await db.select().from(procedureSteps).where(eq(procedureSteps.id, stepId));
  if (!before) throw notFound("Step");
  const values: Partial<typeof procedureSteps.$inferInsert> = { ...patch };
  if (patch.outcomeKinds) values.outcomeKinds = [...new Set(patch.outcomeKinds)];
  const next: ProcedureStatus | undefined = status ?? (done === undefined ? undefined : done ? "DONE" : isResolved(before.status) ? "TODO" : before.status);
  if (next && next !== before.status) {
    Object.assign(values, stepStatusChange(before, next, await todayForUser()));
    values.doneAt = isResolved(next) ? (isResolved(before.status) ? before.doneAt : new Date()) : null;
  }
  if (patch.requiredDocuments || patch.documentLinks) values.documentLinks = keepLinksFor(patch.requiredDocuments ?? before.requiredDocuments, patch.documentLinks ?? before.documentLinks);
  const [row] = await db.update(procedureSteps).set(values).where(eq(procedureSteps.id, stepId)).returning();
  await syncStatus(row.procedureId);
  return row;
}

/** Puts the steps of a procedure in the given order (ids missing from the list keep their place after). */
export async function reorderSteps(procedureId: string, stepIds: string[]) {
  const steps = await db.select({ id: procedureSteps.id }).from(procedureSteps).where(eq(procedureSteps.procedureId, procedureId)).orderBy(asc(procedureSteps.position));
  if (!steps.length) throw notFound("Procedure");
  const known = new Set(steps.map((s) => s.id));
  const order = [...new Set(stepIds.filter((id) => known.has(id))), ...steps.map((s) => s.id).filter((id) => !stepIds.includes(id))];
  for (const [i, id] of order.entries()) await db.update(procedureSteps).set({ position: i + 1 }).where(eq(procedureSteps.id, id));
  await syncStatus(procedureId);
  return { order };
}

/** Moves a step one place up (-1) or down (+1). */
export async function moveStep(stepId: string, direction: -1 | 1) {
  const [step] = await db.select().from(procedureSteps).where(eq(procedureSteps.id, stepId));
  if (!step) throw notFound("Step");
  const ids = (await db.select({ id: procedureSteps.id }).from(procedureSteps).where(eq(procedureSteps.procedureId, step.procedureId)).orderBy(asc(procedureSteps.position))).map((s) => s.id);
  const i = ids.indexOf(stepId);
  const j = i + direction;
  if (j < 0 || j >= ids.length) return { order: ids };
  [ids[i], ids[j]] = [ids[j], ids[i]];
  return reorderSteps(step.procedureId, ids);
}

export async function deleteStep(stepId: string) {
  const [row] = await db.delete(procedureSteps).where(eq(procedureSteps.id, stepId)).returning();
  if (!row) throw notFound("Step");
  await syncStatus(row.procedureId);
  return { deleted: true };
}

/** Step with its procedure and move (inbox, MCP). */
export async function getStepContext(stepId: string) {
  const [row] = await db
    .select({ step: procedureSteps, procedure: procedures, move: { id: moves.id, title: moves.title } })
    .from(procedureSteps)
    .innerJoin(procedures, eq(procedures.id, procedureSteps.procedureId))
    .innerJoin(moves, eq(moves.id, procedures.moveId))
    .where(and(eq(procedureSteps.id, stepId), isNull(procedures.deletedAt), isNull(moves.deletedAt)));
  if (!row) throw notFound("Step");
  return row;
}

/** Adds a received document (library) to a step, once. */
export async function addReceivedDocument(stepId: string, documentId: string) {
  const { step } = await getStepContext(stepId);
  if (step.receivedDocumentIds.includes(documentId)) return step;
  return updateStep(stepId, { receivedDocumentIds: [...step.receivedDocumentIds, documentId].slice(-15) });
}

/** Appends a line to the notes of a step. */
export async function appendStepNote(stepId: string, line: string) {
  const { step } = await getStepContext(stepId);
  const text = line.trim();
  if (!text) return step;
  return updateStep(stepId, { notes: [step.notes?.trim(), text].filter(Boolean).join("\n").slice(-10_000) });
}

export type ActiveProcedure = ProcedureView & { moveTitle: string };

/**
 * Open procedures of the moves still under way (not archived, not finished), with their steps: Today, the inbox.
 * A move already "installé" keeps its paperwork (registration, bank…).
 */
export async function activeProcedures(): Promise<ActiveProcedure[]> {
  const rows = await db
    .select({ procedure: procedures, moveTitle: moves.title })
    .from(procedures)
    .innerJoin(moves, eq(moves.id, procedures.moveId))
    .where(and(isNull(procedures.deletedAt), isNull(moves.deletedAt), isNull(moves.archivedAt), ne(moves.status, "DONE"), inArray(procedures.status, OPEN_PROCEDURE_STATUSES)))
    .orderBy(asc(moves.createdAt), sql`${procedures.dueDate} asc nulls last`, asc(procedures.position), asc(procedures.createdAt));
  if (!rows.length) return [];
  const steps = await db.select().from(procedureSteps).where(inArray(procedureSteps.procedureId, rows.map((r) => r.procedure.id))).orderBy(asc(procedureSteps.position));
  return rows.map(({ procedure: p, moveTitle }) => ({ ...p, moveTitle, steps: steps.filter((s) => s.procedureId === p.id), toCheck: p.source === "AI" && !p.verifiedAt }));
}

/** Today: the next step of each open procedure, and the steps waiting longer than expected for an answer. */
export async function procedureStepsForToday(today: string) {
  return procedureTodayEntries(await activeProcedures(), today);
}

/** Short "where it stands" of a procedure for Claude (MCP): current step, next one, waiting days. */
export function progressForAssistant(p: ProcedureView, today: string) {
  const progress = procedureProgress(p, today);
  return {
    state: progress.state,
    stepsDone: progress.resolved,
    stepsTotal: progress.total,
    currentStep: progress.current ? { stepId: progress.current.step.id, position: progress.current.index + 1, title: progress.current.step.title, status: progress.current.status, waitingDays: progress.current.waitingDays, waitingTooLong: progress.current.waitingTooLong } : null,
  };
}

/**
 * Open procedures without steps that have a due date, across active moves (for Today). Procedures with steps show
 * their next step instead (`procedureStepsForToday`).
 */
export async function dueProcedures(until: string) {
  return db
    .select({ procedure: procedures, moveTitle: moves.title })
    .from(procedures)
    .innerJoin(moves, eq(moves.id, procedures.moveId))
    .where(
      and(
        isNull(procedures.deletedAt),
        isNull(moves.deletedAt),
        isNull(moves.archivedAt),
        inArray(procedures.status, OPEN_PROCEDURE_STATUSES),
        sql`${procedures.dueDate} is not null and ${procedures.dueDate} <= ${until}`,
        sql`not exists (select 1 from ${procedureSteps} where ${procedureSteps.procedureId} = ${procedures.id})`,
      ),
    )
    .orderBy(asc(procedures.dueDate));
}
