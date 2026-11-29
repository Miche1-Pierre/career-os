import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import { contacts as contactsTable, housingListings, inboxItems, moves, opportunities, organizations, pipelineStages, tags as tagsTable, type InboxExtras, type InboxItem } from "@/server/db/schema";
import { snapshotBuffer, snapshotPath } from "@/server/storage";
import { captureAnalysisLenientSchema, type CaptureAnalysis, type StoredCaptureResult } from "@/lib/capture-schema";
import { CHANNELS, EVENT_TYPES, INTERVIEW_KINDS, ORG_KINDS, PRIORITIES, RELATIONSHIPS, familyOf, type InboxKind } from "@/lib/constants";
import { opportunityContactRefSchema, opportunityInputSchema, contactInputSchema, organizationInputSchema, type OpportunityInput } from "@/lib/schemas";
import { listingPatchSchema, moveInputSchema } from "@/lib/relocation";
import { todayISO, zonedTimeToInstant, isISODate } from "@/lib/dates";
import { truncate } from "@/lib/text";
import { AppError, notFound, type Ctx } from "@/server/context";
import { buildCapture, MAX_AI_CHARS, type CaptureInput } from "@/server/capture";
import { extractJsonLdHints } from "@/server/capture/jsonld";
import { aiStatus, generateStructured } from "@/server/ai";
import { captureSystemPrompt, capturePrompt, captureTask } from "@/server/ai/prompts";
import { verifyCaptureAnalysis } from "@/server/ai/verify";
import { serverT } from "@/server/i18n";
import { logAudit } from "./audit";
import { activeProcedures, getStepContext } from "./procedures";
import { getSettings } from "./settings";
import { listStages } from "./stages";
import { createOpportunity, changeStatus, updateOpportunity, getOpportunity } from "./opportunities";
import { createContact, linkContactToOpportunity, upsertContactFromRef } from "./contacts";
import { createOrganization, findOrCreateOrganization, findOrganizationByName } from "./organizations";
import { createMove, upsertListing } from "./moves";
import { logCommunication } from "./timeline";
import { createInterview } from "./interviews";
import { createTask } from "./tasks";
import { markFollowUpDone, scheduleFollowUp } from "./followups";
import { enqueueAnalysis } from "@/server/jobs";
import { aiOutputLanguage } from "@/server/ai/text";

const ACTIVE_STATUSES = ["NEW", "QUEUED", "PROCESSING", "READY", "FAILED"] as const;

