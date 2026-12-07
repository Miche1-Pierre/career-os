/**
 * Trusted sources per country: the sites the user relies on (official job boards, study application platforms, visa
 * portals, housing aid…). Searches, procedure research and the assistant look there first. Pure and client-safe.
 *
 * A source belongs to a country (ISO 3166 alpha-2), to the European Union ("EU": valid in every EU/EEA country and
 * Switzerland) or to "INT" (valid everywhere). Lists are short on purpose: quality over quantity.
 */
import { z } from "zod";
import { countryCode, EUROPE } from "./procedures";
import { normalizeText } from "./text";

export const SOURCE_CATEGORIES = ["JOBS", "INTERNSHIPS", "STUDIES", "HOUSING", "PROCEDURES", "TRANSPORT", "OTHER"] as const;
export type SourceCategory = (typeof SOURCE_CATEGORIES)[number];
/** Names given to the research agents in their prompt (the screens use messages `labels.sourceCategory`). */
// i18n-ignore-start: given to the model
export const SOURCE_CATEGORY_LABEL: Record<SourceCategory, string> = {
  JOBS: "Emplois",
  INTERNSHIPS: "Stages et alternance",
  STUDIES: "Études et formations",
  HOUSING: "Logement",
  PROCEDURES: "Visas et démarches",
  TRANSPORT: "Transports",
  OTHER: "Autre",
};
// i18n-ignore-end

export const SOURCE_NATURES = ["OFFICIAL", "RECOGNIZED", "PLATFORM", "OTHER"] as const;
export type SourceNature = (typeof SOURCE_NATURES)[number];

/** SEED = suggested by Career OS (removable), USER = added by the user, ASSISTANT = added by the assistant. */
export const SOURCE_ORIGINS = ["SEED", "USER", "ASSISTANT"] as const;
export type SourceOrigin = (typeof SOURCE_ORIGINS)[number];

/** Above this many sources in a country, the page suggests keeping the best ones; the assistant can't add more. */
export const TRUSTED_SOFT_LIMIT = 12;
/** Technical bound per country (the user is never blocked before it). */
export const TRUSTED_HARD_LIMIT = 30;
/** The assistant adds at most this many sources per day (it suggests, the user curates). */
export const ASSISTANT_DAILY_LIMIT = 5;

export const EU_SCOPE = "EU";
export const INT_SCOPE = "INT";

/** ISO 3166-1 alpha-2 codes. */
export const COUNTRY_CODES = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL " +
  "CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT " +
  "GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY " +
  "MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN " +
  "PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT " +
  "TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
).split(" ");
const KNOWN_SCOPES = new Set([...COUNTRY_CODES, EU_SCOPE, INT_SCOPE]);

export function isKnownScope(code: string | null | undefined): boolean {
  return !!code && KNOWN_SCOPES.has(code.toUpperCase());
}

/** Countries covered by the EU sources (EURES, Your Europe…): the EU, the EEA and Switzerland. */
export const EU_MEMBERS = EUROPE.filter((c) => c !== "GB");

let frNames: Intl.DisplayNames | null = null;
let enNames: Intl.DisplayNames | null = null;
function displayNames(locale: "fr" | "en") {
  try {
    if (locale === "fr") return (frNames ??= new Intl.DisplayNames(["fr"], { type: "region" }));
    return (enNames ??= new Intl.DisplayNames(["en"], { type: "region" }));
  } catch {
    return null;
  }
}

const EU_NAME: Record<"fr" | "en", string> = { fr: "Union européenne", en: "European Union" }; // i18n-ignore: one name per language

/** "FR" → "France", "EU" → "Union européenne", "INT" → "International", in the given language (French by default). */
export function countryLabel(code: string, locale: "fr" | "en" = "fr"): string {
  const c = code.toUpperCase();
  if (c === EU_SCOPE) return EU_NAME[locale];
  if (c === INT_SCOPE) return "International";
  return displayNames(locale)?.of(c) ?? c;
}

let reverse: Map<string, string> | null = null;

/** Country code from what someone typed: "FR", "fr", "Belgique", "Germany", "UE", "international". Null if unknown. */
export function resolveCountry(input: string | null | undefined): string | null {
  if (!input) return null;
  const raw = input.trim();
  if (/^[A-Za-z]{2,3}$/.test(raw) && isKnownScope(raw)) return raw.toUpperCase();
  const n = normalizeText(raw);
  if (["ue", "eu", "europe", "union europeenne", "european union"].includes(n)) return EU_SCOPE;
  if (["international", "monde", "partout", "worldwide", "world", "int"].includes(n)) return INT_SCOPE;
  const known = countryCode(raw);
  if (known && isKnownScope(known)) return known;
  if (!reverse) {
    reverse = new Map();
    for (const code of COUNTRY_CODES) {
      for (const locale of ["fr", "en"] as const) {
        const name = displayNames(locale)?.of(code);
        if (name && name !== code) reverse.set(normalizeText(name), code);
      }
    }
  }
  return reverse.get(n) ?? null;
}

