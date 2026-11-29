/**
 * Deterministic mapping of a capture analysis into an opportunity draft, a housing listing, a company / school or
 * contacts (used by the review UI, MCP and API).
 */
import {
  CONTRACT_TYPES,
  EDUCATION_FORMATS,
  ORG_KINDS,
  RELATIONSHIPS,
  REMOTE_POLICIES,
  SALARY_PERIODS,
  type OpportunityType,
  type OrgKind,
  type Relationship,
  type Source,
} from "./constants";
import { FURNISHED, HOUSING_TYPES, type Furnished, type HousingType, type ListingContacts } from "./relocation";
import { coerceISODate } from "./dates";
import type { OpportunityContactRef, OpportunityDetails, OpportunityInput, OpportunityLink, ProvenanceMap } from "./schemas";
import { DETAIL_FIELDS, isOpportunityField, provenanceKeyFor, type StoredCaptureResult } from "./capture-schema";
import { uniqueStrings } from "./text";

export function detectSource(url: string | null | undefined): Source | null {
  if (!url) return null;
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (host.includes("linkedin.")) return "LINKEDIN";
  if (host.includes("welcometothejungle")) return "WELCOME_TO_THE_JUNGLE";
  if (host.includes("indeed.")) return "INDEED";
  if (host.includes("glassdoor.")) return "GLASSDOOR";
  if (host.includes("monmaster.gouv")) return "MON_MASTER";
  if (host.includes("remotepeople") || host.includes("remote-people")) return "REMOTE_PEOPLE";
  if (/(apec\.fr|hellowork|jobteaser|francetravail|pole-emploi|jobup|stepstone|monster\.|cadremploi|jobijoba|otta\.com|wellfound)/.test(host)) return "JOB_BOARD";
  if (/(lever\.co|greenhouse\.io|workable|smartrecruiters|teamtailor|ashbyhq|recruitee|personio|workday|myworkdayjobs|successfactors|taleo)/.test(host)) return "COMPANY_WEBSITE";
  if (/(^|\.)(univ|universite|university|edu|ac\.[a-z]{2}|epfl|ethz|polytechnique|sorbonne|psl|inserm|cnrs|ens)(\.|-|$)/.test(host) || host.endsWith(".edu")) return "UNIVERSITY_WEBSITE";
  return null;
}

export function isValidUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function cleanList(values: string[] | null | undefined, max = 60): string[] {
  return uniqueStrings((values ?? []).map((v) => v.replace(/^[\s•\-–*·]+/, "").trim()).filter((v) => v.length > 0 && v.length <= 1000)).slice(0, max);
}

export interface OpportunityDraft {
  input: OpportunityInput;
  provenance: ProvenanceMap;
  contacts: OpportunityContactRef[];
  questionsToClarify: string[];
}