/** Content-addressed copy of an imported file (null when it cannot be kept: the capture goes on without it). */
async function keepCaptureFile(file: NonNullable<CaptureInput["file"]>): Promise<InboxExtras["file"]> {
  try {
    const { key } = await snapshotBuffer(file.buffer, file.fileName);
    snapshotPath(key); // a key the store can serve back (odd extensions are refused)
    return { snapshotKey: key, fileName: file.fileName, mimeType: file.mimeType ?? null, sizeBytes: file.buffer.byteLength };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------

export async function createCapture(input: CaptureInput, ctx: Ctx, options: { analyze?: boolean } = {}) {
  const built = await buildCapture(input);
  const [existing] = await db
    .select()
    .from(inboxItems)
    .where(and(eq(inboxItems.contentHash, built.contentHash), ne(inboxItems.status, "ARCHIVED")))
    .orderBy(desc(inboxItems.createdAt))
    .limit(1);
  if (existing) {
    return { item: existing, duplicate: true as const };
  }
  // A copy of the imported file, so it can be filed in the documents later (a letter received for a procedure…).
  if (input.file) built.extras.file = await keepCaptureFile(input.file);
  const [item] = await db
    .insert(inboxItems)
    .values({
      status: "NEW",
      kind: built.kindHint,
      title: built.title,
      sourceType: built.sourceType,
      sourceUrl: built.sourceUrl,
      fileName: built.fileName,
      mimeType: built.mimeType,
      rawText: built.rawText,
      contentHash: built.contentHash,
      extras: built.extras,
    })
    .returning();
  await logAudit(db, { entityType: "inbox", entityId: item.id, action: "CAPTURE", summary: truncate(item.title ?? "", 120) }, ctx);
  const settings = await getSettings();
  const shouldAnalyze = options.analyze ?? settings.ai.autoAnalyzeCaptures;
  if (shouldAnalyze && (await aiStatus()).available) {
    await enqueueAnalysis(item.id);
    return { item: { ...item, status: "QUEUED" as const }, duplicate: false as const };
  }
  return { item, duplicate: false as const };
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export async function listInbox(filter: { view?: "active" | "converted" | "archived" | "all"; limit?: number } = {}) {
  const view = filter.view ?? "active";
  const condition =
    view === "active"
      ? inArray(inboxItems.status, [...ACTIVE_STATUSES])
      : view === "converted"
        ? eq(inboxItems.status, "CONVERTED")
        : view === "archived"
          ? eq(inboxItems.status, "ARCHIVED")
          : undefined;
  return db
    .select({
      id: inboxItems.id,
      status: inboxItems.status,
      kind: inboxItems.kind,
      title: inboxItems.title,
      sourceType: inboxItems.sourceType,
      sourceUrl: inboxItems.sourceUrl,
      fileName: inboxItems.fileName,
      preview: sql<string>`left(${inboxItems.rawText}, 280)`,
      error: inboxItems.error,
      resultMeta: inboxItems.resultMeta,
      convertedType: inboxItems.convertedType,
      convertedId: inboxItems.convertedId,
      createdAt: inboxItems.createdAt,
      updatedAt: inboxItems.updatedAt,
      isDemo: inboxItems.isDemo,
    })
    .from(inboxItems)
    .where(condition)
    .orderBy(desc(inboxItems.createdAt))
    .limit(filter.limit ?? 200);
}

export async function getInboxItem(id: string): Promise<InboxItem> {
  const [item] = await db.select().from(inboxItems).where(eq(inboxItems.id, id));
  if (!item) throw notFound("Inbox item");
  return item;
}

export async function updateInboxItem(id: string, patch: { title?: string | null; rawText?: string }, ctx: Ctx) {
  const [row] = await db
    .update(inboxItems)
    .set({ title: patch.title === undefined ? undefined : patch.title, rawText: patch.rawText })
    .where(eq(inboxItems.id, id))
    .returning();
  if (!row) throw notFound("Inbox item");
  await logAudit(db, { entityType: "inbox", entityId: id, action: "UPDATE" }, ctx);
  return row;
}

export async function setInboxArchived(id: string, archived: boolean, ctx: Ctx) {
  const item = await getInboxItem(id);
  const status = archived ? "ARCHIVED" : item.convertedId ? "CONVERTED" : item.result ? "READY" : "NEW";
  const [row] = await db.update(inboxItems).set({ status }).where(eq(inboxItems.id, id)).returning();
  await logAudit(db, { entityType: "inbox", entityId: id, action: archived ? "ARCHIVE" : "UNARCHIVE" }, ctx);
  return row;
}

export async function deleteInboxItem(id: string, ctx: Ctx) {
  await db.update(opportunities).set({ captureId: null }).where(eq(opportunities.captureId, id));
  const [row] = await db.delete(inboxItems).where(eq(inboxItems.id, id)).returning();
  if (!row) throw notFound("Inbox item");
  await logAudit(db, { entityType: "inbox", entityId: id, action: "DELETE", summary: row.title }, ctx);
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

export async function analysisContext() {
  const settings = await getSettings();
  const [stages, tagRows, candidates, moveRows, openSteps] = await Promise.all([
    listStages(),
    db.select({ name: tagsTable.name }).from(tagsTable),
    db
      .select({ id: opportunities.id, title: opportunities.title, organization: organizations.name, status: pipelineStages.key })
      .from(opportunities)
      .innerJoin(pipelineStages, eq(pipelineStages.id, opportunities.stageId))
      .leftJoin(organizations, eq(organizations.id, opportunities.organizationId))
      .where(and(isNull(opportunities.deletedAt), sql`${pipelineStages.category} not in ('WON','LOST')`))
      .orderBy(desc(opportunities.updatedAt))
      .limit(80),
    db
      .select({ id: moves.id, title: moves.title, city: moves.city, country: moves.country })
      .from(moves)
      .where(and(isNull(moves.deletedAt), isNull(moves.archivedAt)))
      .orderBy(desc(moves.updatedAt))
      .limit(30),
    activeProcedures().then((list) => list.filter((p) => p.steps.length).slice(0, 20)),
  ]);
  return {
    settings,
    today: todayISO(settings.general.timezone),
    timezone: settings.general.timezone,
    stageKeys: { JOB: stages.filter((s) => s.pipeline === "JOB").map((s) => s.key), EDUCATION: stages.filter((s) => s.pipeline === "EDUCATION").map((s) => s.key) },
    existingTags: tagRows.map((t) => t.name),
    candidates,
    moves: moveRows,
    procedureSteps: openSteps.flatMap((p) => p.steps.map((s, i) => ({ id: s.id, procedureId: p.id, procedure: p.title, position: i + 1, total: p.steps.length, title: s.title, status: s.status }))),
  };
}

/** Background job body: runs the capture_analysis prompt on an inbox item. */
export async function runCaptureAnalysis(id: string) {
  const item = await getInboxItem(id);
  await db.update(inboxItems).set({ status: "PROCESSING", error: null }).where(eq(inboxItems.id, id));
  try {
    const ctx = await analysisContext();
    const hints = item.extras?.jsonLd?.length ? extractJsonLdHints(item.extras.jsonLd) : null;
    const content = item.rawText.slice(0, MAX_AI_CHARS);
    const { data, meta } = await generateStructured({
      ...captureTask,
      system: captureSystemPrompt(await aiOutputLanguage(ctx.settings)),
      prompt: capturePrompt({
        today: ctx.today,
        timezone: ctx.timezone,
        sourceType: item.sourceType,
        sourceUrl: item.sourceUrl,
        fileName: item.fileName,
        pageTitle: item.extras?.pageTitle ?? null,
        jsonLdHints: hints,
        existingTags: ctx.existingTags,
        stageKeys: ctx.stageKeys,
        candidates: ctx.candidates,
        moves: ctx.moves,
        procedureSteps: ctx.procedureSteps,
        content,
        truncated: item.rawText.length > MAX_AI_CHARS || !!item.extras?.truncated,
      }),
    });
    const verified = verifyCaptureAnalysis(data, {
      sourceText: item.rawText,
      timeZone: ctx.timezone,
      hints,
      candidateIds: ctx.candidates.map((c) => c.id),
      stageKeys: [...ctx.stageKeys.JOB, ...ctx.stageKeys.EDUCATION],
      sourceUrl: item.sourceUrl,
      moveIds: ctx.moves.map((m) => m.id),
      procedureStepIds: new Map(ctx.procedureSteps.map((s) => [s.id, s.procedureId])),
    });
    const [row] = await db
      .update(inboxItems)
      .set({
        status: "READY",
        kind: verified.kind as InboxKind,
        title: verified.title?.trim() || item.title,
        result: verified as unknown as Record<string, unknown>,
        resultMeta: { ...meta, analyzedAt: new Date().toISOString(), by: "AI" },
        error: null,
      })
      .where(eq(inboxItems.id, id))
      .returning();
    return row;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.update(inboxItems).set({ status: "FAILED", error: message.slice(0, 2000) }).where(eq(inboxItems.id, id));
    throw error;
  }
}

export async function requestAnalysis(id: string) {
  await getInboxItem(id);
  const status = await aiStatus({ fresh: true });
  if (!status.available) throw new AppError("UNAVAILABLE", [(await serverT("server.services.inbox"))("assistantUnavailable"), status.detail, status.setup].filter(Boolean).join(" "));
  await enqueueAnalysis(id);
}

/** Claude (via MCP) or another client submits the structured analysis it produced itself. */
export async function submitAnalysis(id: string, raw: unknown, ctx: Ctx, meta: { model?: string | null } = {}) {
  const item = await getInboxItem(id);
  const parsed = captureAnalysisLenientSchema.parse(raw) as CaptureAnalysis;
  const c = await analysisContext();
  const hints = item.extras?.jsonLd?.length ? extractJsonLdHints(item.extras.jsonLd) : null;
  const verified = verifyCaptureAnalysis(parsed, {
    sourceText: item.rawText,
    timeZone: c.timezone,
    hints,
    candidateIds: c.candidates.map((x) => x.id),
    stageKeys: [...c.stageKeys.JOB, ...c.stageKeys.EDUCATION],
    sourceUrl: item.sourceUrl,
    moveIds: c.moves.map((m) => m.id),
    procedureStepIds: new Map(c.procedureSteps.map((s) => [s.id, s.procedureId])),
  });
  const [row] = await db
    .update(inboxItems)
    .set({
      status: "READY",
      kind: verified.kind as InboxKind,
      title: verified.title?.trim() || item.title,
      result: verified as unknown as Record<string, unknown>,
      resultMeta: { provider: ctx.actor === "CLAUDE" ? "claude-code (MCP)" : "api", model: meta.model ?? null, promptId: "capture_analysis", promptVersion: verified.version, analyzedAt: new Date().toISOString(), by: ctx.actor },
      error: null,
    })
    .where(eq(inboxItems.id, id))
    .returning();
  await logAudit(db, { entityType: "inbox", entityId: id, action: "ANALYSIS_SUBMITTED" }, ctx);
  return row;
}

export function storedResult(item: InboxItem): StoredCaptureResult | null {
  return (item.result as unknown as StoredCaptureResult | null) ?? null;
}

// ---------------------------------------------------------------------------
// Conversion
// ---------------------------------------------------------------------------

/**
 * `filedAs`: what the item turned out to be, when it was filed by hand without an analysis (an « unsorted » import
 * filed as a listing becomes a HOUSING item named after the listing).
 */
async function markConverted(id: string, type: string, entityId: string | null, filedAs?: { kind: InboxKind; title: string; item: InboxItem }) {
  const relabel = filedAs && !filedAs.item.result && (filedAs.item.kind === "UNKNOWN" || filedAs.item.kind === "OTHER");
  await db
    .update(inboxItems)
    .set({ status: "CONVERTED", convertedType: type, convertedId: entityId, convertedAt: new Date(), ...(relabel ? { kind: filedAs.kind, title: truncate(filedAs.title, 200) } : {}) })
    .where(eq(inboxItems.id, id));
}

export async function convertToOpportunity(id: string, input: OpportunityInput, ctx: Ctx, options: { force?: boolean } = {}) {
  await getInboxItem(id);
  const result = await createOpportunity({ ...input, captureId: id }, ctx, options);
  return result;
}

export async function convertToContact(id: string, raw: z.input<typeof contactInputSchema>, ctx: Ctx) {
  await getInboxItem(id);
  const contact = await createContact(contactInputSchema.parse(raw), ctx);
  await markConverted(id, "contact", contact.id);
  return contact;
}

/**
 * Keeps the capture in the timeline of an opportunity, organization or contact: as a note, or as the email / message
 * it is (`type`).
 */
export async function convertToNote(
  id: string,
  target: { opportunityId?: string | null; organizationId?: string | null; contactId?: string | null; title?: string | null; type?: "NOTE" | "EMAIL" | "MESSAGE" },
  ctx: Ctx,
) {
  const item = await getInboxItem(id);
  const event = await logCommunication(
    {
      opportunityId: target.opportunityId ?? null,
      organizationId: target.organizationId ?? null,
      contactId: target.contactId ?? null,
      type: target.type ?? "NOTE",
      title: target.title?.trim() || item.title || "Note",
      body: item.rawText,
    },
    ctx,
  );
  await markConverted(id, "note", target.opportunityId ?? target.organizationId ?? target.contactId ?? event.id);
  return event;
}

/** A housing listing filed into an installation project: an existing one, or one created on the way. */
export const inboxListingSchema = z.object({
  moveId: z.string().uuid().nullish(),
  newMove: moveInputSchema.pick({ title: true, city: true, country: true }).nullish(),
  listing: listingPatchSchema.required({ title: true }),
});

export async function convertToListing(id: string, raw: z.input<typeof inboxListingSchema>, ctx: Ctx) {
  const item = await getInboxItem(id);
  const input = inboxListingSchema.parse(raw);
  let moveId = input.moveId ?? null;
  let moveCreated = false;
  if (!moveId) {
    if (!input.newMove) throw new AppError("VALIDATION", (await serverT("server.services.inbox"))("chooseMove"));
    moveId = (await createMove(input.newMove, ctx)).id;
    moveCreated = true;
  }
  const result = await upsertListing({ ...input.listing, moveId }, ctx);
  await markConverted(id, "listing", result.listing.id, { kind: "HOUSING", title: result.listing.title, item });
  return { listingId: result.listing.id, moveId, created: result.created, moveCreated };
}

/** A company or a school: completes the one already known under the same name instead of creating a twin. */
export async function convertToOrganization(id: string, raw: z.input<typeof organizationInputSchema>, ctx: Ctx) {
  const item = await getInboxItem(id);
  const input = organizationInputSchema.parse(raw);
  const existing = await findOrganizationByName(db, input.name, input.kind);
  let organization;
  if (existing && existing.kind === input.kind) {
    const fill: Partial<typeof organizations.$inferInsert> = {};
    for (const key of ["website", "linkedinUrl", "industry", "size", "city", "country", "description"] as const) {
      if (!existing[key] && input[key]) fill[key] = input[key];
    }
    if (existing.deletedAt) fill.deletedAt = null;
    organization = Object.keys(fill).length ? (await db.update(organizations).set(fill).where(eq(organizations.id, existing.id)).returning())[0] : existing;
  } else {
    organization = await createOrganization(input, ctx);
  }
  await markConverted(id, "organization", organization.id, { kind: "ORGANIZATION", title: organization.name, item });
  return { id: organization.id, kind: organization.kind, created: !existing || existing.kind !== input.kind };
}

export const inboxContactsSchema = z.object({
  contacts: z
    .array(
      z.object({
        fullName: z.string().trim().min(1).max(200),
        role: z.string().trim().max(200).nullish(),
        organizationName: z.string().trim().max(200).nullish(),
        organizationKind: z.enum(ORG_KINDS).nullish(),
        email: z.string().trim().max(320).nullish(),
        phone: z.string().trim().max(50).nullish(),
        linkedinUrl: z.string().trim().max(2048).nullish(),
        relationship: z.enum(RELATIONSHIPS).nullish(),
      }),
    )
    .min(1)
    .max(20),
  opportunityId: z.string().uuid().nullish(),
});

/** One or several people: matched with the contacts already known (email, then name), else created. */
export async function convertToContacts(id: string, raw: z.input<typeof inboxContactsSchema>, ctx: Ctx) {
  const item = await getInboxItem(id);
  const input = inboxContactsSchema.parse(raw);
  const saved = await db.transaction(async (tx) => {
    const out: { id: string; fullName: string }[] = [];
    for (const c of input.contacts) {
      const org = c.organizationName ? await findOrCreateOrganization(tx, { name: c.organizationName, kind: c.organizationKind ?? "COMPANY" }, ctx) : null;
      const contact = await upsertContactFromRef(tx, { fullName: c.fullName, role: c.role ?? null, email: c.email || null, phone: c.phone || null, linkedinUrl: c.linkedinUrl || null, relationship: c.relationship ?? null }, { organizationId: org?.id ?? null }, ctx);
      if (!contact) continue;
      if (input.opportunityId) await linkContactToOpportunity(tx, input.opportunityId, contact.id, c.role ?? null);
      out.push({ id: contact.id, fullName: contact.fullName });
    }
    return out;
  });
  if (!saved.length) throw new AppError("VALIDATION", (await serverT("server.services.inbox"))("noContact"));
  await markConverted(id, "contact", saved[0].id, { kind: "CONTACT", title: saved.map((c) => c.fullName).join(", "), item });
  return saved;
}

/** Where a filed capture went, for the « Rangé » link (null when the target no longer exists). */
export async function convertedTarget(item: Pick<InboxItem, "convertedType" | "convertedId">): Promise<{ type: string; href: string } | null> {
  const id = item.convertedId;
  if (!id) return null;
  const opportunity = async () => {
    const [row] = await db.select({ id: opportunities.id }).from(opportunities).where(eq(opportunities.id, id));
    return row ? { type: "opportunity", href: `/applications/${id}` } : null;
  };
  const organization = async () => {
    const [row] = await db.select({ kind: organizations.kind }).from(organizations).where(eq(organizations.id, id));
    return row ? { type: "organization", href: `/${row.kind === "INSTITUTION" ? "institutions" : "companies"}/${id}` } : null;
  };
  const contact = async () => {
    const [row] = await db.select({ id: contactsTable.id }).from(contactsTable).where(eq(contactsTable.id, id));
    return row ? { type: "contact", href: `/contacts/${id}` } : null;
  };
  switch (item.convertedType) {
    case "opportunity":
      return opportunity();
    case "organization":
      return organization();
    case "contact":
      return contact();
    case "listing": {
      const [row] = await db.select({ moveId: housingListings.moveId }).from(housingListings).where(eq(housingListings.id, id));
      return row ? { type: "listing", href: `/moves/${row.moveId}?listing=${id}` } : null;
    }
    case "procedure_step": {
      const step = await getStepContext(id).catch(() => null);
      return step ? { type: "procedure_step", href: `/moves/${step.move.id}?tab=procedures&step=${id}` } : null;
    }
    default:
      // A note is kept on an opportunity, an organization or a contact: the id says which.
      return (await opportunity()) ?? (await organization()) ?? (await contact());
  }
}

// Generic actions (emails, messages, notes, natural-language commands)

const contactRef = opportunityContactRefSchema;

export const captureActionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("LOG_EVENT"),
    opportunityId: z.string().uuid().nullable().optional(),
    organizationId: z.string().uuid().nullable().optional(),
    contactRef: contactRef.nullable().optional(),
    eventType: z.enum(EVENT_TYPES).default("EMAIL"),
    title: z.string().max(300).nullable().optional(),
    body: z.string().max(100_000).nullable().optional(),
    occurredAt: z.string().max(40).nullable().optional(),
    direction: z.enum(["INBOUND", "OUTBOUND"]).nullable().optional(),
    channel: z.enum(CHANNELS).nullable().optional(),
  }),
  z.object({ type: z.literal("UPSERT_CONTACT"), opportunityId: z.string().uuid().nullable().optional(), ref: contactRef }),
  z.object({ type: z.literal("SET_STATUS"), opportunityId: z.string().uuid(), status: z.string().min(1).max(60), date: z.string().nullable().optional(), note: z.string().max(5000).nullable().optional() }),
  z.object({
    type: z.literal("ADD_INTERVIEW"),
    opportunityId: z.string().uuid(),
    kind: z.enum(INTERVIEW_KINDS).default("OTHER"),
    date: z.string().nullable().optional(),
    time: z.string().nullable().optional(),
    timezone: z.string().max(60).nullable().optional(),
    durationMinutes: z.number().int().min(0).max(1440).nullable().optional(),
    meetingUrl: z.string().max(2048).nullable().optional(),
    location: z.string().max(500).nullable().optional(),
    participants: z.array(z.string().max(200)).max(20).optional(),
    notes: z.string().max(10_000).nullable().optional(),
  }),
  z.object({ type: z.literal("ADD_TASK"), opportunityId: z.string().uuid().nullable().optional(), title: z.string().min(1).max(500), dueDate: z.string().nullable().optional() }),
  z.object({ type: z.literal("SCHEDULE_FOLLOW_UP"), opportunityId: z.string().uuid(), date: z.string().nullable().optional(), days: z.number().int().min(0).max(365).nullable().optional() }),
  z.object({ type: z.literal("FOLLOW_UP_DONE"), opportunityId: z.string().uuid(), date: z.string().nullable().optional(), note: z.string().max(5000).nullable().optional() }),
  z.object({ type: z.literal("ADD_REQUIRED_DOCUMENT"), opportunityId: z.string().uuid(), text: z.string().min(1).max(500) }),
  z.object({ type: z.literal("SET_DEADLINE"), opportunityId: z.string().uuid(), date: z.string(), time: z.string().nullable().optional() }),
  z.object({ type: z.literal("SET_PRIORITY"), opportunityId: z.string().uuid(), priority: z.enum(PRIORITIES) }),
]);
export type CaptureAction = z.infer<typeof captureActionSchema>;

