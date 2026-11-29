/**
 * Administrative procedures of an installation project (spec v2, P3). Pure and client-safe.
 *
 * Templates by country pair live in `src/lib/procedure-templates/*.json` (versioned, official sources cited). Applying a
 * template to a move turns its relative timings ("8 days after arrival") into due dates.
 */
import { z } from "zod";
import { addDays, diffDays, isISODate } from "./dates";
import { normalizeText } from "./text";

export const PROCEDURE_CATEGORIES = ["VISA", "RESIDENCE", "HEALTH", "TAX", "BANK", "TRANSPORT", "INSURANCE", "OTHER"] as const;
export type ProcedureCategory = (typeof PROCEDURE_CATEGORIES)[number];
export const PROCEDURE_CATEGORY_LABEL: Record<ProcedureCategory, string> = {
  VISA: "Visa et permis",
  RESIDENCE: "Résidence",
  HEALTH: "Santé",
  TAX: "Impôts",
  BANK: "Banque",
  TRANSPORT: "Transport",
  INSURANCE: "Assurances",
  OTHER: "Autres",
};

export const PROCEDURE_STATUSES = ["TODO", "IN_PROGRESS", "WAITING", "DONE", "NOT_NEEDED"] as const;
export type ProcedureStatus = (typeof PROCEDURE_STATUSES)[number];
export const PROCEDURE_STATUS_LABEL: Record<ProcedureStatus, string> = {
  TODO: "À faire",
  IN_PROGRESS: "En cours",
  WAITING: "En attente",
  DONE: "Fait",
  NOT_NEEDED: "Pas nécessaire",
};
export const OPEN_PROCEDURE_STATUSES: ProcedureStatus[] = ["TODO", "IN_PROGRESS", "WAITING"];
/** A step (or procedure) with one of these statuses no longer needs anything. */
export const RESOLVED_STATUSES: ProcedureStatus[] = ["DONE", "NOT_NEEDED"];
export const isResolved = (status: ProcedureStatus) => status === "DONE" || status === "NOT_NEEDED";

/**
 * What the user receives at the end of a step, i.e. what unlocks the next one: an e-mail, a postal letter, a document
 * (certificate, attestation, permit), a card, an appointment, a number (social security, dossier), a decision.
 */
export const STEP_OUTCOME_KINDS = ["EMAIL", "LETTER", "DOCUMENT", "CARD", "APPOINTMENT", "NUMBER", "DECISION"] as const;
export type StepOutcomeKind = (typeof STEP_OUTCOME_KINDS)[number];

/** A required document of a step given by a document of the library (matched on the label). */
export interface StepDocumentLink {
  label: string;
  documentId: string;
}

/** Without a processing time from the source, a step waiting longer than this deserves a follow-up. */
export const WAITING_REMINDER_DAYS = 14;

/** TEMPLATE = from a versioned template, AI = found by Claude (to check), USER = typed by hand. */
export const PROCEDURE_SOURCES = ["TEMPLATE", "AI", "USER"] as const;
export type ProcedureSource = (typeof PROCEDURE_SOURCES)[number];

const url = z.string().trim().max(2048).regex(/^https:\/\/[^\s]+$/i, "https URL expected");
const text = (max: number) => z.string().trim().max(max).nullable().optional();
const isoDate = z.string().refine(isISODate, "Expected YYYY-MM-DD").nullable().optional();

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

const outcomeKinds = z.array(z.enum(STEP_OUTCOME_KINDS)).max(STEP_OUTCOME_KINDS.length);
const expectedDays = z.number().int().min(1).max(730);

export const templateStepSchema = z.object({
  title: z.string().trim().min(1).max(300),
  detail: text(1000),
  officialUrl: url.nullable().optional(),
  requiredDocuments: z.array(z.string().trim().min(1).max(200)).max(15).nullable().optional(),
  /** Usual processing time in days, only when the official source states it. */
  expectedDays: expectedDays.nullable().optional(),
  /** What the user receives at the end of the step (what unlocks the next one), as the source says it. */
  outcome: text(500),
  outcomeKinds: outcomeKinds.nullable().optional(),
});

