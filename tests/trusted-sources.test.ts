import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, isNotNull } from "drizzle-orm";
import { createTestDb, useTempStorage } from "./helpers/db";
import { USER, CLAUDE } from "@/server/context";
import * as s from "@/server/db/schema";
import { EXPORT_SCHEMA_VERSION } from "@/lib/constants";
import { jobsCriteriaSchema, linksWithTrusted, searchLinks } from "@/lib/discovery";
import {
  COUNTRY_CODES,
  countryLabel,
  guessNature,
  hostMatches,
  isKnownScope,
  legacySourceDraft,
  moveInList,
  normalizeSourceUrl,
  pickTrusted,
  resolveCountry,
  scopesFor,
  SOURCE_CATEGORIES,
  SOURCE_NATURES,
  sourceDomain,
  sourceForUrl,
  sourceIdentity,
  TRUSTED_HARD_LIMIT,
  TRUSTED_SOFT_LIMIT,
  trustedPromptBlock,
  type TrustedSourceLike,
} from "@/lib/trusted-sources";
import { TRUSTED_SEEDS, type TrustedSeed } from "@/lib/trusted-sources-seed";
import {
  addTrustedSource,
  forgetTrustedSourcesState,
  listTrustedSources,
  moveTrustedSource,
  prepareTrustedSources,
  proposeTrustedSource,
  removeTrustedSource,
  reorderTrustedSources,
  restoreSuggestions,
  seedTrustedSources,
  trustedOverview,
  trustedSourcesFor,
  updateTrustedSource,
} from "@/server/services/trusted-sources";
import { createSearch, listSearches, preferTrusted, runSearch, type RunDeps } from "@/server/services/discovery";
import { listProcedures, researchProcedures } from "@/server/services/procedures";
import { createMove } from "@/server/services/moves";
import { exportAll, importAll, parseExport } from "@/server/services/data-transfer";
import { handleMcpPayload } from "@/server/mcp/server";
import { MCP_INSTRUCTIONS } from "@/server/mcp/tools";

const src = (id: string, country: string, url: string, categories: string[], position: number): TrustedSourceLike => ({ id, country, name: id, url, domain: sourceDomain(url), categories, nature: "OFFICIAL", position });

let db: Awaited<ReturnType<typeof createTestDb>>["db"];
async function fresh() {
  forgetTrustedSourcesState();
  ({ db } = await createTestDb());
}

const META = { model: "claude-sonnet", provider: "claude-code", promptId: "x", promptVersion: "x", durationMs: 1, costUsd: null };

beforeAll(() => {
  useTempStorage();
});

