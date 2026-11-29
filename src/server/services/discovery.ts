/**
 * Discovery engine (spec v2, P4): saved searches (jobs or housing), run by connectors (public APIs) and, when asked,
 * by the Claude agent (web search, public pages only). New job postings land in the Inbox (not analyzed: no quota
 * spent until the user asks), new housing listings in the move as "Nouveau". Every run keeps an honest report:
 * sources read, sources blocked and why, pre-filled links for the sites the user must open himself.
 */
import { and, desc, eq, inArray, isNotNull, isNull, lte, ne } from "drizzle-orm";
import { db } from "@/server/db";
import { housingListings, inboxItems, moves, opportunities, organizations, researchRuns, savedSearches, type ResearchRun, type RunSourceResult, type RunSuggestion, type SavedSearch } from "@/server/db/schema";
import {
  canonicalJobUrl,
  housingCriteriaSchema,
  isHttps,
  jobKey,
  jobsCriteriaSchema,
  linksWithTrusted,
  nextRun,
  savedSearchInputSchema,
  searchLinks,
  type JobsCriteria,
  type SearchLink,
  sourceByKey,
  sourcesFor,
  SCHEDULES,
  searchName,
  findBoards,
  prettySlug,
  companyFromTitle,
  type CompanyBoard,
  type HousingCriteria,
  type JobResult,
  type Schedule,
} from "@/lib/discovery";
import { countryCode } from "@/lib/procedures";
import { pickTrusted, sourceForUrl, trustedPromptBlock, type SourceCategory, type TrustedSourceLike } from "@/lib/trusted-sources";
import { listTrustedSources, type TrustedSource } from "./trusted-sources";
import { isISODate, todayISO } from "@/lib/dates";
import { AppError, notFound, CLAUDE, type Ctx } from "@/server/context";
import { generateStructured } from "@/server/ai";
import { discoveryHousingSystemPrompt, discoveryHousingTask, discoveryJobsSystemPrompt, discoveryJobsTask } from "@/server/ai/prompts";
import { ConnectorError, defaultFetchJson, fetchBoard, runJobConnector, type ConnectorDeps } from "@/server/discovery/connectors";
import { serverT, userLocale, type ServerT } from "@/server/i18n";
import { safeFetch } from "@/server/capture/safe-fetch";
import { logAudit } from "./audit";
import { getSettings } from "./settings";
import { createCapture } from "./inbox";
import { upsertListing } from "./moves";
import { emitNotification } from "./notifications";
import { aiOutputLanguage } from "@/server/ai/text";

const MAX_NEW_PER_RUN = 40;

export type SearchView = SavedSearch & { lastRun: ResearchRun | null; links: SearchLink[] };

/** Trusted-source categories read by each kind of search. */
export const TRUSTED_CATEGORIES: Record<"JOBS" | "HOUSING", SourceCategory[]> = { JOBS: ["JOBS", "INTERNSHIPS"], HOUSING: ["HOUSING"] };

/** Countries of a job search: the ones chosen, then the locations that are country names ("Belgique"). */
export function jobCountries(c: Pick<JobsCriteria, "countries" | "locations">): string[] {
  return [...new Set([...c.countries.map((x) => x.toUpperCase()), ...c.locations.map((l) => countryCode(l)).filter((x): x is string => !!x)])];
}

function trustedForSearch(s: SavedSearch, all: TrustedSource[], moveCountry?: string | null): TrustedSource[] {
  if (s.domain === "JOBS") {
    const c = jobsCriteriaSchema.safeParse(s.criteria);
    return c.success ? pickTrusted(all, { countries: jobCountries(c.data), categories: TRUSTED_CATEGORIES.JOBS }) : [];
  }
  const c = housingCriteriaSchema.safeParse(s.criteria);
  return c.success ? pickTrusted(all, { countries: [c.data.country ?? countryCode(moveCountry) ?? null], categories: TRUSTED_CATEGORIES.HOUSING }) : [];
}