export const templateProcedureSchema = z.object({
  key: z.string().trim().min(1).max(60),
  title: z.string().trim().min(1).max(300),
  category: z.enum(PROCEDURE_CATEGORIES),
  summary: text(1000),
  appliesIf: text(300),
  /** Days relative to the arrival date (negative = before). */
  when: z.number().int().min(-730).max(730).nullable().optional(),
  officialUrl: url.nullable().optional(),
  steps: z.array(templateStepSchema).max(12).default([]),
  /** Destinations (ISO codes, or "EUROPE" = EU, EEA, Switzerland, UK) where it applies / does not apply. */
  onlyFor: z.array(z.string().trim().min(2).max(10)).max(60).optional(),
  skipFor: z.array(z.string().trim().min(2).max(10)).max(60).optional(),
});

export const procedureTemplateSchema = z.object({
  key: z.string().trim().min(1).max(40),
  from: z.string().trim().length(2),
  to: z.string().trim().min(1).max(2),
  title: z.string().trim().min(1).max(200),
  checkedAt: z.string().refine(isISODate, "Expected YYYY-MM-DD"),
  procedures: z.array(templateProcedureSchema).min(1).max(30),
  caveats: z.array(z.string().max(500)).max(15).default([]),
});
export type ProcedureTemplate = z.infer<typeof procedureTemplateSchema>;
export type TemplateProcedure = z.infer<typeof templateProcedureSchema>;

/** EU, EEA, Switzerland and the UK (where the CEAM works and an international driving permit is not needed). */
export const EUROPE = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "IS", "LI", "NO", "CH", "GB"];

function inList(code: string | null, list: string[] | undefined) {
  if (!code || !list) return false;
  return list.some((x) => x.toUpperCase() === code || (x.toUpperCase() === "EUROPE" && EUROPE.includes(code)));
}

/** Whether a template procedure applies to a destination (unknown destination: kept). Pure. */
export function appliesTo(p: Pick<TemplateProcedure, "onlyFor" | "skipFor">, destination: string | null): boolean {
  if (!destination) return true;
  const code = destination.toUpperCase();
  if (p.onlyFor?.length && !inList(code, p.onlyFor)) return false;
  return !inList(code, p.skipFor);
}

/**
 * Templates matching a trip: the origin → destination one first (its country-specific links win over the generic
 * ones on duplicates), then the generic departure template of the origin.
 */
export function templatesFor(templates: ProcedureTemplate[], from: string, to: string | null): ProcedureTemplate[] {
  const f = from.toUpperCase();
  const t = to?.toUpperCase() ?? null;
  const fitting = templates.filter((tpl) => tpl.from.toUpperCase() === f && (tpl.to === "*" || (t !== null && tpl.to.toUpperCase() === t)));
  return [...fitting.filter((tpl) => tpl.to !== "*"), ...fitting.filter((tpl) => tpl.to === "*")];
}

export interface NewProcedure {
  templateKey: string | null;
  key: string | null;
  title: string;
  category: ProcedureCategory;
  country: string | null;
  summary: string | null;
  appliesIf: string | null;
  dueDate: string | null;
  officialUrl: string | null;
  source: ProcedureSource;
  checkedAt: string | null;
  steps: NewStep[];
}

export interface NewStep {
  title: string;
  detail: string | null;
  officialUrl: string | null;
  requiredDocuments: string[];
  expectedDays: number | null;
  outcome: string | null;
  outcomeKinds: StepOutcomeKind[];
}

/**
 * Procedures of a template for a move: those that apply to the destination, due dates from the arrival date (a date
 * already past when the template is added becomes today), keys kept to avoid duplicates. Pure.
 */
export function proceduresFromTemplate(
  template: ProcedureTemplate,
  move: { arrivalDate: string | null; country: string | null },
  source: ProcedureSource = "TEMPLATE",
  options: { destination?: string | null; today?: string | null } = {},
): NewProcedure[] {
  const due = (when: number | null | undefined) => {
    if (!move.arrivalDate || when === null || when === undefined) return null;
    const d = addDays(move.arrivalDate, when);
    return options.today && d < options.today ? options.today : d;
  };
  return template.procedures.filter((p) => appliesTo(p, options.destination ?? null)).map((p) => ({
    templateKey: template.key,
    key: p.key,
    title: p.title,
    category: p.category,
    country: template.to === "*" ? template.from : (move.country ?? template.to),
    summary: p.summary ?? null,
    appliesIf: p.appliesIf ?? null,
    dueDate: due(p.when),
    officialUrl: p.officialUrl ?? null,
    source,
    checkedAt: template.checkedAt,
    steps: p.steps.map((s) => ({
      title: s.title,
      detail: s.detail ?? null,
      officialUrl: s.officialUrl ?? null,
      requiredDocuments: s.requiredDocuments ?? [],
      expectedDays: s.expectedDays ?? null,
      outcome: s.outcome ?? null,
      outcomeKinds: s.outcomeKinds ?? [],
    })),
  }));
}