describe("trusted sources: pure rules", () => {
  it("normalizes addresses and recognizes the same site", () => {
    expect(normalizeSourceUrl("francetravail.fr")).toBe("https://francetravail.fr/");
    expect(normalizeSourceUrl("  https://WWW.Service-Public.gouv.fr/particuliers#top ")).toBe("https://www.service-public.gouv.fr/particuliers");
    expect(normalizeSourceUrl("LinkedIn")).toBeNull();
    expect(normalizeSourceUrl("ftp://example.com")).toBeNull();
    expect(normalizeSourceUrl("https://user:pw@example.com")).toBeNull();
    expect(normalizeSourceUrl("http://192.168.1.1")).toBeNull();
    expect(sourceDomain("https://www.francetravail.fr/accueil/")).toBe("francetravail.fr");
    expect(sourceIdentity("https://www.ind.nl/en/")).toBe(sourceIdentity("http://ind.nl/en"));
    expect(hostMatches("candidat.francetravail.fr", "francetravail.fr")).toBe(true);
    expect(hostMatches("notfrancetravail.fr", "francetravail.fr")).toBe(false);
  });

  it("resolves countries typed in French or English, the EU and international", () => {
    expect(resolveCountry("fr")).toBe("FR");
    expect(resolveCountry("Belgique")).toBe("BE");
    expect(resolveCountry("Allemagne")).toBe("DE");
    expect(resolveCountry("Germany")).toBe("DE");
    expect(resolveCountry("Suède")).toBe("SE");
    expect(resolveCountry("UE")).toBe("EU");
    expect(resolveCountry("international")).toBe("INT");
    expect(resolveCountry("Atlantide")).toBeNull();
    expect(countryLabel("GB")).toBe("Royaume-Uni");
    expect(countryLabel("EU")).toBe("Union européenne");
    expect(COUNTRY_CODES).toHaveLength(249);
    expect(isKnownScope("zz")).toBe(false);
  });

  it("applies EU sources to the EU, the EEA and Switzerland, international ones everywhere", () => {
    expect(scopesFor("BE")).toEqual(["BE", "EU", "INT"]);
    expect(scopesFor("CH")).toEqual(["CH", "EU", "INT"]);
    expect(scopesFor("GB")).toEqual(["GB", "INT"]);
    expect(scopesFor("CA")).toEqual(["CA", "INT"]);
    expect(scopesFor(null)).toEqual(["INT"]);
  });

  it("picks the sources of a search in priority order, by category", () => {
    const list = [
      src("be-2", "BE", "https://www.leforem.be/", ["JOBS"], 2),
      src("be-1", "BE", "https://www.actiris.brussels/", ["JOBS", "INTERNSHIPS"], 1),
      src("be-visa", "BE", "https://dofi.ibz.be/fr", ["PROCEDURES"], 3),
      src("eu", "EU", "https://eures.europa.eu/", ["JOBS"], 1),
      src("int", "INT", "https://careers.un.org/", ["JOBS"], 1),
      src("fr", "FR", "https://www.francetravail.fr/", ["JOBS"], 1),
    ];
    expect(pickTrusted(list, { countries: ["BE"], categories: ["JOBS"] }).map((x) => x.id)).toEqual(["be-1", "be-2", "eu", "int"]);
    expect(pickTrusted(list, { countries: ["BE", "FR"], categories: ["JOBS"] }).map((x) => x.id)).toEqual(["be-1", "be-2", "eu", "fr", "int"]);
    expect(pickTrusted(list, { countries: ["BE"], categories: ["PROCEDURES"] }).map((x) => x.id)).toEqual(["be-visa"]);
    expect(pickTrusted(list, { countries: ["GB"], categories: ["JOBS"] }).map((x) => x.id)).toEqual(["int"]);
    expect(pickTrusted(list, { countries: [] }).map((x) => x.id)).toEqual(["int"]);
  });

  it("finds which source a result comes from (longest address wins)", () => {
    const list = [src("ircc", "CA", "https://www.canada.ca/fr/immigration-refugies-citoyennete.html", ["PROCEDURES"], 1), src("eic", "CA", "https://www.canada.ca/fr/immigration-refugies-citoyennete/services/travailler-canada/eic.html", ["PROCEDURES"], 2), src("ft", "FR", "https://www.francetravail.fr/", ["JOBS"], 1)];
    expect(sourceForUrl(list, "https://candidat.francetravail.fr/offres/recherche/detail/123")?.id).toBe("ft");
    expect(sourceForUrl(list, "https://www.canada.ca/fr/immigration-refugies-citoyennete/services/travailler-canada/eic/devenir-candidat.html")?.id).toBe("eic");
    expect(sourceForUrl(list, "https://www.canada.ca/fr/agence-revenu.html")?.id).toBe("ircc");
    expect(sourceForUrl(list, "https://example.com/")).toBeNull();
    expect(sourceForUrl(list, "not a url")).toBeNull();
  });

  it("moves an item in a list (drag and drop, arrows)", () => {
    expect(moveInList(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
    expect(moveInList(["a", "b", "c"], "a", 1)).toEqual(["b", "a", "c"]);
    expect(moveInList(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
    expect(moveInList(["a", "b", "c"], "z", 0)).toEqual(["a", "b", "c"]);
  });

  it("deduces the nature of government sites and reads the former flat list", () => {
    expect(guessNature("www.service-public.gouv.fr")).toBe("OFFICIAL");
    expect(guessNature("gov.uk")).toBe("OFFICIAL");
    expect(guessNature("sem.admin.ch")).toBe("OFFICIAL");
    expect(guessNature("guichetemplois.gc.ca")).toBe("OFFICIAL");
    expect(guessNature("welcometothejungle.com")).toBeNull();
    expect(legacySourceDraft("francetravail.fr")).toEqual({ name: "francetravail.fr", url: "https://francetravail.fr/", domain: "francetravail.fr", country: "FR" });
    expect(legacySourceDraft("https://www.jobs.ch/fr/")?.country).toBe("CH");
    expect(legacySourceDraft("https://remoteok.com")?.country).toBe("INT");
    expect(legacySourceDraft("LinkedIn")).toBeNull();
    expect(legacySourceDraft("Bouche-à-oreille")).toBeNull();
  });

  it("tells the agents to read the trusted sources first, in order", () => {
    const block = trustedPromptBlock([src("a", "BE", "https://www.actiris.brussels/fr/", ["JOBS"], 1), src("b", "EU", "https://eures.europa.eu/", ["JOBS"], 1)], "job searches")!;
    expect(block).toMatch(/FIRST/);
    expect(block.indexOf("actiris.brussels")).toBeLessThan(block.indexOf("eures.europa.eu"));
    expect(trustedPromptBlock([], "x")).toBeNull();
  });

  it("lists trusted sources first in the pre-filled links, without listing a site twice", () => {
    const input = { keywords: ["data"], location: "Paris", country: "FR" };
    const links = linksWithTrusted(searchLinks("JOBS", input), [src("ft", "FR", "https://www.francetravail.fr/", ["JOBS"], 1), src("mv", "FR", "https://mon-vie-via.businessfrance.fr/", ["JOBS"], 2)], input);
    expect(links[0]).toMatchObject({ key: "trusted:ft", trusted: true, url: "https://candidat.francetravail.fr/offres/recherche?motsCles=data" });
    expect(links[1]).toMatchObject({ key: "trusted:mv", trusted: true });
    expect(links[1].url).toContain(encodeURIComponent("site:mon-vie-via.businessfrance.fr"));
    expect(links.filter((l) => l.key === "francetravail")).toHaveLength(0);
    expect(links.some((l) => l.key === "linkedin" && !l.trusted)).toBe(true);
  });

  it("ships a small, clean starter set: 3 to 7 per country, https, valid values", () => {
    const keys = TRUSTED_SEEDS.map((x) => x.key);
    expect(new Set(keys).size).toBe(keys.length);
    const perCountry = new Map<string, number>();
    for (const seed of TRUSTED_SEEDS) {
      perCountry.set(seed.country, (perCountry.get(seed.country) ?? 0) + 1);
      expect(isKnownScope(seed.country)).toBe(true);
      expect(seed.url).toMatch(/^https:\/\//);
      expect(normalizeSourceUrl(seed.url)).toBe(seed.url);
      expect(seed.categories.length).toBeGreaterThan(0);
      expect(seed.categories.every((c) => (SOURCE_CATEGORIES as readonly string[]).includes(c))).toBe(true);
      expect((SOURCE_NATURES as readonly string[]).includes(seed.nature)).toBe(true);
      expect(seed.key.startsWith(`${seed.country}:`)).toBe(true);
    }
    for (const c of ["FR", "BE", "LU", "CH", "NL", "DE", "GB", "CA", "US"]) {
      expect(perCountry.get(c)).toBeGreaterThanOrEqual(3);
      expect(perCountry.get(c)).toBeLessThanOrEqual(7);
    }
  });
});

describe("trusted sources: seed and former list", () => {
  beforeEach(fresh);

  it("seeds once, and never re-adds a suggestion the user removed", async () => {
    const first = await prepareTrustedSources();
    expect(first.seeded).toBe(TRUSTED_SEEDS.length);
    expect(await prepareTrustedSources()).toEqual({ seeded: 0, migrated: 0 });
    expect(await seedTrustedSources()).toBe(0); // even when forced
    const fr = await listTrustedSources({ country: "FR" });
    expect(fr.map((x) => x.name)).toEqual(TRUSTED_SEEDS.filter((x) => x.country === "FR").map((x) => x.name));
    expect(fr.every((x) => x.origin === "SEED")).toBe(true);

    await removeTrustedSource(fr[0].id, USER);
    expect(await seedTrustedSources()).toBe(0);
    expect((await listTrustedSources({ country: "FR" })).some((x) => x.id === fr[0].id)).toBe(false);
    const groups = await trustedOverview();
    expect(groups.find((g) => g.code === "FR")?.removedSuggestions).toBe(1);

    // A later version of the starter set: only the new entry is added, after the user's sources.
    await addTrustedSource({ country: "FR", name: "APEC", url: "apec.fr", categories: ["JOBS"], nature: "RECOGNIZED" }, USER);
    const extra: TrustedSeed = { key: "FR:test-new", country: "FR", name: "Nouveau", url: "https://www.example.gouv.fr/", categories: ["JOBS"], nature: "OFFICIAL", note: "Test" };
    expect(await seedTrustedSources(db as never, [...TRUSTED_SEEDS, extra])).toBe(1);
    const after = await listTrustedSources({ country: "FR" });
    expect(after.at(-1)?.name).toBe("Nouveau");
    expect(after.at(-2)?.name).toBe("APEC");

    // The user can put removed suggestions back.
    expect(await restoreSuggestions("FR", USER)).toBe(1);
    expect((await listTrustedSources({ country: "FR" })).some((x) => x.id === fr[0].id)).toBe(true);
  });

  it("turns the addresses of the former customSources setting into sources, and keeps the setting", async () => {
    const value = ["francetravail.fr", "LinkedIn", "https://www.jobs.ch/fr/", "Cooptation"];
    await db.insert(s.settings).values({ key: "customSources", value });
    const r = await prepareTrustedSources();
    expect(r.migrated).toBe(1); // francetravail.fr is already a suggestion for France
    const ch = await listTrustedSources({ country: "CH" });
    expect(ch.find((x) => x.domain === "jobs.ch")).toMatchObject({ origin: "USER", categories: ["JOBS"], note: "Repris de ton ancienne liste de sources." });
    const [row] = await db.select().from(s.settings).where(eq(s.settings.key, "customSources"));
    expect(row.value).toEqual(value);
    expect((await prepareTrustedSources()).migrated).toBe(0);
  });
});

describe("trusted sources: changes", () => {
  beforeEach(fresh);

  it("adds, edits, reorders and removes the user's sources", async () => {
    const a = (await addTrustedSource({ country: "SE", name: "Arbetsförmedlingen", url: "arbetsformedlingen.se", categories: ["JOBS"], nature: "OFFICIAL" }, USER)).source;
    const b = (await addTrustedSource({ country: "se", name: "Migrationsverket", url: "https://www.migrationsverket.se/", categories: ["PROCEDURES"], nature: "OFFICIAL" }, USER)).source;
    const c = (await addTrustedSource({ country: "SE", name: "Study in Sweden", url: "https://studyinsweden.se", categories: ["STUDIES"] }, USER)).source;
    expect([a.position, b.position, c.position]).toEqual([1, 2, 3]);
    expect(a.origin).toBe("USER");
    expect(c.nature).toBe("OTHER");

    const twice = await addTrustedSource({ country: "SE", name: "Doublon", url: "https://www.arbetsformedlingen.se", categories: ["JOBS"] }, USER);
    expect(twice).toMatchObject({ created: false });
    await expect(addTrustedSource({ country: "SE", name: "x", url: "pas une adresse", categories: ["JOBS"] }, USER)).rejects.toThrow(/site web/);
    await expect(addTrustedSource({ country: "SE", name: "x", url: "x.se", categories: [] }, USER)).rejects.toThrow();
    await expect(addTrustedSource({ country: "ZZ", name: "x", url: "x.se", categories: ["JOBS"] }, USER)).rejects.toThrow();

    await reorderTrustedSources("SE", [c.id, a.id, b.id], USER);
    expect((await listTrustedSources({ country: "SE" })).map((x) => x.name)).toEqual(["Study in Sweden", "Arbetsförmedlingen", "Migrationsverket"]);
    await moveTrustedSource(b.id, -1, USER);
    expect((await listTrustedSources({ country: "SE" })).map((x) => x.name)).toEqual(["Study in Sweden", "Migrationsverket", "Arbetsförmedlingen"]);

    const edited = await updateTrustedSource(c.id, { url: "https://studyinsweden.se/apply", note: "Candidatures", categories: ["STUDIES", "STUDIES"] }, USER);
    expect(edited).toMatchObject({ domain: "studyinsweden.se", note: "Candidatures", categories: ["STUDIES"] });
    await expect(updateTrustedSource(c.id, { url: "arbetsformedlingen.se" }, USER)).rejects.toThrow(/déjà/);
    const moved = await updateTrustedSource(c.id, { country: "NO" }, USER);
    expect(moved.country).toBe("NO");

    await removeTrustedSource(a.id, USER);
    expect((await listTrustedSources({ country: "SE" })).map((x) => x.name)).toEqual(["Migrationsverket"]);
    // Added again by hand: the removed row comes back.
    const back = await addTrustedSource({ country: "SE", name: "Arbetsförmedlingen", url: "arbetsformedlingen.se", categories: ["JOBS"] }, USER);
    expect(back).toMatchObject({ created: true, restored: true });
    expect(back.source.id).toBe(a.id);
  });

  it("keeps lists small: a calm soft limit for the user, a firm one for the assistant", async () => {
    for (let i = 1; i <= TRUSTED_SOFT_LIMIT; i++) {
      const r = await addTrustedSource({ country: "IT", name: `Site ${i}`, url: `https://site${i}.it/`, categories: ["JOBS"] }, USER);
      expect(r.overSoftLimit).toBe(false);
    }
    await expect(proposeTrustedSource({ name: "Encore", url: "https://encore.it/", country: "Italie", categories: ["JOBS"], nature: "OFFICIAL", justification: "Site officiel de l'emploi." }, CLAUDE)).rejects.toThrow(/déjà 12 sources/);
    const over = await addTrustedSource({ country: "IT", name: "Treizième", url: "https://site13.it/", categories: ["JOBS"] }, USER);
    expect(over).toMatchObject({ created: true, overSoftLimit: true });
    for (let i = 14; i <= TRUSTED_HARD_LIMIT; i++) await addTrustedSource({ country: "IT", name: `Site ${i}`, url: `https://site${i}.it/`, categories: ["JOBS"] }, USER);
    await expect(addTrustedSource({ country: "IT", name: "Trop", url: "https://trop.it/", categories: ["JOBS"] }, USER)).rejects.toThrow(/Retire/);
  });

  it("lets the assistant propose a few official sites, marked as its own, never one the user removed", async () => {
    const r = await proposeTrustedSource({ name: "Migrationsverket", url: "https://www.migrationsverket.se/", country: "Suède", categories: ["PROCEDURES"], nature: "OFFICIAL", justification: "Agence suédoise des migrations (site officiel)." }, CLAUDE);
    expect(r.source).toMatchObject({ country: "SE", origin: "ASSISTANT", note: "Agence suédoise des migrations (site officiel)." });
    expect((await proposeTrustedSource({ name: "Migrationsverket", url: "https://migrationsverket.se", country: "SE", categories: ["PROCEDURES"], nature: "OFFICIAL", justification: "Agence officielle." }, CLAUDE)).created).toBe(false);
    await removeTrustedSource(r.source.id, USER);
    await expect(proposeTrustedSource({ name: "Migrationsverket", url: "https://www.migrationsverket.se/", country: "SE", categories: ["PROCEDURES"], nature: "OFFICIAL", justification: "Agence officielle." }, CLAUDE)).rejects.toThrow(/retiré/);
    await expect(proposeTrustedSource({ name: "Http", url: "http://example.se", country: "SE", categories: ["JOBS"], nature: "OFFICIAL", justification: "Pas en https." }, CLAUDE)).rejects.toThrow();
    for (let i = 1; i <= 4; i++) await proposeTrustedSource({ name: `Officiel ${i}`, url: `https://officiel${i}.gov.pl/`, country: "PL", categories: ["JOBS"], nature: "OFFICIAL", justification: "Portail public." }, CLAUDE);
    await expect(proposeTrustedSource({ name: "Sixième", url: "https://six.gov.pl/", country: "PL", categories: ["JOBS"], nature: "OFFICIAL", justification: "Portail public." }, CLAUDE)).rejects.toThrow(/aujourd'hui/);
  });

  it("filters by country and category, with the EU and international ones after", async () => {
    await addTrustedSource({ country: "INT", name: "ONU Carrières", url: "https://careers.un.org/", categories: ["JOBS"], nature: "RECOGNIZED" }, USER);
    const be = await trustedSourcesFor({ countries: ["BE"], categories: ["JOBS"] });
    expect(be.map((x) => x.country)).toEqual(["BE", "BE", "BE", "EU", "EU", "INT"]);
    expect(be[0].name).toBe("Actiris");
    const gb = await trustedSourcesFor({ countries: ["GB"], categories: ["PROCEDURES"] });
    expect(gb.map((x) => x.name)).toEqual(["GOV.UK : visas et immigration"]);
    const studies = await listTrustedSources({ category: "STUDIES" });
    expect(studies.every((x) => x.categories.includes("STUDIES"))).toBe(true);
    expect(studies.some((x) => x.name === "Mon Master")).toBe(true);
  });
});

describe("trusted sources: MCP tools", () => {
  beforeAll(fresh);

  type Call = { result: { isError: boolean; structuredContent: Record<string, unknown>; content: { text: string }[] } };
  const call = async (name: string, args: Record<string, unknown>) => (await handleMcpPayload({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })) as Call;

  it("lists the new tools with object schemas and tells Claude to look there first", async () => {
    const list = (await handleMcpPayload({ jsonrpc: "2.0", id: 2, method: "tools/list" })) as { result: { tools: { name: string; inputSchema: { type: string; properties: Record<string, unknown>; required?: string[] }; annotations: { readOnlyHint: boolean } }[] } };
    const trusted = list.result.tools.find((t) => t.name === "trusted_sources")!;
    const add = list.result.tools.find((t) => t.name === "source_add")!;
    expect(trusted.annotations.readOnlyHint).toBe(true);
    expect(Object.keys(trusted.inputSchema.properties).sort()).toEqual(["category", "country"]);
    expect(add.annotations.readOnlyHint).toBe(false);
    expect(add.inputSchema.required?.sort()).toEqual(["categories", "country", "justification", "name", "nature", "url"]);
    expect(list.result.tools.find((t) => t.name === "list_sources")!.inputSchema.properties).toHaveProperty("country");
    expect(MCP_INSTRUCTIONS).toMatch(/trusted_sources/);
    expect(MCP_INSTRUCTIONS).toMatch(/source_add/);
  });

  it("reads them by country and category, and adds one marked as the assistant's", async () => {
    const be = await call("trusted_sources", { country: "Belgique", category: "JOBS" });
    expect(be.result.isError).toBe(false);
    const sources = be.result.structuredContent.sources as { name: string; country: string; origin: string; url: string }[];
    expect(be.result.structuredContent).toMatchObject({ country: "BE", countryName: "Belgique", softLimitPerCountry: TRUSTED_SOFT_LIMIT });
    expect(sources[0]).toMatchObject({ name: "Actiris", country: "BE", origin: "SEED" });
    expect(sources.some((x) => x.country === "EU")).toBe(true);
    expect((await call("trusted_sources", { country: "Atlantide" })).result.isError).toBe(true);

    const added = await call("source_add", { name: "Arbetsförmedlingen", url: "https://arbetsformedlingen.se/", country: "SE", categories: ["JOBS"], nature: "OFFICIAL", justification: "Le service public de l'emploi suédois." });
    expect(added.result.isError).toBe(false);
    expect(added.result.structuredContent).toMatchObject({ created: true, alreadyThere: false, country: "SE", origin: "ASSISTANT" });
    expect(String(added.result.structuredContent.url)).toMatch(/\/sources\?country=SE$/);
    const [row] = await db.select().from(s.trustedSources).where(eq(s.trustedSources.domain, "arbetsformedlingen.se"));
    expect(row.origin).toBe("ASSISTANT");
    const bad = await call("source_add", { name: "x", url: "http://x.se", country: "SE", categories: ["JOBS"], nature: "OFFICIAL", justification: "Pas en https." });
    expect(bad.result.isError).toBe(true);

    const listed = await call("list_sources", { domain: "JOBS", country: "SE" });
    expect((listed.result.structuredContent.trusted as { name: string }[]).map((x) => x.name)).toContain("Arbetsförmedlingen");
    expect(listed.result.structuredContent).toHaveProperty("sources");
    expect(listed.result.structuredContent).toHaveProperty("searches");
  });
});

describe("trusted sources: export and import", () => {
  beforeEach(fresh);

  it("round-trips through the full export, removed suggestions included", async () => {
    const [first] = await listTrustedSources({ country: "FR" });
    await removeTrustedSource(first.id, USER);
    await addTrustedSource({ country: "SE", name: "Arbetsförmedlingen", url: "arbetsformedlingen.se", categories: ["JOBS"] }, USER);
    const file = await exportAll();
    expect(file.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    expect(EXPORT_SCHEMA_VERSION).toBeGreaterThanOrEqual(7);
    expect(file.counts.trustedSources).toBe(TRUSTED_SEEDS.length + 1);

    await fresh();
    await importAll(JSON.parse(JSON.stringify(file)), "replace", USER);
    const fr = await listTrustedSources({ country: "FR" });
    expect(fr.some((x) => x.id === first.id)).toBe(false); // still removed, not re-seeded
    expect((await listTrustedSources({ country: "SE" }))[0].name).toBe("Arbetsförmedlingen");
    expect(await db.select().from(s.trustedSources).where(isNotNull(s.trustedSources.deletedAt))).toHaveLength(1);
  });

  it("restores older files (v6) without touching the current trusted sources", async () => {
    await addTrustedSource({ country: "SE", name: "Arbetsförmedlingen", url: "arbetsformedlingen.se", categories: ["JOBS"] }, USER);
    const file = await exportAll();
    const v6 = JSON.parse(JSON.stringify({ ...file, schemaVersion: 6, data: { ...file.data, trustedSources: undefined } }));
    expect(parseExport(JSON.parse(JSON.stringify(v6))).schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    await importAll(v6, "replace", USER);
    expect((await listTrustedSources({ country: "SE" })).map((x) => x.name)).toEqual(["Arbetsförmedlingen"]);
    expect((await listTrustedSources()).length).toBe(TRUSTED_SEEDS.length + 1);
  });
});

describe("trusted sources: searches and procedures read them first", () => {
  beforeAll(fresh);

  it("puts results from trusted sources first and names them (pure)", () => {
    const trusted = [src("ft", "FR", "https://www.francetravail.fr/", ["JOBS"], 1)];
    const { results, counts } = preferTrusted(
      [
        { url: "https://www.welcometothejungle.com/fr/jobs/1", source: "WTTJ" },
        { url: "https://candidat.francetravail.fr/offres/recherche/detail/1", source: "Claude" },
      ],
      trusted,
    );
    expect(results.map((r) => r.source)).toEqual(["ft", "WTTJ"]);
    expect(results[0].trustedId).toBe("ft");
    expect(counts.get("ft")).toBe(1);
  });

  it("job search: trusted sources in the agent prompt, their results first and attributed, links first", async () => {
    const criteria = jobsCriteriaSchema.parse({ keywords: ["data analyst"], countries: ["BE"] });
    const search = await createSearch({ domain: "JOBS", name: "Data Bruxelles", criteria, sources: ["claude-jobs"], useAgent: true }, USER);
    let prompt = "";
    const posting = (url: string, title: string, company: string, source: string) => ({ url, title, company, location: "Bruxelles", remote: false, postedAt: "2026-11-25", contractType: "CDI", salaryText: null, summary: "Analyse de données.", source });
    const deps: RunDeps = {
      fetchJson: async () => {
        throw new Error("offline");
      },
      env: () => undefined,
      today: "2026-11-28",
      agent: (async (req: { prompt: string }) => {
        prompt = req.prompt;
        return {
          data: {
            results: [posting("https://www.welcometothejungle.com/fr/companies/x/jobs/data", "Data Analyst", "Beta", "Welcome to the Jungle"), posting("https://www.actiris.brussels/fr/citoyens/offre-d-emploi/123/", "Data Analyst junior", "Gamma", "web"), posting("https://eures.europa.eu/jobs/9", "Data Analyst", "Beta", "EURES")],
            blocked: [],
            suggestions: [],
            report: "3 offres.",
          },
          meta: META,
        };
      }) as never,
    };
    const run = await runSearch(search.id, USER, { deps });
    expect(run.status).toBe("DONE");
    // The prompt lists Belgian sources, then the EU ones, in priority order, before the general web.
    expect(prompt).toMatch(/TRUSTED SOURCES/);
    const order = ["actiris.brussels", "leforem.be", "vdab.be", "eures.europa.eu"].map((d) => prompt.indexOf(d));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(prompt).not.toMatch(/francetravail/);
    // Trusted results come first; the EURES posting wins over the same one on Welcome to the Jungle.
    expect(run.sources.filter((x) => x.trusted).map((x) => [x.name, x.found])).toEqual([
      ["Actiris", 1],
      ["EURES", 1],
    ]);
    expect(run.resultsNew).toBe(2);
    const items = await db.select().from(s.inboxItems).where(eq(s.inboxItems.sourceType, "API"));
    const byUrl = new Map(items.map((i) => [i.sourceUrl, i]));
    expect(byUrl.get("https://www.actiris.brussels/fr/citoyens/offre-d-emploi/123/")?.rawText).toMatch(/sur Actiris, une de tes sources fiables/);
    expect(byUrl.has("https://eures.europa.eu/jobs/9")).toBe(true);
    expect(byUrl.has("https://www.welcometothejungle.com/fr/companies/x/jobs/data")).toBe(false);

    const [view] = (await listSearches()).filter((x) => x.id === search.id);
    expect(view.links[0]).toMatchObject({ trusted: true, name: "Actiris" });
  });

  it("procedure research: trusted sources of the destination, the EU and France in the prompt, sources named after them", async () => {
    const move = await createMove({ title: "Stage · Bruxelles", city: "Bruxelles", country: "Belgique", arrivalDate: "2027-01-04" }, USER);
    let prompt = "";
    const r = await researchProcedures(move.id, USER, {
      agent: (async (req: { prompt: string }) => {
        prompt = req.prompt;
        return {
          data: {
            country: "Belgique",
            procedures: [
              {
                key: "registration",
                title: "Inscription à la commune",
                category: "RESIDENCE",
                summary: "S'inscrire dans les 8 jours.",
                appliesIf: null,
                when: 8,
                officialUrl: "https://dofi.ibz.be/fr/themes/ressortissants-ue/sejour",
                sources: [
                  { label: "Blog expat", url: "https://expat-blog.example/belgique" },
                  { label: "dofi.ibz.be", url: "https://dofi.ibz.be/fr/themes/ressortissants-ue/sejour" },
                ],
                steps: [],
              },
            ],
            caveats: [],
          },
          meta: META,
        };
      }) as never,
    });
    expect(prompt.indexOf("belgium.be")).toBeGreaterThan(0);
    expect(prompt.indexOf("dofi.ibz.be")).toBeLessThan(prompt.indexOf("europa.eu/youreurope"));
    expect(prompt.indexOf("europa.eu/youreurope")).toBeLessThan(prompt.indexOf("service-public.gouv.fr"));
    expect(r).toMatchObject({ added: 1, trustedUsed: ["Office des Étrangers"] });
    const [p] = await listProcedures(move.id);
    expect(p.sources[0]).toEqual({ label: "Office des Étrangers", url: "https://dofi.ibz.be/fr/themes/ressortissants-ue/sejour" });
    expect(p.sources[1].label).toBe("Blog expat");
  });
});