/** Scopes that apply to a country, most specific first: the country, then the EU when it's covered, then INT. */
export function scopesFor(country: string | null | undefined): string[] {
  const c = country?.toUpperCase() ?? null;
  const out: string[] = [];
  if (c && c !== EU_SCOPE && c !== INT_SCOPE) out.push(c);
  if (c === EU_SCOPE || (c && EU_MEMBERS.includes(c))) out.push(EU_SCOPE);
  out.push(INT_SCOPE);
  return out;
}

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------

/** A web address the user typed ("francetravail.fr", "https://…") as a full URL, or null. Pure. */
export function normalizeSourceUrl(raw: string | null | undefined): string | null {
  const s = raw?.trim();
  if (!s || /\s/.test(s)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (u.username || u.password) return null;
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) || /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)) return null;
    u.hash = "";
    u.hostname = u.hostname.toLowerCase();
    return u.toString();
  } catch {
    return null;
  }
}

/** "https://www.francetravail.fr/accueil" → "francetravail.fr". Pure. */
export function sourceDomain(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return url.toLowerCase();
  }
}

/** Address used to spot the same source twice (no scheme, no www, no trailing slash, no query). Pure. */
export function sourceIdentity(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.toLowerCase().replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "").replace(/\/index\.html?$/i, "").toLowerCase()}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

/** Whether a host belongs to a source domain (same host or a subdomain). Pure. */
export function hostMatches(host: string, domain: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, "");
  const d = domain.toLowerCase().replace(/^www\./, "");
  return h === d || h.endsWith(`.${d}`);
}

export interface TrustedSourceLike {
  id: string;
  country: string;
  name: string;
  url: string;
  domain: string;
  categories: string[];
  nature: string;
  position: number;
  note?: string | null;
}

/**
 * The trusted source a result URL comes from, or null. Several sources can share a domain (two canada.ca sections):
 * the one whose address is the longest prefix of the result wins. Pure.
 */