// ---------------------------------------------------------------------------
// User input
// ---------------------------------------------------------------------------

export const procedureInputSchema = z.object({
  title: z.string().trim().min(1).max(300),
  category: z.enum(PROCEDURE_CATEGORIES).default("OTHER"),
  status: z.enum(PROCEDURE_STATUSES).optional(),
  country: text(120),
  summary: text(2000),
  dueDate: isoDate,
  officialUrl: url.nullable().optional(),
  notes: text(10_000),
});
export const procedurePatchSchema = procedureInputSchema.partial().extend({
  /** The user has read an AI-found procedure and checked its links. */
  verified: z.boolean().optional(),
});

export const stepDocumentLinkSchema = z.object({ label: z.string().trim().min(1).max(200), documentId: z.string().uuid() });

export const stepInputSchema = z.object({
  title: z.string().trim().min(1).max(300),
  detail: text(1000),
  /** Ticked: kept for older callers, same as status DONE (true) or TODO (false). */
  done: z.boolean().optional(),
  status: z.enum(PROCEDURE_STATUSES).optional(),
  dueDate: isoDate,
  officialUrl: url.nullable().optional(),
  requiredDocuments: z.array(z.string().trim().min(1).max(200)).max(15).optional(),
  documentVersionIds: z.array(z.string().uuid()).max(15).optional(),
  expectedDays: expectedDays.nullable().optional(),
  outcome: text(500),
  outcomeKinds: outcomeKinds.optional(),
  documentLinks: z.array(stepDocumentLinkSchema).max(15).optional(),
  receivedDocumentIds: z.array(z.string().uuid()).max(15).optional(),
  notes: text(10_000),
});
export const stepPatchSchema = stepInputSchema.partial();

/** Status of a step, also for older rows and callers that only know `done`. Pure. */
export function stepStatusOf(step: { status?: ProcedureStatus | null; done?: boolean | null }): ProcedureStatus {
  return step.status ?? (step.done ? "DONE" : "TODO");
}

/**
 * Columns written when a step changes status: `done` follows (DONE or NOT_NEEDED), the waiting day is set when it
 * starts waiting for an answer and kept while it waits. Pure.
 */
export function stepStatusChange(before: { status: ProcedureStatus; waitingSince: string | null }, next: ProcedureStatus, today: string) {
  return {
    status: next,
    done: isResolved(next),
    waitingSince: next === "WAITING" ? (before.status === "WAITING" && before.waitingSince ? before.waitingSince : today) : null,
  };
}

/**
 * Status of a procedure implied by its steps (pure):
 * all done (or not needed) → DONE; the current step (first one left) waits for an answer → WAITING;
 * something started → IN_PROGRESS; nothing started → back to TODO if it was marked done or waiting, else unchanged.
 * A procedure marked "not needed" stays so.
 */
export function statusFromSteps(current: ProcedureStatus, steps: { status?: ProcedureStatus | null; done?: boolean | null }[]): ProcedureStatus {
  if (!steps.length || current === "NOT_NEEDED") return current;
  const statuses = steps.map(stepStatusOf);
  if (statuses.every(isResolved)) return "DONE";
  if (statuses.find((s) => !isResolved(s)) === "WAITING") return "WAITING";
  if (statuses.some((s) => s !== "TODO")) return "IN_PROGRESS";
  return current === "DONE" || current === "WAITING" ? "TODO" : current;
}

// ---------------------------------------------------------------------------
// Where things stand ("Où j'en suis")
// ---------------------------------------------------------------------------

export interface ProgressStepLike {
  id?: string;
  title: string;
  status?: ProcedureStatus | null;
  done?: boolean | null;
  dueDate?: string | null;
  waitingSince?: string | null;
  expectedDays?: number | null;
}

/** Days a step has been waiting for an answer (null when it is not waiting or the day is unknown). Pure. */
export function waitingDays(step: ProgressStepLike, today: string): number | null {
  if (stepStatusOf(step) !== "WAITING" || !step.waitingSince) return null;
  return Math.max(0, diffDays(today, step.waitingSince));
}

