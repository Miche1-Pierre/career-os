/**
 * Trusted sources per country: the user's short list of reliable sites, a starter set suggested by Career OS
 * (removable, never re-added once removed) and the few the assistant proposes. Searches, procedure research and the
 * assistant read them first.
 */
import { and, asc, eq, gte, isNotNull, isNull, sql } from "drizzle-orm";
import { db, type DBOrTx } from "@/server/db";
import { settings as settingsTable, trustedSources, type TrustedSource } from "@/server/db/schema";
import {
  ASSISTANT_DAILY_LIMIT,
  assistantSourceSchema,
  countryLabel,
  legacySourceDraft,
  moveInList,
  normalizeSourceUrl,
  pickTrusted,
  resolveCountry,
  sourceDomain,
  sourceIdentity,
  TRUSTED_HARD_LIMIT,
  TRUSTED_SOFT_LIMIT,
  trustedSourceInputSchema,
  trustedSourcePatchSchema,
  type SourceCategory,
  type SourceOrigin,
} from "@/lib/trusted-sources";
import { TRUSTED_SEED_VERSION, trustedSeeds, type TrustedSeed } from "@/lib/trusted-sources-seed";
import { userLocale, serverT } from "@/server/i18n";
import { AppError, notFound, type Ctx } from "@/server/context";
import { logAudit } from "./audit";

export type { TrustedSource };

/** settings key holding what was already done on this database (seed version, former list migrated). */
const STATE_KEY = "trustedSources";
interface TrustedState {
  seedVersion?: number;
  legacyMigrated?: boolean;
}

// ---------------------------------------------------------------------------
// Starter set and former flat list
// ---------------------------------------------------------------------------

async function nextPositions(tx: DBOrTx) {
  const rows = await tx
    .select({ country: trustedSources.country, max: sql<number>`coalesce(max(${trustedSources.position}), 0)::int` })
    .from(trustedSources)
    .where(isNull(trustedSources.deletedAt))
    .groupBy(trustedSources.country);
  const next = new Map(rows.map((r) => [r.country, r.max]));
  return (country: string) => {
    const value = (next.get(country) ?? 0) + 1;
    next.set(country, value);
    return value;
  };
}

/**
 * Adds the suggestions this database doesn't have yet. A suggestion the user removed keeps its (deleted) row, so it is
 * never added again. New suggestions go after the user's own sources, written in the user's language (rows already
 * there keep theirs). Idempotent.
 */
export async function seedTrustedSources(tx: DBOrTx = db, seeds?: TrustedSeed[]): Promise<number> {
  const existing = await tx.select({ seedKey: trustedSources.seedKey }).from(trustedSources).where(isNotNull(trustedSources.seedKey));
  const known = new Set(existing.map((e) => e.seedKey));
  const missing = (seeds ?? trustedSeeds(await userLocale())).filter((s) => !known.has(s.key));
  if (!missing.length) return 0;
  const position = await nextPositions(tx);
  const rows = missing.map((s) => ({
    country: s.country,
    name: s.name,
    url: s.url,
    domain: sourceDomain(s.url),
    categories: s.categories,
    nature: s.nature,
    note: s.note,
    origin: "SEED" as const,
    seedKey: s.key,
    position: position(s.country),
  }));
  const inserted = await tx.insert(trustedSources).values(rows).onConflictDoNothing({ target: trustedSources.seedKey }).returning({ id: trustedSources.id });
  return inserted.length;
}

/**
 * The former flat list (settings.customSources) holds names and addresses: addresses and domains become trusted
 * sources (country from the domain ending, else international). The setting itself is left as it was.
 */