export interface ActionOutcome {
  type: CaptureAction["type"];
  ok: boolean;
  message: string;
  entityId?: string | null;
}

export async function applyActions(rawActions: unknown[], ctx: Ctx, options: { inboxId?: string | null } = {}): Promise<ActionOutcome[]> {
  const actions = z.array(captureActionSchema).max(30).parse(rawActions);
  const settings = await getSettings();
  const tz = settings.general.timezone;
  const outcomes: ActionOutcome[] = [];
  let primaryOpportunityId: string | null = null;
  for (const action of actions) {
    try {
      switch (action.type) {
        case "UPSERT_CONTACT": {
          const orgId = action.opportunityId ? (await getOpportunity(action.opportunityId)).organizationId : null;
          const contact = await db.transaction(async (tx) => {
            const c = await upsertContactFromRef(tx, action.ref, { organizationId: orgId }, ctx);
            if (c && action.opportunityId) await linkContactToOpportunity(tx, action.opportunityId, c.id, action.ref.opportunityRole ?? action.ref.role ?? null);
            return c;
          });
          outcomes.push({ type: action.type, ok: !!contact, message: contact ? `Contact ${contact.fullName}` : "No contact", entityId: contact?.id });
          break;
        }
        case "LOG_EVENT": {
          let contactId: string | null = null;
          if (action.contactRef?.fullName || action.contactRef?.email || action.contactRef?.contactId) {
            const orgId = action.opportunityId ? (await getOpportunity(action.opportunityId)).organizationId : null;
            const c = await db.transaction(async (tx) => {
              const found = await upsertContactFromRef(tx, action.contactRef!, { organizationId: orgId }, ctx);
              if (found && action.opportunityId) await linkContactToOpportunity(tx, action.opportunityId, found.id, action.contactRef!.opportunityRole ?? action.contactRef!.role ?? null);
              return found;
            });
            contactId = c?.id ?? null;
          }
          const event = await logCommunication(
            {
              opportunityId: action.opportunityId ?? null,
              organizationId: action.organizationId ?? null,
              contactId,
              type: action.eventType,
              title: action.title ?? null,
              body: action.body ?? null,
              occurredAt: action.occurredAt ?? null,
              direction: action.direction ?? null,
              channel: action.channel ?? null,
            },
            ctx,
          );
          outcomes.push({ type: action.type, ok: true, message: event.title, entityId: event.id });
          break;
        }
        case "SET_STATUS": {
          const r = await changeStatus(action.opportunityId, { status: action.status, date: action.date && isISODate(action.date) ? action.date : null, note: action.note ?? null }, ctx);
          outcomes.push({ type: action.type, ok: true, message: r.changed ? `${r.from.label} → ${r.to.label}` : `Already ${r.to.label}`, entityId: action.opportunityId });
          break;
        }
        case "ADD_INTERVIEW": {
          const scheduledAt = action.date && isISODate(action.date) ? zonedTimeToInstant(action.date, action.time && /^\d{2}:\d{2}$/.test(action.time) ? action.time : "09:00", action.timezone || tz).toISOString() : null;
          const interview = await createInterview(
            {
              opportunityId: action.opportunityId,
              kind: action.kind,
              scheduledAt,
              durationMinutes: action.durationMinutes ?? null,
              meetingUrl: action.meetingUrl ?? null,
              location: action.location ?? null,
              participants: (action.participants ?? []).map((name) => ({ name })),
              notes: action.notes ?? null,
            },
            ctx,
          );
          outcomes.push({ type: action.type, ok: true, message: `Interview ${interview.kind.toLowerCase()} ${scheduledAt ? "scheduled" : "to schedule"}`, entityId: interview.id });
          break;
        }
        case "ADD_TASK": {
          const task = await createTask({ opportunityId: action.opportunityId ?? null, title: action.title, dueDate: action.dueDate && isISODate(action.dueDate) ? action.dueDate : null, kind: "TODO" }, ctx);
          outcomes.push({ type: action.type, ok: true, message: task.title, entityId: task.id });
          break;
        }
        case "SCHEDULE_FOLLOW_UP": {
          await scheduleFollowUp(action.opportunityId, { date: action.date && isISODate(action.date) ? action.date : null, days: action.days ?? null }, ctx);
          // i18n-ignore: outcome summaries are read by the assistant and the API, the screen counts them.
          outcomes.push({ type: action.type, ok: true, message: "Follow-up scheduled", entityId: action.opportunityId });
          break;
        }
        case "FOLLOW_UP_DONE": {
          const row = await markFollowUpDone(action.opportunityId, { date: action.date && isISODate(action.date) ? action.date : null, note: action.note ?? null }, ctx);
          outcomes.push({ type: action.type, ok: true, message: `Follow-up #${row.followUpCount} logged`, entityId: action.opportunityId });
          break;
        }
        case "ADD_REQUIRED_DOCUMENT": {
          const opp = await getOpportunity(action.opportunityId);
          if (!opp.requiredDocuments.some((d) => d.toLowerCase() === action.text.toLowerCase())) {
            await updateOpportunity(action.opportunityId, { requiredDocuments: [...opp.requiredDocuments, action.text] }, ctx);
            await createTask({ opportunityId: action.opportunityId, title: action.text, kind: "DOCUMENT" }, ctx);
          }
          outcomes.push({ type: action.type, ok: true, message: `Required: ${action.text}`, entityId: action.opportunityId });
          break;
        }
        case "SET_DEADLINE": {
          if (!isISODate(action.date)) throw new AppError("VALIDATION", "Invalid date");
          await updateOpportunity(action.opportunityId, { deadline: action.date, deadlineTime: action.time && /^\d{2}:\d{2}$/.test(action.time) ? action.time : undefined }, ctx);
          outcomes.push({ type: action.type, ok: true, message: `Deadline ${action.date}`, entityId: action.opportunityId });
          break;
        }
        case "SET_PRIORITY": {
          await updateOpportunity(action.opportunityId, { priority: action.priority }, ctx);
          outcomes.push({ type: action.type, ok: true, message: `Priority ${action.priority.toLowerCase()}`, entityId: action.opportunityId });
          break;
        }
      }
      if (!primaryOpportunityId && "opportunityId" in action && action.opportunityId) primaryOpportunityId = action.opportunityId;
    } catch (error) {
      outcomes.push({ type: action.type, ok: false, message: error instanceof Error ? error.message : String(error) });
    }
  }
  if (options.inboxId && outcomes.some((o) => o.ok)) await markConverted(options.inboxId, primaryOpportunityId ? "opportunity" : "actions", primaryOpportunityId);
  return outcomes;
}

export function draftInputSchema() {
  return opportunityInputSchema;
}

export function familyForInbox(item: InboxItem) {
  const r = storedResult(item);
  return r?.opportunity ? familyOf(r.opportunity.type) : null;
}