function linksFor(s: SavedSearch, trusted: TrustedSource[]): SearchLink[] {
  if (s.domain === "JOBS") {
    const c = jobsCriteriaSchema.safeParse(s.criteria);
    if (!c.success) return [];
    const input = { keywords: c.data.keywords.slice(0, 2), location: c.data.locations[0] ?? null, country: c.data.countries[0] ?? null };
    return linksWithTrusted(searchLinks("JOBS", input), trusted, input);
  }
  const c = housingCriteriaSchema.safeParse(s.criteria);
  if (!c.success) return [];
  // Search words for the housing sites (French sites: the words they know, whatever the interface language).
  // i18n-ignore
  const input = { keywords: [c.data.furnished === "REQUIRED" ? "meublé" : "", c.data.types.includes("ROOM_COLIVING") || c.data.types.includes("ROOM_FLATSHARE") ? "colocation" : "location"].filter(Boolean), location: c.data.city, country: c.data.country ?? null };
  return linksWithTrusted(searchLinks("HOUSING", input), trusted, input);
}

export async function listSearches(options: { moveId?: string } = {}): Promise<SearchView[]> {
  const rows = await db
    .select()
    .from(savedSearches)
    .where(and(isNull(savedSearches.deletedAt), options.moveId ? eq(savedSearches.moveId, options.moveId) : undefined))
    .orderBy(desc(savedSearches.createdAt));
  if (!rows.length) return [];
  const runs = await db.select().from(researchRuns).where(inArray(researchRuns.searchId, rows.map((r) => r.id))).orderBy(desc(researchRuns.startedAt));
  const trusted = await listTrustedSources();
  const moveIds = [...new Set(rows.map((r) => r.moveId).filter((x): x is string => !!x))];
  const moveCountries = moveIds.length ? await db.select({ id: moves.id, country: moves.country }).from(moves).where(inArray(moves.id, moveIds)) : [];
  return rows.map((s) => ({ ...s, lastRun: runs.find((r) => r.searchId === s.id) ?? null, links: linksFor(s, trustedForSearch(s, trusted, moveCountries.find((m) => m.id === s.moveId)?.country)) }));
}

/** Puts results from trusted sources first (in the user's order) and names their source. Pure. */
export function preferTrusted<T extends { url: string; source: string }>(results: T[], trusted: TrustedSourceLike[]): { results: (T & { trustedId: string | null })[]; counts: Map<string, number> } {
  const counts = new Map<string, number>();
  const tagged = results.map((r, i) => {
    const t = sourceForUrl(trusted, r.url);
    if (t) counts.set(t.id, (counts.get(t.id) ?? 0) + 1);
    return { r: { ...r, source: t ? t.name : r.source, trustedId: t?.id ?? null }, rank: t ? trusted.indexOf(t) : trusted.length, i };
  });
  tagged.sort((a, b) => a.rank - b.rank || a.i - b.i);
  return { results: tagged.map((x) => x.r), counts };
}

/** Report lines for the trusted sources that gave results. Pure. */
export function trustedReport(trusted: TrustedSourceLike[], counts: Map<string, number>): RunSourceResult[] {
  return trusted.filter((t) => counts.get(t.id)).map((t) => ({ key: `trusted:${t.id}`, name: t.name, ok: true, found: counts.get(t.id) ?? 0, trusted: true }));
}

export async function getSearch(id: string) {
  const [row] = await db.select().from(savedSearches).where(and(eq(savedSearches.id, id), isNull(savedSearches.deletedAt)));
  if (!row) throw notFound("Search");
  return row;
}

export async function listRuns(searchId: string, limit = 10) {
  return db.select().from(researchRuns).where(eq(researchRuns.searchId, searchId)).orderBy(desc(researchRuns.startedAt)).limit(limit);
}

export interface DetectedBoard extends CompanyBoard {
  /** Open jobs read on the board right now, or null when the board did not answer. */
  jobs: number | null;
}

/**
 * Finds the Greenhouse / Lever / Ashby board behind a careers page: from the link itself, else from the page HTML
 * (boards are often embedded in the company's own site). Each board is checked by reading its public job list.
 */
