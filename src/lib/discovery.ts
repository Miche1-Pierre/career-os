/**
 * Discovery engine (spec v2, P4). Pure and client-safe.
 *
 * Three levels, from the most reliable to the most flexible:
 *  A. connectors: public job APIs (company job boards on Greenhouse / Lever / Ashby, Remotive, Arbeitnow, Adzuna with
 *     its free key) read by deterministic code;
 *  B. the Claude agent (web search + fetch, official public pages only, strict output) for what has no connector;
 *  C. sites behind a login or that forbid automated access (LinkedIn, Indeed, Immoweb…): pre-filled search links that
 *     the user opens themselves, then imports with "Ajoute cette offre" / the browser.
 */
import { z } from "zod";
import { isISODate } from "./dates";
import { normalizeText } from "./text";
import { hostMatches, type TrustedSourceLike } from "./trusted-sources";
import { DATE_LOCALE, type Locale } from "@/i18n/locales";
import type { Translator } from "./translator";

/** Note of a trusted site added without one (worded by `sourceNote`). */
const TRUSTED_NOTE = "Trusted source";

export const DISCOVERY_DOMAINS = ["JOBS", "HOUSING"] as const;
export type DiscoveryDomain = (typeof DISCOVERY_DOMAINS)[number];

export const SCHEDULES = ["OFF", "DAILY", "WEEKLY"] as const;
export type Schedule = (typeof SCHEDULES)[number];

export const SOURCE_ACCESS = ["API", "AGENT", "LINK"] as const;
export type SourceAccess = (typeof SOURCE_ACCESS)[number];

export const ATS = ["greenhouse", "lever", "ashby"] as const;
export type Ats = (typeof ATS)[number];

export interface DiscoverySource {
  key: string;
  domain: DiscoveryDomain;
  name: string;
  baseUrl: string;
  access: SourceAccess;
  /** Countries it covers (ISO codes), empty = any. */
  countries: string[];
  /** What it is, in English (API, assistant); the screens show `sourceNote` in the user's language. */
  note: string;
  /** Environment variables needed by the connector (free developer keys). */
  needsKeys?: string[];
  /** Pre-filled search link for LINK sources ({q} keywords, {l} location). */
  searchUrl?: string;
  /** Domain for a Google "site:" search when there is no reliable search URL. */
  site?: string;
}