/** Waiting longer than the processing time the source gives (or two weeks without one): time to follow up. Pure. */
export function waitingTooLong(step: ProgressStepLike, today: string): boolean {
  const days = waitingDays(step, today);
  return days !== null && days > (step.expectedDays ?? WAITING_REMINDER_DAYS);
}

/** Expected answer day of a waiting step (waiting day + processing time), when both are known. Pure. */
export function expectedAnswerDate(step: ProgressStepLike): string | null {
  if (stepStatusOf(step) !== "WAITING" || !step.waitingSince || !step.expectedDays) return null;
  return addDays(step.waitingSince, step.expectedDays);
}

export interface ProcedureProgress<S extends ProgressStepLike = ProgressStepLike> {
  /** Overall state, from the steps when there are some. */
  state: ProcedureStatus;
  total: number;
  resolved: number;
  /** The first step left (in order), with its index; null when there are no steps or all are done. */
  current: { step: S; index: number; status: ProcedureStatus; waitingDays: number | null; waitingTooLong: boolean } | null;
  /** The step to do now: the current one unless it waits for an answer (or the procedure is closed). */
  next: { step: S; index: number } | null;
}

/** Where a procedure stands: steps done, current step, the next thing to do. Pure. */
export function procedureProgress<S extends ProgressStepLike>(p: { status: ProcedureStatus; steps: S[] }, today: string): ProcedureProgress<S> {
  const statuses = p.steps.map(stepStatusOf);
  const resolved = statuses.filter(isResolved).length;
  const index = statuses.findIndex((s) => !isResolved(s));
  let state: ProcedureStatus = p.status;
  if (p.steps.length && p.status !== "NOT_NEEDED") {
    if (index === -1) state = "DONE";
    else if (statuses[index] === "WAITING") state = "WAITING";
    else state = resolved > 0 || statuses.some((s) => s !== "TODO") || p.status === "IN_PROGRESS" ? "IN_PROGRESS" : "TODO";
  }
  const current =
    index === -1 || isResolved(state)
      ? null
      : { step: p.steps[index], index, status: statuses[index], waitingDays: waitingDays(p.steps[index], today), waitingTooLong: waitingTooLong(p.steps[index], today) };
  const next = current && current.status !== "WAITING" ? { step: current.step, index: current.index } : null;
  return { state, total: p.steps.length, resolved, current, next };
}

export interface ProcedureLike<S extends ProgressStepLike = ProgressStepLike> {
  id: string;
  title: string;
  status: ProcedureStatus;
  dueDate: string | null;
  steps: S[];
}

/** Due day of the next step: its own, else the procedure's. Pure. */
export function nextStepDue(p: Pick<ProcedureLike, "dueDate">, step: ProgressStepLike | null | undefined): string | null {
  return step?.dueDate ?? p.dueDate ?? null;
}

export interface MoveProceduresOverview<P extends ProcedureLike> {
  total: number;
  /** Not done nor "not needed". */
  open: number;
  /** Open procedures whose current step waits for an answer. */
  waiting: number;
  /** Of which waiting longer than expected. */
  waitingTooLong: number;
  done: number;
  steps: { total: number; resolved: number };
  /** The most urgent thing to do across the move: earliest due day first, then in the list order. */
  next: { procedure: P; step: P["steps"][number]; index: number; dueDate: string | null } | null;
}

/** "3 démarches, 1 en attente d'une réponse, prochaine étape : …" for a whole move. Pure. */
export function moveProceduresOverview<P extends ProcedureLike>(list: P[], today: string): MoveProceduresOverview<P> {
  let open = 0;
  let waiting = 0;
  let tooLong = 0;
  let done = 0;
  let stepsTotal = 0;
  let stepsResolved = 0;
  const candidates: { procedure: P; step: P["steps"][number]; index: number; dueDate: string | null; order: number }[] = [];
  list.forEach((p, order) => {
    const progress = procedureProgress(p, today);
    stepsTotal += progress.total;
    stepsResolved += progress.resolved;
    if (isResolved(progress.state)) {
      done++;
      return;
    }
    open++;
    if (progress.state === "WAITING") {
      waiting++;
      if (progress.current?.waitingTooLong) tooLong++;
    }
    if (progress.next) candidates.push({ procedure: p, step: progress.next.step, index: progress.next.index, dueDate: nextStepDue(p, progress.next.step), order });
  });
  candidates.sort((a, b) => (a.dueDate ?? "9999-12-31").localeCompare(b.dueDate ?? "9999-12-31") || a.order - b.order);
  const first = candidates[0];
  return {
    total: list.length,
    open,
    waiting,
    waitingTooLong: tooLong,
    done,
    steps: { total: stepsTotal, resolved: stepsResolved },
    next: first ? { procedure: first.procedure, step: first.step, index: first.index, dueDate: first.dueDate } : null,
  };
}

