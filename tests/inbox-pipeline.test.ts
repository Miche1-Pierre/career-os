import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, useTempStorage } from "./helpers/db";
import { USER } from "@/server/context";
import * as s from "@/server/db/schema";
import { captureAnalysisLenientSchema, captureAnalysisStrictSchema, captureAnalysisSubmitSchema, type CaptureAnalysis } from "@/lib/capture-schema";
import { contactDraftsFromCapture, draftFromCapture, listingDraftFromCapture, organizationDraftFromCapture } from "@/lib/capture-mapping";
import { toStructuredOutputSchema } from "@/server/ai/json-schema";
import { verifyCaptureAnalysis } from "@/server/ai/verify";
import { capturePrompt, captureSystemPrompt } from "@/server/ai/prompts";
import { withScheme } from "@/lib/text";
import { levelToWarn, parseWarned, recordWarning, type WarnedEntry } from "@/lib/usage-warnings";
import { pipelineStates } from "@/components/inbox/pipeline-steps";
import { convertToContacts, convertToListing, convertToNote, convertToOrganization, convertedTarget, createCapture, getInboxItem, submitAnalysis, storedResult } from "@/server/services/inbox";
import { createMove } from "@/server/services/moves";
import { createOrganization } from "@/server/services/organizations";
import { createOpportunity, getOpportunity } from "@/server/services/opportunities";

const LISTING = `Chambre meublée en colocation - Ixelles, Bruxelles
Belle chambre de 14 m² dans une maison partagée de 5 personnes.
Loyer : 620 € par mois + 80 € de charges (eau, électricité, Wi-Fi).
Garantie locative : 2 mois de loyer.
Disponible à partir du 1er février 2027. Durée minimum : 6 mois.
Contact : Sophie Lambert - sophie.lambert@example.be - +32 470 12 34 56`;

/** A v2 analysis of LISTING, as a model would return it (some values deliberately off). */
function housingAnalysis(overrides: Partial<NonNullable<CaptureAnalysis["housing"]>> = {}): CaptureAnalysis {
  const empty = captureAnalysisLenientSchema.parse({ kind: "HOUSING", housing: {} }) as CaptureAnalysis;
  return {
    ...empty,
    kind: "HOUSING",
    kindConfidence: "HIGH",
    title: "Chambre en colocation · Ixelles",
    housing: {
      ...empty.housing!,
      title: "Chambre en colocation · Ixelles",
      type: "ROOM_FLATSHARE",
      furnished: "YES",
      city: "Bruxelles",
      country: "Belgique",
      currency: "eur",
      rent: 620.4,
      charges: 80,
      chargesInclude: ["eau", "électricité", "Wi-Fi"],
      deposit: 1240,
      depositText: "2 mois de loyer",
      availableFrom: "01/02/2027",
      minLeaseMonths: 6,
      roomSizeM2: 14,
      housemates: 5,
      manager: "Sophie Lambert",
      contactEmail: "not an email",
      contactPhone: "+32 470 12 34 56",
      matchedMoveId: "4b1d7a52-6b0a-4c4c-9a0e-000000000000",
      ...overrides,
    },
    fieldSources: [
      { field: "housing.rent", source: "EXTRACTED", confidence: "HIGH", evidence: "Loyer : 620 € par mois" },
      { field: "housing.deposit", source: "EXTRACTED", confidence: "MEDIUM", evidence: "Garantie de 1240 €" },
      { field: "housing.title", source: "EXTRACTED", confidence: "HIGH", evidence: "Chambre en colocation" },
    ],
    tips: ["Demander ce que couvre la garantie.", "Demander ce que couvre la garantie.", "  "],
  };
}