export function draftFromCapture(
  result: StoredCaptureResult,
  capture: { id: string; sourceUrl: string | null; rawText: string },
  options: { timeZone?: string; by?: string } = {},
): OpportunityDraft | null {
  const o = result.opportunity;
  if (!o) return null;
  let type: OpportunityType = o.type;
  if (result.kind === "PROGRAM" && ["JOB", "OTHER"].includes(type)) type = "FORMATION";

  const details: OpportunityDetails = {};
  for (const field of DETAIL_FIELDS) {
    const value = (o as Record<string, unknown>)[field];
    if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)) continue;
    (details as Record<string, unknown>)[field] = Array.isArray(value) ? cleanList(value as string[]) : value;
  }
  if (details.contractType && !(CONTRACT_TYPES as readonly string[]).includes(details.contractType)) delete details.contractType;
  if (details.format && !(EDUCATION_FORMATS as readonly string[]).includes(details.format)) delete details.format;
  if (details.salaryPeriod && !(SALARY_PERIODS as readonly string[]).includes(details.salaryPeriod)) delete details.salaryPeriod;
  if (o.department) details.department = o.department;

  const url = isValidUrl(o.url) ? o.url : isValidUrl(capture.sourceUrl) ? capture.sourceUrl : null;
  const links: OpportunityLink[] = [];
  if (isValidUrl(o.applicationUrl) && o.applicationUrl !== url) links.push({ kind: "APPLICATION", url: o.applicationUrl, label: null });
  if (isValidUrl(o.organizationWebsite)) links.push({ kind: "COMPANY", url: o.organizationWebsite, label: null });

  const deadline = coerceISODate(o.deadline, options.timeZone);
  const deadlineTime = o.deadlineTime && /^([01]\d|2[0-3]):[0-5]\d$/.test(o.deadlineTime) ? o.deadlineTime : null;

  const provenance: ProvenanceMap = {};
  const at = new Date().toISOString();
  for (const fs of result.fieldSources) {
    if (!fs.field || !isOpportunityField(fs.field)) continue;
    const key = provenanceKeyFor(fs.field);
    provenance[key] = {
      source: fs.source,
      confidence: fs.confidence,
      evidence: fs.evidence,
      verified: fs.verified,
      by: options.by ?? "AI",
      at,
      captureId: capture.id,
    };
  }
  if (url && !o.url && capture.sourceUrl) provenance.url = { source: "EXTRACTED", confidence: "HIGH", evidence: "Captured from this URL", verified: true, by: "SYSTEM", at, captureId: capture.id };

  const input: OpportunityInput = {
    type,
    title: o.title?.trim() || result.title?.trim() || "Untitled opportunity",
    organizationName: o.organizationName?.trim() || null,
    organizationWebsite: isValidUrl(o.organizationWebsite) ? o.organizationWebsite : null,
    status: null,
    priority: "NORMAL",
    source: detectSource(capture.sourceUrl ?? url),
    url,
    links,
    locationCity: o.locationCity,
    locationCountry: o.locationCountry,
    remotePolicy: o.remotePolicy && (REMOTE_POLICIES as readonly string[]).includes(o.remotePolicy) ? o.remotePolicy : null,
    summary: o.summary ?? result.summary,
    description: capture.rawText.slice(0, 200_000),
    responsibilities: cleanList(o.responsibilities),
    requirements: cleanList(o.requirements),
    niceToHave: cleanList(o.niceToHave),
    skills: cleanList(o.skills, 80),
    technologies: cleanList(o.technologies, 80),
    benefits: cleanList(o.benefits),
    requiredDocuments: cleanList(o.requiredDocuments, 30),
    details,
    deadline,
    deadlineTime,
    applicationOpensAt: coerceISODate(o.applicationOpensAt, options.timeZone),
    tags: cleanList(o.suggestedTags, 8),
    captureId: capture.id,
    provenance,
  };

  const contacts: OpportunityContactRef[] = result.contacts
    .filter((c) => c.fullName?.trim())
    .map((c) => ({
      fullName: c.fullName.trim(),
      role: c.role,
      email: c.email,
      phone: c.phone,
      linkedinUrl: isValidUrl(c.linkedinUrl) ? c.linkedinUrl : null,
      relationship: c.relationship,
      opportunityRole: c.role,
    }));

  return { input, provenance, contacts, questionsToClarify: cleanList(o.questionsToClarify, 20) };
}

// ---------------------------------------------------------------------------
// Housing listings, companies / schools, contacts (capture_analysis_v2)
// ---------------------------------------------------------------------------

/** Editable values of a housing listing filed from the inbox (the review form works on this shape). */
export interface ListingDraft {
  title: string;
  url: string | null;
  type: HousingType | null;
  address: string | null;
  district: string | null;
  rent: number | null;
  charges: number | null;
  allInclusive: boolean;
  chargesInclude: string[];
  deposit: number | null;
  depositText: string | null;
  availableFrom: string | null;
  availableText: string | null;
  minLeaseMonths: number | null;
  leaseText: string | null;
  furnished: Furnished;
  roomSizeM2: number | null;
  privateBathroom: boolean | null;
  housemates: number | null;
  housemateProfile: string | null;
  contacts: ListingContacts;
  notes: string | null;
}

export interface ListingCaptureDraft {
  listing: ListingDraft;
  /** Listing provenance, keyed by listing field (only for values read in the capture). */
  provenance: ProvenanceMap;
  /** Listing fields whose value was not found as is in the source: to check before filing. */
  unverified: string[];
  matchedMoveId: string | null;
  city: string | null;
  country: string | null;
}

/** Housing analysis field → listing contact field. */
const LISTING_CONTACT_FIELDS = { manager: "manager", contactEmail: "email", contactPhone: "phone", contactWhatsapp: "whatsapp", contactWebsite: "app" } as const;

export function emptyListingDraft(capture: { title: string | null; sourceUrl: string | null }): ListingDraft {
  return {
    title: capture.title?.trim().slice(0, 300) || "",
    url: isValidUrl(capture.sourceUrl) ? capture.sourceUrl : null,
    type: null,
    address: null,
    district: null,
    rent: null,
    charges: null,
    allInclusive: false,
    chargesInclude: [],
    deposit: null,
    depositText: null,
    availableFrom: null,
    availableText: null,
    minLeaseMonths: null,
    leaseText: null,
    furnished: "UNKNOWN",
    roomSizeM2: null,
    privateBathroom: null,
    housemates: null,
    housemateProfile: null,
    contacts: {},
    notes: null,
  };
}