/** Registry of sources (versioned with the code). Names are brands, the same in every language. */
export const DISCOVERY_SOURCES: DiscoverySource[] = [
  // Jobs: connectors
  { key: "greenhouse", domain: "JOBS", name: "Greenhouse", baseUrl: "https://boards.greenhouse.io", access: "API", countries: [], note: "Public API of career pages: give the companies and their Greenhouse identifier." },
  { key: "lever", domain: "JOBS", name: "Lever", baseUrl: "https://jobs.lever.co", access: "API", countries: [], note: "Public API of Lever career pages, per company." },
  { key: "ashby", domain: "JOBS", name: "Ashby", baseUrl: "https://jobs.ashbyhq.com", access: "API", countries: [], note: "Public API of Ashby career pages, per company." },
  { key: "remotive", domain: "JOBS", name: "Remotive", baseUrl: "https://remotive.com", access: "API", countries: [], note: "Remote jobs. Public API, to call rarely (a few times a day at most)." },
  { key: "arbeitnow", domain: "JOBS", name: "Arbeitnow", baseUrl: "https://www.arbeitnow.com", access: "API", countries: ["DE", "NL", "AT", "CH", "BE", "FR"], note: "Jobs in Europe (mostly Germany), public API." },
  { key: "adzuna", domain: "JOBS", name: "Adzuna", baseUrl: "https://www.adzuna.fr", access: "API", countries: ["FR", "BE", "CA", "US", "GB", "DE", "NL", "CH", "AT", "IT", "ES", "PL", "AU", "SG"], note: "Aggregator. Free key on developer.adzuna.com.", needsKeys: ["ADZUNA_APP_ID", "ADZUNA_APP_KEY"] },
  { key: "claude-jobs", domain: "JOBS", name: "Claude", baseUrl: "https://claude.ai", access: "AGENT", countries: [], note: "Searches career pages and public sites; reports what it could not read." },
  // Jobs: links only (login or terms that forbid scraping)
  { key: "linkedin", domain: "JOBS", name: "LinkedIn", baseUrl: "https://www.linkedin.com/jobs", access: "LINK", countries: [], note: "Login required, scraping forbidden: open the search, then import the jobs.", searchUrl: "https://www.linkedin.com/jobs/search/?keywords={q}&location={l}" },
  { key: "indeed", domain: "JOBS", name: "Indeed", baseUrl: "https://www.indeed.com", access: "LINK", countries: [], note: "Anti-robot, scraping forbidden: search link.", searchUrl: "https://www.indeed.com/jobs?q={q}&l={l}" },
  { key: "wttj", domain: "JOBS", name: "Welcome to the Jungle", baseUrl: "https://www.welcometothejungle.com", access: "LINK", countries: ["FR", "BE", "ES", "CZ", "SK"], note: "Search link.", searchUrl: "https://www.welcometothejungle.com/fr/jobs?query={q}" },
  { key: "hellowork", domain: "JOBS", name: "HelloWork", baseUrl: "https://www.hellowork.com", access: "LINK", countries: ["FR"], note: "Search link.", searchUrl: "https://www.hellowork.com/fr-fr/emploi/recherche.html?k={q}&l={l}" },
  { key: "francetravail", domain: "JOBS", name: "France Travail", baseUrl: "https://candidat.francetravail.fr", access: "LINK", countries: ["FR"], note: "Search link (an API exists, with a developer account).", searchUrl: "https://candidat.francetravail.fr/offres/recherche?motsCles={q}" },
  { key: "jobat", domain: "JOBS", name: "Jobat", baseUrl: "https://www.jobat.be", access: "LINK", countries: ["BE"], note: "Jobs in Belgium: search link.", site: "jobat.be" },
  { key: "moovijob", domain: "JOBS", name: "Moovijob", baseUrl: "https://www.moovijob.com", access: "LINK", countries: ["LU"], note: "Jobs in Luxembourg: search link.", site: "moovijob.com" },
  { key: "jobsch", domain: "JOBS", name: "jobs.ch", baseUrl: "https://www.jobs.ch", access: "LINK", countries: ["CH"], note: "Jobs in Switzerland: search link.", site: "jobs.ch" },
  { key: "stepstone", domain: "JOBS", name: "StepStone", baseUrl: "https://www.stepstone.de", access: "LINK", countries: ["DE"], note: "Jobs in Germany: search link.", site: "stepstone.de" },
  { key: "totaljobs", domain: "JOBS", name: "Totaljobs", baseUrl: "https://www.totaljobs.com", access: "LINK", countries: ["GB"], note: "Jobs in the United Kingdom: search link.", site: "totaljobs.com" },
  // Housing (Brussels first; the agent covers other cities)
  { key: "claude-housing", domain: "HOUSING", name: "Claude", baseUrl: "https://claude.ai", access: "AGENT", countries: [], note: "Reads public listings (colivings, agencies) and separates rent, charges and deposit." },
  { key: "immoweb", domain: "HOUSING", name: "Immoweb", baseUrl: "https://www.immoweb.be", access: "LINK", countries: ["BE"], note: "Anti-robot: open the search in your browser.", site: "immoweb.be" },
  { key: "zimmo", domain: "HOUSING", name: "Zimmo", baseUrl: "https://www.zimmo.be", access: "LINK", countries: ["BE"], note: "Favorites behind a login: search in your browser.", site: "zimmo.be" },
  { key: "spotahome", domain: "HOUSING", name: "Spotahome", baseUrl: "https://www.spotahome.com", access: "LINK", countries: [], note: "Furnished mid-term rentals.", site: "spotahome.com" },
  { key: "cohabs", domain: "HOUSING", name: "Cohabs", baseUrl: "https://www.cohabs.com", access: "LINK", countries: ["BE", "FR", "US", "LU", "ES"], note: "Furnished coliving, all included.", site: "cohabs.com" },
  { key: "ikoab", domain: "HOUSING", name: "Ikoab", baseUrl: "https://www.ikoab.com", access: "LINK", countries: ["BE"], note: "Coliving in Brussels.", site: "ikoab.com" },
  { key: "kijiji", domain: "HOUSING", name: "Kijiji", baseUrl: "https://www.kijiji.ca", access: "LINK", countries: ["CA"], note: "Listings in Canada.", site: "kijiji.ca" },
  { key: "housinganywhere", domain: "HOUSING", name: "HousingAnywhere", baseUrl: "https://housinganywhere.com", access: "LINK", countries: [], note: "Furnished mid-term rentals (internships, studies), mostly in Europe.", site: "housinganywhere.com" },
  { key: "leboncoin", domain: "HOUSING", name: "Leboncoin", baseUrl: "https://www.leboncoin.fr", access: "LINK", countries: ["FR"], note: "Anti-robot: search in your browser.", site: "leboncoin.fr" },
  // i18n-ignore: brand name
  { key: "lacartedescolocs", domain: "HOUSING", name: "La Carte des Colocs", baseUrl: "https://www.lacartedescolocs.fr", access: "LINK", countries: ["FR"], note: "Flatshares in France.", site: "lacartedescolocs.fr" },
  { key: "pap", domain: "HOUSING", name: "PAP", baseUrl: "https://www.pap.fr", access: "LINK", countries: ["FR"], note: "Listings from private owners.", site: "pap.fr" },
  { key: "athome", domain: "HOUSING", name: "atHome", baseUrl: "https://www.athome.lu", access: "LINK", countries: ["LU"], note: "Listings in Luxembourg.", site: "athome.lu" },
  { key: "homegate", domain: "HOUSING", name: "Homegate", baseUrl: "https://www.homegate.ch", access: "LINK", countries: ["CH"], note: "Listings in Switzerland.", site: "homegate.ch" },
  { key: "wgzimmer", domain: "HOUSING", name: "WGZimmer", baseUrl: "https://www.wgzimmer.ch", access: "LINK", countries: ["CH"], note: "Flatshares in Switzerland.", site: "wgzimmer.ch" },
  { key: "pararius", domain: "HOUSING", name: "Pararius", baseUrl: "https://www.pararius.com", access: "LINK", countries: ["NL"], note: "Rentals in the Netherlands (in English).", site: "pararius.com" },
  { key: "kamernet", domain: "HOUSING", name: "Kamernet", baseUrl: "https://kamernet.nl", access: "LINK", countries: ["NL"], note: "Rooms and studios in the Netherlands.", site: "kamernet.nl" },
  { key: "wggesucht", domain: "HOUSING", name: "WG-Gesucht", baseUrl: "https://www.wg-gesucht.de", access: "LINK", countries: ["DE"], note: "Flatshares in Germany.", site: "wg-gesucht.de" },
  { key: "immoscout24", domain: "HOUSING", name: "ImmoScout24", baseUrl: "https://www.immobilienscout24.de", access: "LINK", countries: ["DE"], note: "Anti-robot: search in your browser.", site: "immobilienscout24.de" },
  { key: "spareroom", domain: "HOUSING", name: "SpareRoom", baseUrl: "https://www.spareroom.co.uk", access: "LINK", countries: ["GB"], note: "Flatshares in the United Kingdom.", site: "spareroom.co.uk" },
  { key: "rightmove", domain: "HOUSING", name: "Rightmove", baseUrl: "https://www.rightmove.co.uk", access: "LINK", countries: ["GB"], note: "Rentals in the United Kingdom.", site: "rightmove.co.uk" },
  { key: "idealista", domain: "HOUSING", name: "Idealista", baseUrl: "https://www.idealista.com", access: "LINK", countries: ["ES", "PT", "IT"], note: "Spain, Portugal, Italy.", site: "idealista.com" },
];