describe("capture analysis v2 (housing, contacts, companies, tips)", () => {
  it("keeps older analyses readable and lets outside clients leave the new parts out", () => {
    const v1 = captureAnalysisLenientSchema.parse({ kind: "JOB_POSTING", opportunity: { type: "JOB", title: "Dev" } });
    expect(v1.housing).toBeNull();
    expect(v1.organization).toBeNull();
    expect(v1.tips).toEqual([]);
    const { housing: _h, organization: _o, tips: _t, ...withoutV2 } = captureAnalysisLenientSchema.parse({ kind: "NOTE" }) as CaptureAnalysis;
    void [_h, _o, _t];
    expect(captureAnalysisSubmitSchema.safeParse(withoutV2).success).toBe(true);
    expect(captureAnalysisStrictSchema.safeParse(withoutV2).success).toBe(false);
    const schema = JSON.stringify(toStructuredOutputSchema(captureAnalysisStrictSchema));
    expect(schema).toContain('"housing"');
    expect(schema).toContain('"matchedMoveId"');
    expect(schema).not.toMatch(/"(minLength|maxLength|minimum|maximum|pattern)"/);
  });

  it("describes the new kinds and lists the moves a listing can be filed into", () => {
    expect(captureSystemPrompt("fr")).toContain("HOUSING");
    expect(captureSystemPrompt("fr")).toContain("tips");
    const prompt = capturePrompt({ today: "2026-11-29", timezone: "Europe/Paris", sourceType: "PASTE", sourceUrl: null, fileName: null, pageTitle: null, jsonLdHints: null, existingTags: [], stageKeys: { JOB: [], EDUCATION: [] }, candidates: [], moves: [{ id: "m1", title: "Stage Bruxelles", city: "Bruxelles", country: "Belgique" }], content: LISTING, truncated: false });
    expect(prompt).toContain("id=m1 | Stage Bruxelles | Bruxelles, Belgique");
  });

  it("cleans the housing part and checks its quotes against the source", () => {
    const moveId = "11111111-1111-4111-8111-111111111111";
    const result = verifyCaptureAnalysis(housingAnalysis({ matchedMoveId: moveId }), { sourceText: LISTING, timeZone: "Europe/Paris", moveIds: [moveId] });
    expect(result.housing).toMatchObject({ rent: 620, currency: "EUR", availableFrom: "2027-02-01", contactEmail: null, matchedMoveId: moveId });
    const byField = Object.fromEntries(result.fieldSources.map((f) => [f.field, f]));
    expect(byField["housing.rent"]).toMatchObject({ source: "EXTRACTED", verified: true });
    // "1240" is not in the listing (it says "2 mois de loyer"): an extracted value that cannot be found becomes inferred.
    expect(byField["housing.deposit"]).toMatchObject({ source: "INFERRED", verified: false });
    // Written by the assistant: never checked against the source.
    expect(byField["housing.title"]).toBeUndefined();
    // Filled without provenance: classified from the source.
    expect(byField["housing.roomSizeM2"]).toMatchObject({ source: "EXTRACTED", verified: true });
    expect(byField["housing.contactEmail"]).toBeUndefined(); // dropped (invalid)
    expect(result.tips).toEqual(["Demander ce que couvre la garantie."]);
    expect(result.version).toBe("capture_analysis_v2");
  });

  it("only keeps a move the user has", () => {
    const result = verifyCaptureAnalysis(housingAnalysis(), { sourceText: LISTING, timeZone: "Europe/Paris", moveIds: [] });
    expect(result.housing?.matchedMoveId).toBeNull();
  });

  it("turns the housing part into a listing draft with its provenance", () => {
    const result = verifyCaptureAnalysis(housingAnalysis(), { sourceText: LISTING, timeZone: "Europe/Paris", sourceUrl: "https://example.be/annonce/42" });
    const draft = listingDraftFromCapture(result, { id: "cap", title: "Capture", sourceUrl: "https://example.be/annonce/42" })!;
    expect(draft.listing).toMatchObject({ title: "Chambre en colocation · Ixelles", url: "https://example.be/annonce/42", rent: 620, charges: 80, furnished: "YES", availableFrom: "2027-02-01" });
    expect(draft.listing.contacts).toEqual({ manager: "Sophie Lambert", phone: "+32 470 12 34 56" });
    expect(draft.provenance.rent).toMatchObject({ source: "EXTRACTED", verified: true, captureId: "cap" });
    expect(draft.provenance.contacts).toBeDefined();
    expect(draft.unverified).toContain("deposit");
    expect(draft.city).toBe("Bruxelles");
    expect(listingDraftFromCapture({ ...result, housing: null }, { id: "cap", title: null, sourceUrl: null })).toBeNull();
    // The housing provenance never leaks into an opportunity draft.
    const opp = draftFromCapture({ ...result, opportunity: captureAnalysisLenientSchema.parse({ opportunity: { type: "JOB", title: "Dev" } }).opportunity }, { id: "cap", sourceUrl: null, rawText: LISTING });
    expect(Object.keys(opp!.provenance).some((k) => k.startsWith("housing"))).toBe(false);
  });

  it("prepares companies, schools and contacts, with or without an analysis", () => {
    expect(organizationDraftFromCapture(null, { sourceUrl: "https://www.univ-lyon1.fr/master" }).kind).toBe("INSTITUTION");
    expect(organizationDraftFromCapture(null, { sourceUrl: null })).toMatchObject({ kind: "COMPANY", name: "" });
    const analysed = captureAnalysisLenientSchema.parse({ kind: "ORGANIZATION", organization: { kind: "COMPANY", name: " Alan ", website: "alan.com", city: "Paris" } }) as CaptureAnalysis;
    expect(organizationDraftFromCapture({ ...analysed, fieldSources: [], version: "v2" }, { sourceUrl: null })).toMatchObject({ name: "Alan", website: null, city: "Paris" });

    const email = captureAnalysisLenientSchema.parse({ kind: "EMAIL", communication: { senderName: "Marc Weber", senderEmail: "marc@roche.example", senderRole: "Talent", organizationName: "Roche" } }) as CaptureAnalysis;
    expect(contactDraftsFromCapture({ ...email, fieldSources: [], version: "v2" })).toEqual([{ fullName: "Marc Weber", role: "Talent", organizationName: "Roche", email: "marc@roche.example", phone: null, linkedinUrl: null, relationship: null }]);
    const card = captureAnalysisLenientSchema.parse({ kind: "CONTACT", contacts: [{ fullName: "Claire Dubois", organizationName: "Doctolib", relationship: "RECRUITER", linkedinUrl: "linkedin.com/in/x" }, { fullName: " " }] }) as CaptureAnalysis;
    expect(contactDraftsFromCapture({ ...card, fieldSources: [], version: "v2" })).toEqual([expect.objectContaining({ fullName: "Claire Dubois", organizationName: "Doctolib", relationship: "RECRUITER", linkedinUrl: null })]);
  });

  it("completes web addresses typed without their beginning", () => {
    expect(withScheme("alan.com")).toBe("https://alan.com");
    expect(withScheme(" www.linkedin.com/in/claire ")).toBe("https://www.linkedin.com/in/claire");
    expect(withScheme("http://a.b")).toBe("http://a.b");
    expect(withScheme("pas une adresse")).toBe("pas une adresse");
    expect(withScheme("")).toBeNull();
  });
});