export function sourceForUrl<T extends TrustedSourceLike>(sources: T[], url: string | null | undefined): T | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  let best: T | null = null;
  let bestScore = -1;
  for (const s of sources) {
    if (!hostMatches(u.hostname, s.domain)) continue;
    let path = "";
    try {
      path = new URL(s.url).pathname.toLowerCase().replace(/(\/index)?\.html?$/, "").replace(/\/+$/, "");
    } catch {
      path = "";
    }
    const target = u.pathname.toLowerCase();
    const pathScore = path && target.startsWith(path) && /^($|[/.?#])/.test(target.slice(path.length)) ? path.length : 0;
    const score = s.domain.length * 1000 + pathScore;
    if (score > bestScore) {
      best = s;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Trusted sources that fit a search: for each country (in the order given), its own sources by priority, then the EU
 * ones when it's covered, then the international ones; only the requested categories. Pure.
 */
export function pickTrusted<T extends TrustedSourceLike>(sources: T[], options: { countries: (string | null | undefined)[]; categories?: readonly SourceCategory[] | null }): T[] {
  const wanted = options.categories?.length ? new Set<string>(options.categories) : null;
  const scopes: string[] = [];
  for (const c of options.countries.length ? options.countries : [null]) for (const s of scopesFor(c)) if (!scopes.includes(s)) scopes.push(s);
  // International ones last, whatever the country order.
  const ordered = [...scopes.filter((s) => s !== INT_SCOPE), INT_SCOPE];
  const out: T[] = [];
  for (const scope of ordered) {
    const inScope = sources
      .filter((s) => s.country.toUpperCase() === scope && (!wanted || s.categories.some((c) => wanted.has(c))))
      .sort((a, b) => a.position - b.position);
    for (const s of inScope) if (!out.some((x) => x.id === s.id)) out.push(s);
  }
  return out;
}

/** Ids in their new order after moving one item (drag and drop or arrows). Pure. */
export function moveInList(ids: string[], id: string, to: number): string[] {
  const from = ids.indexOf(id);
  if (from < 0) return ids;
  const target = Math.max(0, Math.min(ids.length - 1, to));
  const next = [...ids];
  next.splice(from, 1);
  next.splice(target, 0, id);
  return next;
}

/**
 * Block of text given to the research agents: the user's trusted sources to read first, in order. Null when there
 * are none. Pure.
 */
export function trustedPromptBlock(sources: TrustedSourceLike[], purpose: string): string | null {
  if (!sources.length) return null;
  const lines = sources.map((s, i) => {
    const cats = s.categories.filter((c): c is SourceCategory => (SOURCE_CATEGORIES as readonly string[]).includes(c)).map((c) => SOURCE_CATEGORY_LABEL[c]);
    return `${i + 1}. ${s.name} (${s.country}) ${s.url} [${s.domain}]${cats.length ? ` · ${cats.join(", ")}` : ""}${s.note ? ` · ${s.note.replace(/\s+/g, " ").slice(0, 200)}` : ""}`;
  });
  return [
    `TRUSTED SOURCES (chosen by the user for ${purpose}, most trusted first). Look there FIRST, in this order (site:<domain> searches, their own search pages), and only then on the general web. When a result comes from one of them, put its name exactly as written here in "source". If one of them blocks robots or needs a login, list it in "blocked".`,
    ...lines,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

const scope = z
  .string()
  .trim()
  .min(2)
  .max(3)
  .transform((s) => s.toUpperCase())
  .refine(isKnownScope, "Unknown country");

const categories = z
  .array(z.enum(SOURCE_CATEGORIES))
  .min(1, "Choose at least one category")
  .max(SOURCE_CATEGORIES.length)
  .transform((list) => [...new Set(list)]);

export const trustedSourceInputSchema = z.object({
  country: scope,
  name: z.string().trim().min(1, "Give this site a name").max(120),
  url: z.string().trim().min(3).max(2048),
  categories,
  nature: z.enum(SOURCE_NATURES).default("OTHER"),
  note: z.string().trim().max(500).nullish(),
});
export type TrustedSourceInput = z.input<typeof trustedSourceInputSchema>;

export const trustedSourcePatchSchema = z.object({
  country: scope.optional(),
  name: z.string().trim().min(1).max(120).optional(),
  url: z.string().trim().min(3).max(2048).optional(),
  categories: categories.optional(),
  nature: z.enum(SOURCE_NATURES).optional(),
  note: z.string().trim().max(500).nullish(),
});

/** What the assistant sends with source_add: an https address and why it is reliable. */
export const assistantSourceSchema = z.object({
  name: z.string().trim().min(1).max(120),
  url: z.string().trim().max(2048).regex(/^https:\/\/[^\s]+$/i, "https address expected"),
  country: z.string().trim().min(2).max(80),
  categories: z.array(z.enum(SOURCE_CATEGORIES)).min(1).max(SOURCE_CATEGORIES.length),
  nature: z.enum(SOURCE_NATURES),
  justification: z.string().trim().min(5).max(300),
});

const GOVERNMENT_DOMAINS = [
  /(^|\.)gouv\.fr$/,
  /(^|\.)gouv\.qc\.ca$/,
  /(^|\.)gc\.ca$/,
  /^canada\.ca$/,
  /^quebec\.ca$/,
  /(^|\.)gov$/,
  /(^|\.)gov\.[a-z]{2}$/,
  /(^|\.)admin\.ch$/,
  /^ch\.ch$/,
  /(^|\.)public\.lu$/,
  /(^|\.)fgov\.be$/,
  /^belgium\.be$/,
  /(^|\.)brussels$/,
  /(^|\.)europa\.eu$/,
  /(^|\.)government\.nl$/,
  /(^|\.)overheid\.nl$/,
  /(^|\.)bund\.de$/,
  /^service-public\.fr$/,
];

/** "Official" when the domain is clearly a government one (gouv.fr, gov.uk, admin.ch, europa.eu…), else null. Pure. */
export function guessNature(domain: string): SourceNature | null {
  const d = domain.toLowerCase().replace(/^www\./, "");
  return GOVERNMENT_DOMAINS.some((re) => re.test(d)) ? "OFFICIAL" : null;
}

// ---------------------------------------------------------------------------
// Former flat list (settings.customSources)
// ---------------------------------------------------------------------------

const TLD_COUNTRY: Record<string, string> = {
  fr: "FR",
  be: "BE",
  lu: "LU",
  ch: "CH",
  nl: "NL",
  de: "DE",
  uk: "GB",
  ca: "CA",
  us: "US",
  es: "ES",
  it: "IT",
  pt: "PT",
  ie: "IE",
  at: "AT",
  dk: "DK",
  se: "SE",
  no: "NO",
  fi: "FI",
  pl: "PL",
  cz: "CZ",
  jp: "JP",
  sg: "SG",
  au: "AU",
  nz: "NZ",
  eu: "EU",
  gov: "US",
};

/** Country a domain belongs to from its ending (".fr" → FR, "gov.uk" → GB, ".com" → null). Pure. */
export function countryFromDomain(domain: string): string | null {
  const parts = domain.toLowerCase().split(".");
  return TLD_COUNTRY[parts[parts.length - 1]] ?? null;
}

/**
 * A former custom source ("francetravail.fr", "https://jobs.ch/…") as a trusted source draft, or null when it is just
 * a name ("Bouche-à-oreille", "LinkedIn"). Pure.
 */
export function legacySourceDraft(raw: string): { name: string; url: string; domain: string; country: string } | null {
  const s = raw.trim();
  if (!/^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(s)) return null;
  const url = normalizeSourceUrl(s);
  if (!url) return null;
  const domain = sourceDomain(url);
  return { name: domain, url, domain, country: countryFromDomain(domain) ?? INT_SCOPE };
}