export async function migrateLegacySources(tx: DBOrTx = db): Promise<number> {
  const [row] = await tx.select().from(settingsTable).where(eq(settingsTable.key, "customSources"));
  const list = Array.isArray(row?.value) ? (row.value as unknown[]).filter((x): x is string => typeof x === "string") : [];
  const drafts = list.map(legacySourceDraft).filter((d): d is NonNullable<typeof d> => !!d);
  if (!drafts.length) return 0;
  const existing = await tx.select({ country: trustedSources.country, url: trustedSources.url }).from(trustedSources);
  const seen = new Set(existing.map((e) => `${e.country}|${sourceIdentity(e.url)}`));
  const position = await nextPositions(tx);
  const note = (await serverT("server.services.trustedSources"))("migratedNote");
  let added = 0;
  for (const d of drafts) {
    const key = `${d.country}|${sourceIdentity(d.url)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await tx.insert(trustedSources).values({ country: d.country, name: d.name, url: d.url, domain: d.domain, categories: ["JOBS"], nature: "OTHER", note, origin: "USER", position: position(d.country) });
    added++;
  }
  return added;
}

/** Seeds and migrates what this database still needs (state kept in settings). */
export async function prepareTrustedSources(tx: DBOrTx = db): Promise<{ seeded: number; migrated: number }> {
  const [row] = await tx.select().from(settingsTable).where(eq(settingsTable.key, STATE_KEY));
  const state = (row?.value ?? {}) as TrustedState;
  let seeded = 0;
  let migrated = 0;
  if ((state.seedVersion ?? 0) < TRUSTED_SEED_VERSION) seeded = await seedTrustedSources(tx);
  if (!state.legacyMigrated) migrated = await migrateLegacySources(tx);
  if ((state.seedVersion ?? 0) < TRUSTED_SEED_VERSION || !state.legacyMigrated) {
    const value: TrustedState = { ...state, seedVersion: Math.max(state.seedVersion ?? 0, TRUSTED_SEED_VERSION), legacyMigrated: true };
    await tx.insert(settingsTable).values({ key: STATE_KEY, value }).onConflictDoUpdate({ target: settingsTable.key, set: { value } });
  }
  return { seeded, migrated };
}

const ready = globalThis as unknown as { __careerOsTrustedReady?: WeakMap<object, Promise<unknown>> };

/** Runs prepareTrustedSources once per process and database (lazily, on the first read). */
async function ensureReady() {
  const map = (ready.__careerOsTrustedReady ??= new WeakMap());
  let pending = map.get(db);
  if (!pending) {
    pending = prepareTrustedSources(db).catch((error) => {
      map.delete(db);
      throw error;
    });
    map.set(db, pending);
  }
  await pending;
}

/** After a restore: the next read checks the seed and the former list again. */
export function forgetTrustedSourcesState() {
  ready.__careerOsTrustedReady = undefined;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** Active sources, by country then priority. */
export async function listTrustedSources(filter: { country?: string | null; category?: SourceCategory | null } = {}): Promise<TrustedSource[]> {
  await ensureReady();
  const rows = await db
    .select()
    .from(trustedSources)
    .where(and(isNull(trustedSources.deletedAt), filter.country ? eq(trustedSources.country, filter.country.toUpperCase()) : undefined))
    .orderBy(asc(trustedSources.country), asc(trustedSources.position), asc(trustedSources.createdAt));
  return filter.category ? rows.filter((r) => r.categories.includes(filter.category!)) : rows;
}

/** Sources that fit a search: the countries' own, then the EU ones when covered, then the international ones. */
export async function trustedSourcesFor(options: { countries: (string | null | undefined)[]; categories?: readonly SourceCategory[] | null }): Promise<TrustedSource[]> {
  const all = await listTrustedSources();
  return pickTrusted(all, options);
}

export interface TrustedCountryGroup {
  code: string;
  label: string;
  sources: TrustedSource[];
  /** Career OS suggestions removed by the user (they can be put back). */
  removedSuggestions: number;
}

/** What the page shows: one group per country that has sources (or removed suggestions). */
export async function trustedOverview(): Promise<TrustedCountryGroup[]> {
  await ensureReady();
  const rows = await db.select().from(trustedSources).orderBy(asc(trustedSources.position), asc(trustedSources.createdAt));
  const groups = new Map<string, TrustedCountryGroup>();
  const locale = await userLocale();
  for (const r of rows) {
    const g = groups.get(r.country) ?? { code: r.country, label: countryLabel(r.country, locale), sources: [], removedSuggestions: 0 };
    if (!r.deletedAt) g.sources.push(r);
    else if (r.origin === "SEED") g.removedSuggestions++;
    groups.set(r.country, g);
  }
  return [...groups.values()].filter((g) => g.sources.length || g.removedSuggestions).sort((a, b) => a.label.localeCompare(b.label, "fr"));
}

// ---------------------------------------------------------------------------
// Changes
// ---------------------------------------------------------------------------

async function getActive(id: string) {
  const [row] = await db.select().from(trustedSources).where(and(eq(trustedSources.id, id), isNull(trustedSources.deletedAt)));
  if (!row) throw notFound("Source");
  return row;
}

async function activeCount(country: string) {
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(trustedSources)
    .where(and(eq(trustedSources.country, country), isNull(trustedSources.deletedAt)));
  return count;
}

async function cleanUrl(raw: string) {
  const url = normalizeSourceUrl(raw);
  if (!url) throw new AppError("VALIDATION", (await serverT("server.services.trustedSources"))("invalidUrl"));
  return url;
}

export interface AddResult {
  source: TrustedSource;
  created: boolean;
  /** A source the user had removed and added again. */
  restored: boolean;
  /** The country now has more sources than the suggested maximum. */
  overSoftLimit: boolean;
}

/** Adds a source typed by the user (or, through proposeTrustedSource, by the assistant). */
export async function addTrustedSource(raw: unknown, ctx: Ctx, origin: Exclude<SourceOrigin, "SEED"> = "USER"): Promise<AddResult> {
  await ensureReady();
  const input = trustedSourceInputSchema.parse(raw);
  const url = await cleanUrl(input.url);
  const identity = sourceIdentity(url);
  const sameCountry = await db.select().from(trustedSources).where(eq(trustedSources.country, input.country));
  const twin = sameCountry.find((s) => sourceIdentity(s.url) === identity);
  const count = sameCountry.filter((s) => !s.deletedAt).length;
  if (twin && !twin.deletedAt) return { source: twin, created: false, restored: false, overSoftLimit: count > TRUSTED_SOFT_LIMIT };
  const t = await serverT("server.services.trustedSources");
  if (origin === "ASSISTANT") {
    // Answers to the assistant, in the user's language (it passes them on).
    if (twin) throw new AppError("CONFLICT", t("assistantRemoved"));
    if (count >= TRUSTED_SOFT_LIMIT) throw new AppError("VALIDATION", t("assistantTooMany", { count }));
    const [{ recent }] = await db
      .select({ recent: sql<number>`count(*)::int` })
      .from(trustedSources)
      .where(and(eq(trustedSources.origin, "ASSISTANT"), gte(trustedSources.createdAt, new Date(Date.now() - 86_400_000))));
    if (recent >= ASSISTANT_DAILY_LIMIT) throw new AppError("VALIDATION", t("assistantDailyLimit"));
  } else if (count >= TRUSTED_HARD_LIMIT) {
    throw new AppError("VALIDATION", t("tooMany", { count }));
  }
  const [{ max }] = await db
    .select({ max: sql<number>`coalesce(max(${trustedSources.position}), 0)::int` })
    .from(trustedSources)
    .where(and(eq(trustedSources.country, input.country), isNull(trustedSources.deletedAt)));
  const values = { country: input.country, name: input.name, url, domain: sourceDomain(url), categories: input.categories, nature: input.nature, note: input.note?.trim() || null, position: max + 1 };
  let source: TrustedSource;
  if (twin) {
    // Added again by the user: the removed row comes back (a suggestion stays a suggestion).
    [source] = await db.update(trustedSources).set({ ...values, deletedAt: null }).where(eq(trustedSources.id, twin.id)).returning();
  } else {
    [source] = await db.insert(trustedSources).values({ ...values, origin }).returning();
  }
  await logAudit(db, { entityType: "source", entityId: source.id, action: twin ? "RESTORE" : "CREATE", summary: `${source.name} (${source.country})` }, ctx);
  return { source, created: true, restored: !!twin, overSoftLimit: count + 1 > TRUSTED_SOFT_LIMIT };
}

/** source_add (MCP): an https official-looking site with a short justification, marked as added by the assistant. */
export async function proposeTrustedSource(raw: unknown, ctx: Ctx): Promise<AddResult> {
  const input = assistantSourceSchema.parse(raw);
  const country = resolveCountry(input.country);
  if (!country) throw new AppError("VALIDATION", `Unknown country: ${input.country}. Use an ISO code (FR, BE…), EU or INT.`);
  return addTrustedSource({ country, name: input.name, url: input.url, categories: input.categories, nature: input.nature, note: input.justification }, ctx, "ASSISTANT");
}

export async function updateTrustedSource(id: string, raw: unknown, ctx: Ctx): Promise<TrustedSource> {
  const before = await getActive(id);
  const patch = trustedSourcePatchSchema.parse(raw);
  const values: Partial<typeof trustedSources.$inferInsert> = {};
  if (patch.name !== undefined) values.name = patch.name;
  if (patch.categories !== undefined) values.categories = patch.categories;
  if (patch.nature !== undefined) values.nature = patch.nature;
  if (patch.note !== undefined) values.note = patch.note?.trim() || null;
  if (patch.url !== undefined) {
    const url = await cleanUrl(patch.url);
    values.url = url;
    values.domain = sourceDomain(url);
  }
  const country = patch.country ?? before.country;
  if (values.url || country !== before.country) {
    const identity = sourceIdentity(values.url ?? before.url);
    const others = await db.select().from(trustedSources).where(and(eq(trustedSources.country, country), isNull(trustedSources.deletedAt)));
    if (others.some((s) => s.id !== id && sourceIdentity(s.url) === identity)) throw new AppError("CONFLICT", (await serverT("server.services.trustedSources"))("duplicate"));
  }
  if (country !== before.country) {
    if ((await activeCount(country)) >= TRUSTED_HARD_LIMIT) throw new AppError("VALIDATION", (await serverT("server.services.trustedSources"))("countryFull"));
    const [{ max }] = await db
      .select({ max: sql<number>`coalesce(max(${trustedSources.position}), 0)::int` })
      .from(trustedSources)
      .where(and(eq(trustedSources.country, country), isNull(trustedSources.deletedAt)));
    values.country = country;
    values.position = max + 1;
  }
  if (!Object.keys(values).length) return before;
  const [row] = await db.update(trustedSources).set(values).where(eq(trustedSources.id, id)).returning();
  await logAudit(db, { entityType: "source", entityId: id, action: "UPDATE", summary: `${row.name} (${row.country})` }, ctx);
  return row;
}

/** Removes a source (kept as deleted: a removed suggestion is never added again). */
export async function removeTrustedSource(id: string, ctx: Ctx) {
  const before = await getActive(id);
  await db.update(trustedSources).set({ deletedAt: new Date() }).where(eq(trustedSources.id, id));
  await logAudit(db, { entityType: "source", entityId: id, action: "DELETE", summary: `${before.name} (${before.country})` }, ctx);
  return { removed: true };
}

/** Puts back the Career OS suggestions the user removed in a country. */
export async function restoreSuggestions(country: string, ctx: Ctx): Promise<number> {
  const code = country.toUpperCase();
  const removed = await db
    .select()
    .from(trustedSources)
    .where(and(eq(trustedSources.country, code), eq(trustedSources.origin, "SEED"), isNotNull(trustedSources.deletedAt)))
    .orderBy(asc(trustedSources.position));
  if (!removed.length) return 0;
  const [{ max }] = await db
    .select({ max: sql<number>`coalesce(max(${trustedSources.position}), 0)::int` })
    .from(trustedSources)
    .where(and(eq(trustedSources.country, code), isNull(trustedSources.deletedAt)));
  let position = max;
  for (const r of removed) await db.update(trustedSources).set({ deletedAt: null, position: ++position }).where(eq(trustedSources.id, r.id));
  await logAudit(db, { entityType: "source", entityId: removed[0].id, action: "RESTORE", summary: `${removed.length} suggestion(s) remise(s) (${code})` }, ctx);
  return removed.length;
}

/** New priority order of a country's sources (ids first to last; ids not given keep their order after them). */
export async function reorderTrustedSources(country: string, ids: string[], ctx: Ctx) {
  const code = country.toUpperCase();
  const rows = await listTrustedSources({ country: code });
  const given = ids.filter((id) => rows.some((r) => r.id === id));
  const order = [...new Set([...given, ...rows.map((r) => r.id)])];
  for (const [i, id] of order.entries()) {
    const row = rows.find((r) => r.id === id)!;
    if (row.position !== i + 1) await db.update(trustedSources).set({ position: i + 1 }).where(eq(trustedSources.id, id));
  }
  await logAudit(db, { entityType: "source", entityId: order[0] ?? "00000000-0000-0000-0000-000000000000", action: "REORDER", summary: (await serverT("server.services.trustedSources"))("reordered", { country: code }) }, ctx);
  return order;
}

/** Moves a source one step up (-1) or down (+1) in its country. */
export async function moveTrustedSource(id: string, delta: -1 | 1, ctx: Ctx) {
  const row = await getActive(id);
  const ids = (await listTrustedSources({ country: row.country })).map((r) => r.id);
  return reorderTrustedSources(row.country, moveInList(ids, id, ids.indexOf(id) + delta), ctx);
}