/** What a source (or a search link) is, in the user's language (messages `server.lib.discovery.notes`). */
export function sourceNote(source: { key: string; note: string; trusted?: boolean }, t: Translator<"server.lib.discovery">): string {
  if (source.key.startsWith("trusted:")) return source.note === TRUSTED_NOTE ? t("trustedNote") : source.note;
  return t.has(`notes.${source.key}` as never) ? t(`notes.${source.key}` as never) : source.note;
}

export function sourceByKey(key: string) {
  return DISCOVERY_SOURCES.find((s) => s.key === key) ?? null;
}

/** Sources of a domain that fit a country (sources without countries fit everywhere). */
export function sourcesFor(domain: DiscoveryDomain, country: string | null): DiscoverySource[] {
  const c = country?.toUpperCase() ?? null;
  return DISCOVERY_SOURCES.filter((s) => s.domain === domain && (!s.countries.length || !c || s.countries.includes(c)));
}

// ---------------------------------------------------------------------------
// Criteria
// ---------------------------------------------------------------------------

const list = (max: number) => z.array(z.string().trim().min(1).max(120)).max(max);

export const companyBoardSchema = z.object({
  name: z.string().trim().min(1).max(120),
  ats: z.enum(ATS),
  /** Board identifier: boards.greenhouse.io/<slug>, jobs.lever.co/<slug>, jobs.ashbyhq.com/<slug>. */
  slug: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9._-]+$/, "Invalid career page identifier"),
});
export type CompanyBoard = z.infer<typeof companyBoardSchema>;