describe("pipeline steps (Importé → Analysé → À vérifier → Rangé)", () => {
  it("says where an item stands", () => {
    expect(pipelineStates("NEW", false)).toEqual({ imported: "done", analyzed: "skipped", review: "current", filed: "todo" });
    expect(pipelineStates("PROCESSING", false)).toMatchObject({ analyzed: "running", review: "todo" });
    expect(pipelineStates("READY", true)).toMatchObject({ analyzed: "done", review: "current" });
    expect(pipelineStates("FAILED", false)).toMatchObject({ analyzed: "failed", review: "current" });
    expect(pipelineStates("CONVERTED", true)).toEqual({ imported: "done", analyzed: "done", review: "done", filed: "done" });
  });
});

describe("Claude usage warnings", () => {
  const H = 3_600_000;
  const now = Date.parse("2026-11-29T10:00:00Z");
  const reset = now + 2 * H;

  it("warns once per threshold and per window, even when the reset time drifts by seconds", () => {
    let entries: WarnedEntry[] = [];
    expect(levelToWarn(entries, "5h", 50, reset, now)).toBeNull();
    expect(levelToWarn(entries, "5h", 82, reset, now)).toBe(80);
    entries = recordWarning(entries, { window: "5h", level: 80, resetsAt: reset, at: now }, now);
    expect(levelToWarn(entries, "5h", 85, reset + 7_000, now + 120_000)).toBeNull();
    expect(levelToWarn(entries, "5h", 100, reset - 3_000, now + 240_000)).toBe(95);
    entries = recordWarning(entries, { window: "5h", level: 95, resetsAt: reset, at: now }, now);
    expect(levelToWarn(entries, "5h", 100, reset + 12_000, now + 600_000)).toBeNull();
    // The week is another window; the next 5-hour window warns again.
    expect(levelToWarn(entries, "7d", 81, now + 72 * H, now)).toBe(80);
    expect(levelToWarn(entries, "5h", 96, reset + 5 * H, reset + H)).toBe(95);
  });

  it("forgets finished windows and survives a missing reset time or garbage in storage", () => {
    const old: WarnedEntry = { window: "5h", level: 95, resetsAt: now - H, at: now - 3 * H };
    expect(recordWarning([old], { window: "7d", level: 80, resetsAt: null, at: now }, now)).toEqual([{ window: "7d", level: 80, resetsAt: null, at: now }]);
    const noReset = [{ window: "7d", level: 80, resetsAt: null, at: now } as WarnedEntry];
    expect(levelToWarn(noReset, "7d", 85, null, now + H)).toBeNull();
    expect(levelToWarn(noReset, "7d", 85, null, now + 8 * 24 * H)).toBe(80);
    expect(parseWarned("not json")).toEqual([]);
    expect(parseWarned(JSON.stringify([{ window: "5h", level: 80, resetsAt: 1, at: 2 }, { window: "1h", level: 80, at: 2 }]))).toEqual([{ window: "5h", level: 80, resetsAt: 1, at: 2 }]);
  });
});