export async function detectCareersBoard(raw: string): Promise<{ boards: DetectedBoard[]; pageTitle: string | null }> {
  const url = /^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`;
  let html = "";
  let pageTitle: string | null = null;
  try {
    const page = await safeFetch(url);
    if (/html|text\/plain/.test(page.contentType)) {
      html = page.body.toString("utf8").slice(0, 3_000_000);
      const og = html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i)?.[1] ?? html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i)?.[1];
      pageTitle = og?.trim() || html.match(/<title[^>]*>([^<]{1,200})<\/title>/i)?.[1]?.trim() || null;
    }
  } catch {
    // The link alone may still name the board.
  }
  const found = findBoards(`${url}
${html}`).slice(0, 3);
  const host = (() => {
    try {
      const h = new URL(url).hostname.replace(/^www\./, "");
      return /greenhouse\.io|lever\.co|ashbyhq\.com/.test(h) ? null : prettySlug(h.split(".")[0]);
    } catch {
      return null;
    }
  })();
  const name = companyFromTitle(pageTitle) ?? host;
  const deps = await defaultDeps();
  const boards: DetectedBoard[] = [];
  for (const b of found) {
    const board: CompanyBoard = { name: name ?? prettySlug(b.slug), ats: b.ats, slug: b.slug };
    let jobs: number | null = null;
    try {
      jobs = (await fetchBoard(board, deps)).length;
    } catch {
      jobs = null;
    }
    boards.push({ ...board, jobs });
  }
  return { boards, pageTitle };
}

export async function createSearch(raw: unknown, ctx: Ctx) {
  const input = savedSearchInputSchema.parse(raw);
  if (input.domain === "HOUSING") {
    const [move] = await db.select({ id: moves.id }).from(moves).where(and(eq(moves.id, input.moveId), isNull(moves.deletedAt)));
    if (!move) throw notFound("Move");
  }
  const [row] = await db
    .insert(savedSearches)
    .values({
      domain: input.domain,
      name: input.name?.trim() || searchName(input, await serverT("server.lib.discovery"), await userLocale()),
      moveId: input.domain === "HOUSING" ? input.moveId : null,
      criteria: input.criteria as Record<string, unknown>,
      sources: input.sources ?? [],
      useAgent: input.useAgent,
      schedule: input.schedule,
      nextRunAt: nextRun(input.schedule, new Date()),
    })
    .returning();
  await logAudit(db, { entityType: "search", entityId: row.id, action: "CREATE", summary: row.name }, ctx);
  return row;
}

export async function updateSearch(id: string, raw: Record<string, unknown>, ctx: Ctx) {
  const before = await getSearch(id);
  const values: Partial<typeof savedSearches.$inferInsert> = {};
  if (typeof raw.name === "string" && raw.name.trim()) values.name = raw.name.trim().slice(0, 200);
  if (raw.criteria !== undefined) values.criteria = (before.domain === "JOBS" ? jobsCriteriaSchema.parse(raw.criteria) : housingCriteriaSchema.parse(raw.criteria)) as Record<string, unknown>;
  if (Array.isArray(raw.sources)) values.sources = raw.sources.filter((s): s is string => typeof s === "string" && !!sourceByKey(s));
  if (typeof raw.useAgent === "boolean") values.useAgent = raw.useAgent;
  if (typeof raw.schedule === "string" && (SCHEDULES as readonly string[]).includes(raw.schedule)) {
    values.schedule = raw.schedule as Schedule;
    values.nextRunAt = nextRun(values.schedule, before.lastRunAt ?? new Date());
  }
  const [row] = await db.update(savedSearches).set(values).where(eq(savedSearches.id, id)).returning();
  await logAudit(db, { entityType: "search", entityId: id, action: "UPDATE", summary: row.name }, ctx);
  return row;
}

export async function deleteSearch(id: string, ctx: Ctx) {
  const [row] = await db.update(savedSearches).set({ deletedAt: new Date() }).where(eq(savedSearches.id, id)).returning();
  if (!row) throw notFound("Search");
  await logAudit(db, { entityType: "search", entityId: id, action: "DELETE", summary: row.name }, ctx);
  return { deleted: true };
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

export interface RunDeps extends ConnectorDeps {
  /** The agent call (stubbed in tests). */
  agent: typeof generateStructured;
}

async function defaultDeps(): Promise<RunDeps> {
  const settings = await getSettings();
  return { fetchJson: defaultFetchJson, env: (k) => process.env[k]?.trim() || undefined, today: todayISO(settings.general.timezone), agent: generateStructured };
}

const running = globalThis as unknown as { __careerOsDiscovery?: Set<string> };
const inFlight = (running.__careerOsDiscovery ??= new Set());

/** Runs a saved search now (one run at a time per search). */
export async function runSearch(id: string, ctx: Ctx, options: { trigger?: "MANUAL" | "SCHEDULE" | "CHAT"; deps?: RunDeps } = {}) {
  const search = await getSearch(id);
  const t = await serverT("server.services.discovery");
  if (inFlight.has(id)) throw new AppError("CONFLICT", t("alreadyRunning"));
  inFlight.add(id);
  const deps = options.deps ?? (await defaultDeps());
  const [run] = await db.insert(researchRuns).values({ searchId: id, domain: search.domain, trigger: options.trigger ?? "MANUAL" }).returning();
  try {
    const outcome = search.domain === "JOBS" ? await runJobs(search, ctx, deps) : await runHousing(search, ctx, deps);
    const now = new Date();
    const [done] = await db
      .update(researchRuns)
      .set({ status: "DONE", finishedAt: now, ...outcome })
      .where(eq(researchRuns.id, run.id))
      .returning();
    await db.update(savedSearches).set({ lastRunAt: now, nextRunAt: nextRun(search.schedule, now) }).where(eq(savedSearches.id, id));
    if (done.resultsNew > 0) {
      await emitNotification({
        key: `discovery:${run.id}`,
        kind: "discovery",
        title: search.domain === "JOBS" ? t("newJobs", { count: done.resultsNew }) : t("newListings", { count: done.resultsNew }),
        body: search.name,
        entityType: "search",
        entityId: id,
      });
    }
    return done;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const [failed] = await db.update(researchRuns).set({ status: "ERROR", finishedAt: new Date(), error: message.slice(0, 2000) }).where(eq(researchRuns.id, run.id)).returning();
    await db.update(savedSearches).set({ nextRunAt: nextRun(search.schedule, new Date()) }).where(eq(savedSearches.id, id));
    return failed;
  } finally {
    inFlight.delete(id);
  }
}

type RunOutcome = Pick<ResearchRun, "sources" | "resultsFound" | "resultsNew" | "createdIds" | "suggestions" | "report" | "model">;

/** Why a source could not be read, in the user's language. */
function failureReason(error: unknown, t: ServerT<"server.services.discovery">) {
  if (error instanceof ConnectorError) return t(`connector.${error.code}`, { status: error.status ?? "" });
  return error instanceof Error ? error.message : String(error);
}

async function runJobs(search: SavedSearch, ctx: Ctx, deps: RunDeps): Promise<RunOutcome> {
  const c = jobsCriteriaSchema.parse(search.criteria);
  const t = await serverT("server.services.discovery");
  const chosen = search.sources.length ? search.sources.map(sourceByKey).filter((s): s is NonNullable<typeof s> => !!s) : sourcesFor("JOBS", c.countries[0] ?? null);
  const sources: RunSourceResult[] = [];
  const found: JobResult[] = [];
  for (const s of chosen.filter((x) => x.access === "API")) {
    if (["greenhouse", "lever", "ashby"].includes(s.key) && !c.companies.some((b) => b.ats === s.key)) continue;
    try {
      const list = await runJobConnector(s.key, c, deps);
      sources.push({ key: s.key, name: s.name, ok: true, found: list.length });
      found.push(...list);
    } catch (error) {
      sources.push({ key: s.key, name: s.name, ok: false, found: 0, reason: failureReason(error, t) });
    }
  }

  // Known postings: applications and inbox items (by canonical URL), applications by company + title + city.
  const opps = await db.select({ url: opportunities.url, title: opportunities.title, org: organizations.name, city: opportunities.locationCity }).from(opportunities).leftJoin(organizations, eq(organizations.id, opportunities.organizationId)).where(isNull(opportunities.deletedAt));
  const inbox = await db.select({ url: inboxItems.sourceUrl }).from(inboxItems).where(isNotNull(inboxItems.sourceUrl));
  const knownUrls = new Set([...opps.map((o) => o.url), ...inbox.map((i) => i.url)].filter((u): u is string => !!u).map(canonicalJobUrl));
  const knownKeys = new Set(opps.map((o) => jobKey({ company: o.org, title: o.title, location: o.city })));
  const trusted = pickTrusted(await listTrustedSources(), { countries: jobCountries(c), categories: TRUSTED_CATEGORIES.JOBS });

  let report: string | null = null;
  let suggestions: RunSuggestion[] = [];
  let model: string | null = null;
  if (search.useAgent) {
    const settings = await getSettings();
    try {
      const prompt = [`CRITERIA:\n${JSON.stringify(c, null, 1)}`, trustedPromptBlock(trusted, "job and internship searches"), `ALREADY KNOWN (skip):\n${[...knownUrls].slice(0, 150).join("\n") || "(none)"}`].filter(Boolean).join("\n\n");
      const { data, meta } = await deps.agent({ ...discoveryJobsTask, system: discoveryJobsSystemPrompt(await aiOutputLanguage(settings)), prompt, timeoutMs: 900_000, webTools: true, model: "sonnet" });
      model = meta.model;
      const results = data.results.filter((r) => isHttps(r.url));
      found.push(...results.map((r) => ({ source: r.source || "Claude", url: r.url.trim(), title: r.title, company: r.company, location: r.location, remote: r.remote, postedAt: r.postedAt && isISODate(r.postedAt.slice(0, 10)) ? r.postedAt.slice(0, 10) : null, description: r.summary, salaryText: r.salaryText, contractType: r.contractType })));
      sources.push({ key: "claude-jobs", name: t("claudeSource"), ok: true, found: results.length });
      for (const b of data.blocked) sources.push({ key: "blocked", name: b.name, ok: false, found: 0, reason: b.reason });
      suggestions = data.suggestions.filter((x) => isHttps(x.url));
      report = data.report;
    } catch (error) {
      sources.push({ key: "claude-jobs", name: t("claudeSource"), ok: false, found: 0, reason: failureReason(error, t) });
    }
  }

  // Results from the user's trusted sources first: they win over the same posting seen elsewhere.
  const preferred = preferTrusted(found, trusted);
  sources.unshift(...trustedReport(trusted, preferred.counts));
  const fresh: (JobResult & { trustedId: string | null })[] = [];
  const seenUrls = new Set(knownUrls);
  const seenKeys = new Set(knownKeys);
  for (const j of preferred.results) {
    const url = canonicalJobUrl(j.url);
    const key = jobKey(j);
    if (seenUrls.has(url) || seenKeys.has(key)) continue;
    seenUrls.add(url);
    seenKeys.add(key);
    fresh.push(j);
  }
  const createdIds: string[] = [];
  for (const j of fresh.slice(0, MAX_NEW_PER_RUN)) {
    const source = sourceByKey(j.source)?.name ?? j.source;
    const values = { search: search.name, source, date: j.postedAt ?? "" };
    const textBody = [
      j.title,
      [j.company, j.location, j.remote ? t("remotePossible") : null].filter(Boolean).join(" · "),
      [j.contractType, j.salaryText].filter(Boolean).join(" · "),
      j.trustedId ? (j.postedAt ? t("foundTrustedOn", values) : t("foundTrusted", values)) : j.postedAt ? t("foundOn", values) : t("found", values),
      j.description ?? "",
    ]
      .filter(Boolean)
      .join("\n\n");
    const { item, duplicate } = await createCapture({ url: j.url, text: textBody, title: [j.title, j.company].filter(Boolean).join(" · "), sourceType: "API" }, ctx, { analyze: false });
    if (!duplicate) createdIds.push(item.id);
  }
  const reasons = sources.filter((s) => !s.ok).map((s) => t("sourceReason", { name: s.name, reason: s.reason ?? "" }));
  return {
    sources,
    resultsFound: found.length,
    resultsNew: createdIds.length,
    createdIds,
    suggestions,
    model,
    report: report ?? [t("jobsReport", { found: found.length, created: createdIds.length }), reasons.length ? t("unread", { list: reasons.join(t("listSeparator")) }) : null].filter(Boolean).join(" "),
  };
}

async function runHousing(search: SavedSearch, ctx: Ctx, deps: RunDeps): Promise<RunOutcome> {
  const c: HousingCriteria = housingCriteriaSchema.parse(search.criteria);
  const t = await serverT("server.services.discovery");
  if (!search.moveId) throw new AppError("VALIDATION", t("housingWithoutMove"));
  const [move] = await db.select().from(moves).where(eq(moves.id, search.moveId));
  if (!move || move.deletedAt) throw notFound("Move");
  if (!search.useAgent) {
    return { sources: [], resultsFound: 0, resultsNew: 0, createdIds: [], suggestions: [], model: null, report: t("housingWithoutClaude") };
  }
  const known = await db.select({ url: housingListings.url }).from(housingListings).where(and(eq(housingListings.moveId, move.id), isNull(housingListings.deletedAt), isNotNull(housingListings.url)));
  const settings = await getSettings();
  const criteria = { ...c, country: c.country ?? countryCode(move.country), workplace: move.workAddress, stay: { from: c.from ?? move.arrivalDate, to: c.to ?? move.departureDate } };
  const trusted = pickTrusted(await listTrustedSources(), { countries: [criteria.country], categories: TRUSTED_CATEGORIES.HOUSING });
  const prompt = [`CRITERIA:\n${JSON.stringify(criteria, null, 1)}`, trustedPromptBlock(trusted, "housing"), `ALREADY KNOWN (skip):\n${known.map((k) => k.url).join("\n") || "(none)"}`].filter(Boolean).join("\n\n");
  const { data, meta } = await deps.agent({ ...discoveryHousingTask, system: discoveryHousingSystemPrompt(await aiOutputLanguage(settings)), prompt, timeoutMs: 900_000, webTools: true, model: "sonnet" });
  const preferred = preferTrusted(
    data.results.filter((x) => isHttps(x.url)),
    trusted,
  );
  const sources: RunSourceResult[] = [...trustedReport(trusted, preferred.counts), { key: "claude-housing", name: t("claudeSource"), ok: true, found: data.results.length }, ...data.blocked.map((b) => ({ key: "blocked", name: b.name, ok: false, found: 0, reason: b.reason }))];
  const createdIds: string[] = [];
  const today = deps.today;
  for (const r of preferred.results) {
    const { listing, created } = await upsertListing(
      {
        moveId: move.id,
        title: r.title,
        url: r.url.trim(),
        sources: [{ name: r.source || "Claude", url: r.url.trim() }],
        type: r.type ?? undefined,
        address: r.address,
        district: r.district,
        rent: r.rent !== null ? Math.round(r.rent) : null,
        charges: r.charges !== null ? Math.round(r.charges) : null,
        chargesInclude: r.chargesInclude,
        allInclusive: r.allInclusive ?? undefined,
        deposit: r.deposit !== null ? Math.round(r.deposit) : null,
        availableFrom: r.availableFrom && isISODate(r.availableFrom) ? r.availableFrom : null,
        minLeaseMonths: r.minLeaseMonths,
        furnished: r.furnished,
        roomSizeM2: r.roomSizeM2,
        housemates: r.housemates,
        contacts: { app: isHttps(r.contactUrl) ? r.contactUrl : undefined, email: r.contactEmail ?? undefined },
        notes: t(r.trustedId ? "listingFoundTrusted" : "listingFound", { source: r.source, date: today, search: search.name, evidence: r.evidence }),
        provenance: { by: "discovery", searchId: search.id, evidence: r.evidence },
      },
      ctx.actor === "USER" ? CLAUDE : ctx,
    );
    if (created) createdIds.push(listing.id);
  }
  return { sources, resultsFound: data.results.length, resultsNew: createdIds.length, createdIds, suggestions: data.suggestions.filter((x) => isHttps(x.url)), model: meta.model, report: data.report };
}

/** Background tick: runs at most one due search (bounded cost). */
export async function runDueSearches(now = new Date()) {
  const [due] = await db
    .select()
    .from(savedSearches)
    .where(and(isNull(savedSearches.deletedAt), ne(savedSearches.schedule, "OFF"), isNotNull(savedSearches.nextRunAt), lte(savedSearches.nextRunAt, now)))
    .orderBy(savedSearches.nextRunAt)
    .limit(1);
  if (!due || inFlight.has(due.id)) return null;
  return runSearch(due.id, CLAUDE, { trigger: "SCHEDULE" });
}