export function listingDraftFromCapture(
  result: StoredCaptureResult,
  capture: { id: string; title: string | null; sourceUrl: string | null },
  options: { by?: string } = {},
): ListingCaptureDraft | null {
  const h = result.housing;
  if (!h) return null;
  const base = emptyListingDraft(capture);
  const contacts: ListingContacts = {};
  for (const [from, to] of Object.entries(LISTING_CONTACT_FIELDS)) {
    const value = h[from as keyof typeof LISTING_CONTACT_FIELDS];
    if (value?.trim()) contacts[to] = value.trim();
  }
  const listing: ListingDraft = {
    ...base,
    title: h.title?.trim() || result.title?.trim() || base.title,
    url: isValidUrl(h.url) ? h.url : base.url,
    type: h.type && (HOUSING_TYPES as readonly string[]).includes(h.type) ? h.type : null,
    address: h.address,
    district: h.district,
    rent: h.rent,
    charges: h.charges ?? (h.allInclusive ? 0 : null),
    allInclusive: !!h.allInclusive,
    chargesInclude: h.chargesInclude ?? [],
    deposit: h.deposit,
    depositText: h.depositText,
    availableFrom: coerceISODate(h.availableFrom),
    availableText: h.availableText,
    minLeaseMonths: h.minLeaseMonths,
    leaseText: h.leaseText,
    furnished: h.furnished && (FURNISHED as readonly string[]).includes(h.furnished) ? h.furnished : "UNKNOWN",
    roomSizeM2: h.roomSizeM2,
    privateBathroom: h.privateBathroom,
    housemates: h.housemates,
    housemateProfile: h.housemateProfile,
    contacts,
  };
  const provenance: ProvenanceMap = {};
  const unverified: string[] = [];
  const at = new Date().toISOString();
  for (const fs of result.fieldSources) {
    if (!fs.field.startsWith("housing.")) continue;
    const field = fs.field.slice("housing.".length);
    const key = field in LISTING_CONTACT_FIELDS ? "contacts" : field;
    if (!(key in listing)) continue;
    if (!fs.verified) unverified.push(key);
    provenance[key] ??= { source: fs.source, confidence: fs.confidence, evidence: fs.evidence, verified: fs.verified, by: options.by ?? "AI", at, captureId: capture.id };
  }
  return { listing, provenance, unverified: [...new Set(unverified)], matchedMoveId: h.matchedMoveId ?? null, city: h.city, country: h.country };
}

/** Editable values of a company or school filed from the inbox. */
export interface OrganizationDraft {
  kind: OrgKind;
  name: string;
  website: string | null;
  linkedinUrl: string | null;
  industry: string | null;
  size: string | null;
  city: string | null;
  country: string | null;
  description: string | null;
}

export function organizationDraftFromCapture(result: StoredCaptureResult | null, capture: { sourceUrl: string | null }): OrganizationDraft {
  const o = result?.organization ?? null;
  const opp = result?.opportunity ?? null;
  // Without an analysis, the captured page hints at a school when it is a university's.
  const guessedKind: OrgKind = result?.kind === "PROGRAM" || detectSource(capture.sourceUrl) === "UNIVERSITY_WEBSITE" ? "INSTITUTION" : "COMPANY";
  return {
    kind: o?.kind && (ORG_KINDS as readonly string[]).includes(o.kind) ? o.kind : guessedKind,
    name: o?.name?.trim() || opp?.organizationName?.trim() || "",
    website: isValidUrl(o?.website) ? o.website : isValidUrl(opp?.organizationWebsite) ? opp.organizationWebsite : null,
    linkedinUrl: isValidUrl(o?.linkedinUrl) ? o.linkedinUrl : null,
    industry: o?.industry ?? opp?.organizationIndustry ?? null,
    size: o?.size ?? null,
    city: o?.city ?? opp?.locationCity ?? null,
    country: o?.country ?? opp?.locationCountry ?? null,
    description: o?.description ?? null,
  };
}

/** A person to save from the inbox. */
export interface ContactDraft {
  fullName: string;
  role: string | null;
  organizationName: string | null;
  email: string | null;
  phone: string | null;
  linkedinUrl: string | null;
  relationship: Relationship | null;
}

export function contactDraftsFromCapture(result: StoredCaptureResult | null): ContactDraft[] {
  const drafts: ContactDraft[] = (result?.contacts ?? [])
    .filter((c) => c.fullName?.trim())
    .map((c) => ({
      fullName: c.fullName.trim(),
      role: c.role,
      organizationName: c.organizationName ?? result?.organization?.name ?? result?.opportunity?.organizationName ?? null,
      email: c.email,
      phone: c.phone,
      linkedinUrl: isValidUrl(c.linkedinUrl) ? c.linkedinUrl : null,
      relationship: c.relationship && (RELATIONSHIPS as readonly string[]).includes(c.relationship) ? c.relationship : null,
    }));
  const sender = result?.communication;
  if (!drafts.length && sender?.senderName?.trim()) {
    drafts.push({ fullName: sender.senderName.trim(), role: sender.senderRole, organizationName: sender.organizationName, email: sender.senderEmail, phone: null, linkedinUrl: null, relationship: null });
  }
  return drafts;
}