let database: Awaited<ReturnType<typeof createTestDb>>["db"];
const db = () => database;

describe("filing inbox items (DB)", () => {
  beforeAll(async () => {
    useTempStorage();
    ({ db: database } = await createTestDb());
  });

  it("files a housing listing into a move created on the way, then into an existing one", async () => {
    const { item } = await createCapture({ text: LISTING }, USER, { analyze: false });
    const r = await convertToListing(item.id, { newMove: { title: "Installation à Bruxelles", city: "Bruxelles", country: "Belgique" }, listing: { title: "Chambre Ixelles", rent: 620, charges: 80, provenance: { rent: { source: "EXTRACTED", confidence: "HIGH", evidence: "Loyer : 620 €" } } } }, USER);
    expect(r).toMatchObject({ created: true, moveCreated: true });
    const [listing] = await db().select().from(s.housingListings).where(eq(s.housingListings.id, r.listingId));
    expect(listing).toMatchObject({ moveId: r.moveId, rent: 620, charges: 80, status: "NEW" });
    expect(listing.provenance).toMatchObject({ rent: { source: "EXTRACTED" } });
    const filed = await getInboxItem(item.id);
    expect(filed).toMatchObject({ status: "CONVERTED", convertedType: "listing", convertedId: r.listingId });
    expect(await convertedTarget(filed)).toEqual({ type: "listing", href: `/moves/${r.moveId}?listing=${r.listingId}` });

    const move = await createMove({ title: "Stage Lyon", city: "Lyon" }, USER);
    const other = await createCapture({ text: "Studio meublé à Lyon, 700 € charges comprises." }, USER, { analyze: false });
    const r2 = await convertToListing(other.item.id, { moveId: move.id, listing: { title: "Studio Lyon", rent: 700, charges: 0, allInclusive: true } }, USER);
    expect(r2).toMatchObject({ moveId: move.id, moveCreated: false });
    const third = await createCapture({ text: "Encore une annonce sans installation." }, USER, { analyze: false });
    await expect(convertToListing(third.item.id, { listing: { title: "Sans installation" } }, USER)).rejects.toThrow();
  });

  it("completes a known company instead of creating a twin", async () => {
    const known = await createOrganization({ kind: "COMPANY", name: "Alan", city: "Paris" }, USER);
    const { item } = await createCapture({ text: "Alan est une assurance santé basée à Paris. Site : https://alan.com" }, USER, { analyze: false });
    const r = await convertToOrganization(item.id, { kind: "COMPANY", name: "alan", website: "https://alan.com", city: "Lyon" }, USER);
    expect(r).toMatchObject({ id: known.id, created: false });
    expect(await getInboxItem(item.id)).toMatchObject({ kind: "ORGANIZATION", title: "Alan" }); // filed by hand: named after what it became
    const [row] = await db().select().from(s.organizations).where(eq(s.organizations.id, known.id));
    expect(row).toMatchObject({ website: "https://alan.com", city: "Paris" }); // filled, never overwritten
    expect(await convertedTarget(await getInboxItem(item.id))).toEqual({ type: "organization", href: `/companies/${known.id}` });

    const school = await createCapture({ text: "L'Université de Lyon propose un master en santé numérique." }, USER, { analyze: false });
    const s2 = await convertToOrganization(school.item.id, { kind: "INSTITUTION", name: "Université de Lyon" }, USER);
    expect(s2).toMatchObject({ kind: "INSTITUTION", created: true });
  });

  it("saves people once, with their company, linked to an application", async () => {
    const opp = await createOpportunity({ type: "JOB", title: "Product Engineer", organizationName: "Doctolib" }, USER);
    const { item } = await createCapture({ text: "Claire Dubois, Head of Talent Acquisition, Doctolib — claire@doctolib.example" }, USER, { analyze: false });
    const saved = await convertToContacts(item.id, { contacts: [{ fullName: "Claire Dubois", role: "Head of Talent Acquisition", organizationName: "Doctolib", email: "claire@doctolib.example", relationship: "RECRUITER" }], opportunityId: opp.opportunity!.id }, USER);
    expect(saved).toHaveLength(1);
    const o = await getOpportunity(opp.opportunity!.id);
    expect(o.contacts.map((c) => c.fullName)).toContain("Claire Dubois");
    const again = await createCapture({ text: "Signature : Claire Dubois — claire@doctolib.example — +33 6 00 00 00 00" }, USER, { analyze: false });
    const second = await convertToContacts(again.item.id, { contacts: [{ fullName: "C. Dubois", email: "CLAIRE@doctolib.example", phone: "+33 6 00 00 00 00" }] }, USER);
    expect(second[0].id).toBe(saved[0].id); // same email → same person, completed
    const [row] = await db().select().from(s.contacts).where(eq(s.contacts.id, saved[0].id));
    expect(row.phone).toBe("+33 6 00 00 00 00");
    expect(await convertedTarget(await getInboxItem(again.item.id))).toEqual({ type: "contact", href: `/contacts/${saved[0].id}` });
  });

  it("keeps an email in the history of an application, as an email", async () => {
    const opp = await createOpportunity({ type: "JOB", title: "Data Engineer", organizationName: "Qonto" }, USER);
    const { item } = await createCapture({ text: "From: rh@qonto.example\nSubject: Votre candidature\n\nMerci pour votre candidature." }, USER, { analyze: false });
    await convertToNote(item.id, { opportunityId: opp.opportunity!.id, type: "EMAIL", title: "Accusé de réception" }, USER);
    const o = await getOpportunity(opp.opportunity!.id);
    expect(o.events.some((e) => e.type === "EMAIL" && e.title === "Accusé de réception")).toBe(true);
    expect(await convertedTarget(await getInboxItem(item.id))).toEqual({ type: "opportunity", href: `/applications/${opp.opportunity!.id}` });
  });

  it("stores a submitted v2 analysis and files it from there", async () => {
    const { item } = await createCapture({ text: LISTING + "\nRéf. 7781" }, USER, { analyze: false });
    const { housing: _h, organization: _o, tips: _t, ...v1Shape } = housingAnalysis();
    void [_h, _o, _t];
    const withoutV2 = await submitAnalysis(item.id, v1Shape, USER);
    expect(storedResult(withoutV2)?.housing).toBeNull();
    const row = await submitAnalysis(item.id, housingAnalysis(), USER);
    expect(row.kind).toBe("HOUSING");
    const result = storedResult(row)!;
    expect(result.housing?.matchedMoveId).toBeNull(); // not one of the user's moves
    expect(result.tips).toEqual(["Demander ce que couvre la garantie."]);
  });
});