export type ProcedureTodayEntry<P extends ProcedureLike> =
  | { kind: "NEXT_STEP"; procedure: P; step: P["steps"][number]; index: number; dueDate: string | null }
  | { kind: "WAITING_TOO_LONG"; procedure: P; step: P["steps"][number]; index: number; waitingDays: number; expectedDays: number | null };

/**
 * For Today: the next step of each open procedure that has steps, and the steps waiting longer than expected for an
 * answer. Procedures without steps are left to their own due date. Pure.
 */
export function procedureTodayEntries<P extends ProcedureLike>(list: P[], today: string): ProcedureTodayEntry<P>[] {
  const out: ProcedureTodayEntry<P>[] = [];
  for (const p of list) {
    if (!p.steps.length || isResolved(p.status)) continue;
    const progress = procedureProgress(p, today);
    if (progress.next) out.push({ kind: "NEXT_STEP", procedure: p, step: progress.next.step, index: progress.next.index, dueDate: nextStepDue(p, progress.next.step) });
    else if (progress.current?.waitingTooLong)
      out.push({ kind: "WAITING_TOO_LONG", procedure: p, step: progress.current.step, index: progress.current.index, waitingDays: progress.current.waitingDays ?? 0, expectedDays: progress.current.step.expectedDays ?? null });
  }
  return out;
}

/** Each required document of a step with the library document given for it (matched on the label), if any. Pure. */
export function requiredDocumentsState(step: { requiredDocuments: string[]; documentLinks: StepDocumentLink[] }): { label: string; documentId: string | null }[] {
  const key = (label: string) => normalizeText(label).trim();
  return step.requiredDocuments.map((label) => ({ label, documentId: step.documentLinks.find((l) => key(l.label) === key(label))?.documentId ?? null }));
}

/** Links whose label is still among the required documents (the others are dropped when the list changes). Pure. */
export function keepLinksFor(requiredDocuments: string[], links: StepDocumentLink[]): StepDocumentLink[] {
  const labels = new Set(requiredDocuments.map((l) => normalizeText(l).trim()));
  return links.filter((l) => labels.has(normalizeText(l.label).trim()));
}

// ---------------------------------------------------------------------------
// Inbox → step (an e-mail or a document received for a procedure)
// ---------------------------------------------------------------------------

/** What an imported item does to a step: completes it, confirms it is being processed, asks for something, or just informs. */
export const STEP_MATCH_EFFECTS = ["COMPLETES", "WAITING", "REQUEST", "INFO"] as const;
export type StepMatchEffect = (typeof STEP_MATCH_EFFECTS)[number];

/** The assistant's verified reading of an inbox item against the move's procedures (stored on the item). */
export interface ProcedureMatchExtra {
  analyzedAt: string;
  match: {
    procedureId: string;
    stepId: string;
    effect: StepMatchEffect;
    confidence: "HIGH" | "MEDIUM" | "LOW";
    /** Short quote of the item supporting the match (checked against the text). */
    evidence: string | null;
    /** The item is (or carries) a document received at this step: its name. */
    documentLabel: string | null;
  } | null;
}

// ---------------------------------------------------------------------------
// Countries
// ---------------------------------------------------------------------------

const COUNTRY_CODES: Record<string, string> = {
  france: "FR",
  belgique: "BE",
  belgium: "BE",
  canada: "CA",
  quebec: "CA",
  "etats-unis": "US",
  "etats unis": "US",
  usa: "US",
  "united states": "US",
  luxembourg: "LU",
  suisse: "CH",
  switzerland: "CH",
  "pays-bas": "NL",
  netherlands: "NL",
  allemagne: "DE",
  germany: "DE",
  "royaume-uni": "GB",
  "united kingdom": "GB",
  espagne: "ES",
  spain: "ES",
  italie: "IT",
  italy: "IT",
  portugal: "PT",
  irlande: "IE",
  ireland: "IE",
  chine: "CN",
  china: "CN",
  japon: "JP",
  japan: "JP",
  singapour: "SG",
  singapore: "SG",
  australie: "AU",
  australia: "AU",
  autriche: "AT",
  austria: "AT",
  danemark: "DK",
  denmark: "DK",
  suede: "SE",
  sweden: "SE",
  norvege: "NO",
  norway: "NO",
  pologne: "PL",
  poland: "PL",
  tchequie: "CZ",
  "republique tcheque": "CZ",
  czechia: "CZ",
  "nouvelle-zelande": "NZ",
  "new zealand": "NZ",
  "grande-bretagne": "GB",
  angleterre: "GB",
  uk: "GB",
  "great britain": "GB",
  england: "GB",
  "united states of america": "US",
};