export const jobsCriteriaSchema = z.object({
  keywords: list(15).min(1),
  excludeKeywords: list(15).default([]),
  locations: list(10).default([]),
  /** ISO codes of the countries searched (Adzuna, links). */
  countries: z.array(z.string().trim().length(2).toUpperCase()).max(10).default([]),
  remoteOk: z.boolean().default(true),
  companies: z.array(companyBoardSchema).max(30).default([]),
  maxAgeDays: z.number().int().min(1).max(120).default(30),
});
export type JobsCriteria = z.infer<typeof jobsCriteriaSchema>;

export const HOUSING_TYPES_SEARCH = ["ROOM_COLIVING", "ROOM_FLATSHARE", "STUDIO", "APARTMENT"] as const;
export const housingCriteriaSchema = z.object({
  city: z.string().trim().min(1).max(120),
  country: z.string().trim().length(2).toUpperCase().nullable().optional(),
  maxTotalMonthly: z.number().int().min(0).max(100_000).nullable().optional(),
  currency: z.string().trim().length(3).toUpperCase().default("EUR"),
  furnished: z.enum(["REQUIRED", "PREFERRED", "ANY"]).default("REQUIRED"),
  types: z.array(z.enum(HOUSING_TYPES_SEARCH)).max(4).default([]),
  from: z.string().refine(isISODate).nullable().optional(),
  to: z.string().refine(isISODate).nullable().optional(),
  near: z.string().trim().max(300).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type HousingCriteria = z.infer<typeof housingCriteriaSchema>;

export const savedSearchInputSchema = z.discriminatedUnion("domain", [
  z.object({ domain: z.literal("JOBS"), name: z.string().trim().max(200).nullish(), criteria: jobsCriteriaSchema, sources: z.array(z.string()).max(30).optional(), useAgent: z.boolean().default(false), schedule: z.enum(SCHEDULES).default("OFF") }),
  z.object({ domain: z.literal("HOUSING"), name: z.string().trim().max(200).nullish(), moveId: z.string().uuid(), criteria: housingCriteriaSchema, sources: z.array(z.string()).max(30).optional(), useAgent: z.boolean().default(true), schedule: z.enum(SCHEDULES).default("OFF") }),
]);
export type SavedSearchInput = z.input<typeof savedSearchInputSchema>;

/**
 * Name of a search derived from its filters, so the user never has to type one, in the user's language (`t`, and
 * `locale` for the amount): "AI engineer, full-stack · Bruxelles, Paris" or "Coloc, studio · Bruxelles · max 800 €". Pure.
 */
export function searchName(
  input: { domain: "JOBS"; criteria: Pick<JobsCriteria, "keywords" | "locations" | "remoteOk" | "companies"> } | { domain: "HOUSING"; criteria: Pick<HousingCriteria, "city" | "types" | "maxTotalMonthly" | "currency"> },
  t: Translator<"server.lib.discovery">,
  locale: Locale,
): string {
  const cut = (items: string[], n: number) => (items.length > n ? `${items.slice(0, n).join(", ")} +${items.length - n}` : items.join(", "));
  if (input.domain === "JOBS") {
    const c = input.criteria;
    const where = c.locations.length ? cut(c.locations, 2) : c.remoteOk ? t("name.remote") : null;
    const followed = !c.keywords.length && c.companies.length ? cut(c.companies.map((x) => x.name), 2) : null;
    return [c.keywords.length ? cut(c.keywords, 3) : (followed ?? t("name.jobs")), where].filter(Boolean).join(" · ").slice(0, 200);
  }
  const c = input.criteria;
  const types = c.types.length && c.types.length < HOUSING_TYPES_SEARCH.length ? c.types.map((type) => t(`name.types.${type}`)) : [t("name.housing")];
  const kinds = types.map((x, i) => (i ? x.toLowerCase() : x)).join(", ");
  let max: string | null = null;
  if (c.maxTotalMonthly) {
    let amount: string;
    try {
      amount = new Intl.NumberFormat(DATE_LOCALE[locale], { style: "currency", currency: c.currency || "EUR", maximumFractionDigits: 0 }).format(c.maxTotalMonthly);
    } catch {
      amount = `${c.maxTotalMonthly} ${c.currency}`;
    }
    max = t("name.max", { amount });
  }
  return [kinds, c.city, max].filter(Boolean).join(" · ").slice(0, 200);
}

const BOARD_PATTERNS: { ats: Ats; re: RegExp }[] = [
  { ats: "greenhouse", re: /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board(?:\/js)?\?(?:[^"'\s]*&)?for=)?([A-Za-z0-9._-]+)/gi },
  { ats: "greenhouse", re: /boards-api(?:\.eu)?\.greenhouse\.io\/v1\/boards\/([A-Za-z0-9._-]+)/gi },
  { ats: "lever", re: /(?:jobs|api)(?:\.eu)?\.lever\.co\/(?:v0\/postings\/)?([A-Za-z0-9._-]+)/gi },
  { ats: "ashby", re: /jobs\.ashbyhq\.com\/([A-Za-z0-9._%-]+)/gi },
  { ats: "ashby", re: /api\.ashbyhq\.com\/posting-api\/job-board\/([A-Za-z0-9._-]+)/gi },
];
const NOT_A_SLUG = new Set(["embed", "v0", "v1", "api", "js", "static", "assets", "jobs", "postings", "posting-api", "favicon.ico"]);

/** Greenhouse / Lever / Ashby boards referenced by a careers URL or by the HTML of a careers page. Pure. */
export function findBoards(text: string): { ats: Ats; slug: string }[] {
  const out: { ats: Ats; slug: string }[] = [];
  for (const { ats, re } of BOARD_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const slug = decodeURIComponent(m[1]).replace(/[^A-Za-z0-9._-]/g, "");
      if (!slug || NOT_A_SLUG.has(slug.toLowerCase()) || out.some((b) => b.ats === ats && b.slug.toLowerCase() === slug.toLowerCase())) continue;
      out.push({ ats, slug });
    }
  }
  return out;
}

/** Company name from a careers page title ("Jobs at Mistral AI", "Careers | Doctolib", "Alan - Jobs"). Pure. */
export function companyFromTitle(title: string | null | undefined): string | null {
  if (!title) return null;
  let t = title.replace(/\s+/g, " ").trim();
  t = t.replace(/^(?:current\s+)?(?:job\s+openings|jobs|careers|offres d['’]emploi|carrières|recrutement)\s+(?:at|chez|@|-|\||:)\s+/i, "");
  t = t.split(/\s+[|·–—-]\s+/).find((part) => !/^(?:jobs?|careers?|carrières|join us|work with us|offres|recrutement|home|accueil)$/i.test(part.trim())) ?? t;
  t = t.replace(/\s+(?:jobs|careers|carrières)$/i, "").trim();
  return t && t.length <= 80 ? t : null;
}

/** "mistral-ai" → "Mistral Ai" (a starting point the user can correct). */
export function prettySlug(slug: string): string {
  return slug
    .split(/[-_.]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

// ---------------------------------------------------------------------------
// Job results (connectors and agent)
// ---------------------------------------------------------------------------

export interface JobResult {
  source: string;
  url: string;
  title: string;
  company: string | null;
  location: string | null;
  remote: boolean | null;
  postedAt: string | null;
  description: string | null;
  salaryText: string | null;
  contractType: string | null;
}

const words = (s: string) => ` ${normalizeText(s).replace(/[^a-z0-9#+]+/g, " ").trim()} `;

/** Whether a posting matches the criteria (keywords in the title, location, remote, age). Pure. */
export function matchesJob(job: Pick<JobResult, "title" | "location" | "remote" | "postedAt" | "description">, c: JobsCriteria, today: string): boolean {
  const title = words(job.title);
  const kw = c.keywords.map((k) => words(k));
  if (!kw.some((k) => title.includes(k))) return false;
  if (c.excludeKeywords.some((k) => title.includes(words(k)))) return false;
  if (c.locations.length) {
    const loc = words(job.location ?? "");
    const inPlace = c.locations.some((l) => loc.includes(words(l)));
    const remote = job.remote === true || /\b(remote|teletravail|anywhere)\b/.test(loc);
    if (!inPlace && !(c.remoteOk && remote)) return false;
  }
  if (job.postedAt && isISODate(job.postedAt.slice(0, 10))) {
    const age = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${job.postedAt.slice(0, 10)}T00:00:00Z`)) / 86_400_000;
    if (age > c.maxAgeDays) return false;
  }
  return true;
}

/** Canonical form of a URL for duplicates (no tracking parameters, no trailing slash, lower-case host). Pure. */
export function canonicalJobUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|gh_src|source|ref|refid|trk|lever-source|src)/i.test(k)) u.searchParams.delete(k);
    u.hostname = u.hostname.toLowerCase();
    return u.toString().replace(/\/(\?|$)/, "$1");
  } catch {
    return raw.trim();
  }
}

/** Company + title + city key for duplicates seen on two sites. Pure. */
export function jobKey(j: Pick<JobResult, "company" | "title" | "location">): string {
  return [j.company, j.title, (j.location ?? "").split(/[,(]/)[0]].map((s) => normalizeText(s ?? "").replace(/[^a-z0-9]+/g, "")).join("|");
}

// ---------------------------------------------------------------------------
// Pre-filled search links (level C)
// ---------------------------------------------------------------------------

const INDEED_HOSTS: Record<string, string> = { FR: "fr", BE: "be", CA: "ca", GB: "uk", DE: "de", NL: "nl", CH: "ch" };

export interface SearchLink {
  key: string;
  name: string;
  note: string;
  url: string;
  /** One of the user's trusted sources (listed first). */
  trusted?: boolean;
}

type LinkInput = { keywords?: string[]; location?: string | null; country?: string | null; extra?: string | null };

const siteSearch = (site: string, input: LinkInput) =>
  `https://www.google.com/search?q=${encodeURIComponent([`site:${site}`, (input.keywords ?? []).join(" "), input.location ?? "", input.extra ?? ""].filter(Boolean).join(" "))}`;

function linkUrl(s: DiscoverySource, input: LinkInput) {
  if (!s.searchUrl) return siteSearch(s.site ?? hostOf(s.baseUrl), input);
  return s.searchUrl
    .replace("https://www.indeed.com", `https://${INDEED_HOSTS[input.country?.toUpperCase() ?? ""] ?? "www"}.indeed.com`)
    .replace("{q}", encodeURIComponent((input.keywords ?? []).join(" ")))
    .replace("{l}", encodeURIComponent(input.location ?? ""));
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function searchLinks(domain: DiscoveryDomain, input: LinkInput): SearchLink[] {
  return sourcesFor(domain, input.country ?? null)
    .filter((s) => s.access === "LINK")
    .map((s) => ({ key: s.key, name: s.name, note: s.note, url: linkUrl(s, input) }));
}

/**
 * Pre-filled links with the user's trusted sources first (their own search page when Career OS knows it, else a search
 * restricted to their site), then the other links, without the sites already listed. Pure.
 */
export function linksWithTrusted(links: SearchLink[], trusted: TrustedSourceLike[], input: LinkInput): SearchLink[] {
  const out: SearchLink[] = [];
  const domains: string[] = [];
  for (const t of trusted) {
    if (domains.includes(t.domain)) continue;
    domains.push(t.domain);
    const known = DISCOVERY_SOURCES.find((s) => s.searchUrl && hostMatches(hostOf(s.searchUrl), t.domain));
    out.push({ key: `trusted:${t.id}`, name: t.name, note: t.note || TRUSTED_NOTE, url: known ? linkUrl(known, input) : siteSearch(t.domain, input), trusted: true });
  }
  for (const l of links) {
    const s = sourceByKey(l.key);
    const host = s ? (s.site ?? hostOf(s.baseUrl)) : hostOf(l.url);
    if (domains.some((d) => hostMatches(host, d) || hostMatches(d, host.replace(/^www\./, "")))) continue;
    out.push(l);
  }
  return out;
}

/** Next run of a schedule after a run (null when manual). Pure. */
export function nextRun(schedule: Schedule, from: Date): Date | null {
  if (schedule === "OFF") return null;
  return new Date(from.getTime() + (schedule === "DAILY" ? 1 : 7) * 86_400_000);
}

// ---------------------------------------------------------------------------
// Agent output (level B)
// ---------------------------------------------------------------------------

const agentSuggestion = z.object({ name: z.string().max(200), url: z.string().max(2048), why: z.string().max(500) });
const agentBlocked = z.object({ name: z.string().max(200), reason: z.string().max(300) });

export const jobsAgentSchema = z.object({
  results: z
    .array(
      z.object({
        url: z.string().max(2048).describe("The posting page you fetched (https)"),
        title: z.string().max(300),
        company: z.string().max(200).nullable(),
        location: z.string().max(200).nullable(),
        remote: z.boolean().nullable(),
        postedAt: z.string().max(40).nullable().describe("YYYY-MM-DD when shown"),
        contractType: z.string().max(100).nullable(),
        salaryText: z.string().max(200).nullable(),
        summary: z.string().max(1500).describe("What the job is, from the page"),
        source: z.string().max(100).describe("Site where you found it"),
      }),
    )
    .max(25),
  blocked: z.array(agentBlocked).max(15),
  suggestions: z.array(agentSuggestion).max(10),
  report: z.string().max(1500),
});
export type JobsAgentResult = z.infer<typeof jobsAgentSchema>;

export const housingAgentSchema = z.object({
  results: z
    .array(
      z.object({
        url: z.string().max(2048).describe("The listing detail page you fetched (https)"),
        title: z.string().max(300),
        source: z.string().max(100),
        type: z.enum(["ROOM_COLIVING", "ROOM_FLATSHARE", "STUDIO", "APARTMENT", "OTHER"]).nullable(),
        address: z.string().max(300).nullable(),
        district: z.string().max(120).nullable(),
        rent: z.number().nullable().describe("Monthly rent without charges"),
        charges: z.number().nullable().describe("Monthly charges"),
        chargesInclude: z.array(z.string().max(80)).max(15),
        allInclusive: z.boolean().nullable(),
        deposit: z.number().nullable(),
        availableFrom: z.string().max(20).nullable().describe("YYYY-MM-DD"),
        minLeaseMonths: z.number().int().nullable(),
        furnished: z.enum(["YES", "SEMI", "NO", "UNKNOWN"]),
        roomSizeM2: z.number().int().nullable(),
        housemates: z.number().int().nullable(),
        contactUrl: z.string().max(2048).nullable(),
        contactEmail: z.string().max(200).nullable(),
        evidence: z.string().max(400).describe("Short verbatim quote of the price line on the detail page"),
      }),
    )
    .max(20),
  blocked: z.array(agentBlocked).max(15),
  suggestions: z.array(agentSuggestion).max(10),
  report: z.string().max(1500),
});
export type HousingAgentResult = z.infer<typeof housingAgentSchema>;

export const isHttps = (u: string | null | undefined): u is string => !!u && /^https:\/\/[^\s]+$/i.test(u.trim());