/** ISO 3166 alpha-2 code of a country written in French or English ("Belgique" → "BE"), or null. */
export function countryCode(name: string | null | undefined): string | null {
  if (!name) return null;
  const n = normalizeText(name).trim();
  return COUNTRY_CODES[n] ?? (/^[a-z]{2}$/.test(n) ? n.toUpperCase() : null);
}

// ---------------------------------------------------------------------------
// AI research (any country): same shape as a template, with the sources read
// ---------------------------------------------------------------------------

export const procedureResearchSchema = z.object({
  country: z.string().max(120),
  procedures: z
    .array(
      z.object({
        key: z.string().max(60),
        title: z.string().max(300),
        category: z.enum(PROCEDURE_CATEGORIES),
        summary: z.string().max(1000),
        appliesIf: z.string().max(300).nullable(),
        when: z.number().int().min(-730).max(730).nullable().describe("Days relative to the arrival date (negative = before), only when an official source gives the timing"),
        officialUrl: z.string().max(2048).nullable().describe("Official page for this procedure (https), fetched and confirmed"),
        sources: z.array(z.object({ label: z.string().max(200), url: z.string().max(2048) })).max(6),
        steps: z
          .array(
            z.object({
              title: z.string().max(300),
              detail: z.string().max(1000).nullable(),
              officialUrl: z.string().max(2048).nullable(),
              requiredDocuments: z.array(z.string().max(200)).max(15),
              expectedDays: z.number().int().nullable().describe("Usual processing time of this step in days, only when an official page states it (a deadline is not a processing time); otherwise null"),
              outcome: z.string().max(500).nullable().describe("What the person receives at the end of this step (e-mail, letter, certificate, card, appointment, number, decision), only as an official page says it; otherwise null"),
              outcomeKinds: z.array(z.enum(STEP_OUTCOME_KINDS)).max(7).describe("Kinds of what is received at the end of the step, consistent with outcome; empty when unknown"),
            }),
          )
          .max(10),
      }),
    )
    .max(20),
  caveats: z.array(z.string().max(500)).max(10),
});
export type ProcedureResearch = z.infer<typeof procedureResearchSchema>;

const httpsUrl = (u: string | null | undefined) => (u && /^https:\/\/[^\s]+$/i.test(u.trim()) ? u.trim() : null);

/** Research results turned into new procedures (non-https links dropped, marked AI = to check). Pure. */
export function proceduresFromResearch(research: ProcedureResearch, move: { arrivalDate: string | null; country: string | null }, checkedAt: string): (NewProcedure & { sources: { label: string; url: string }[] })[] {
  return research.procedures.map((p) => ({
    templateKey: null,
    key: p.key || null,
    title: p.title,
    category: p.category,
    country: move.country ?? research.country,
    summary: p.summary || null,
    appliesIf: p.appliesIf,
    dueDate: move.arrivalDate && p.when !== null ? addDays(move.arrivalDate, p.when) : null,
    officialUrl: httpsUrl(p.officialUrl),
    source: "AI" as const,
    checkedAt,
    sources: p.sources.flatMap((s) => (httpsUrl(s.url) ? [{ label: s.label, url: httpsUrl(s.url)! }] : [])),
    steps: p.steps.map((s) => ({
      title: s.title,
      detail: s.detail,
      officialUrl: httpsUrl(s.officialUrl),
      requiredDocuments: s.requiredDocuments,
      expectedDays: typeof s.expectedDays === "number" && s.expectedDays >= 1 && s.expectedDays <= 730 ? s.expectedDays : null,
      outcome: s.outcome?.trim() || null,
      outcomeKinds: s.outcome?.trim() ? [...new Set(s.outcomeKinds ?? [])] : [],
    })),
  }));
}
