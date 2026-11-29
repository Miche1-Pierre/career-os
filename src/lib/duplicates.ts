import { diceSimilarity, normalizeOrgName, normalizeTitle, normalizeUrl } from "./text";

export interface DuplicateCandidateInput {
  id: string;
  title: string;
  organizationName: string | null;
  url: string | null;
  links?: { url: string }[] | null;
}

export interface DuplicateQuery {
  title?: string | null;
  organizationName?: string | null;
  url?: string | null;
}

/** Why two opportunities look alike (the interface words it: server.lib.duplicates.<code>). */
export type DuplicateReason = "SAME_URL" | "SAME_ORG_TITLE" | "SAME_ORG_SIMILAR_TITLE" | "SAME_TITLE";

const REASON_TEXT: Record<DuplicateReason, string> = {
  SAME_URL: "Same posting URL",
  SAME_ORG_TITLE: "Same organization and title",
  SAME_ORG_SIMILAR_TITLE: "Same organization, similar title",
  SAME_TITLE: "Same title",
};

export interface DuplicateMatch {
  id: string;
  score: number;
  reasonCode: DuplicateReason;
  /** The same reason in English, for the assistant and the API (unchanged contract). */
  reason: string;
}

const match = (id: string, score: number, reasonCode: DuplicateReason): DuplicateMatch => ({ id, score, reasonCode, reason: REASON_TEXT[reasonCode] });

/** Threshold above which creation is blocked until the user confirms. */
export const STRONG_DUPLICATE = 0.85;
export const POSSIBLE_DUPLICATE = 0.6;

/**
 * Deterministic duplicate score between a new opportunity and an existing one.
 * - same canonical URL → 1
 * - same organization + similar title → 0.5 + 0.5 × title similarity
 * - unknown organization + near-identical title → up to 0.7
 */
export function scoreDuplicate(query: DuplicateQuery, candidate: DuplicateCandidateInput): DuplicateMatch | null {
  const qUrl = normalizeUrl(query.url);
  if (qUrl) {
    const urls = [candidate.url, ...(candidate.links ?? []).map((l) => l.url)].map(normalizeUrl).filter(Boolean);
    if (urls.includes(qUrl)) return match(candidate.id, 1, "SAME_URL");
  }
  const qTitle = normalizeTitle(query.title);
  const cTitle = normalizeTitle(candidate.title);
  if (!qTitle || !cTitle) return null;
  const titleSim = diceSimilarity(qTitle, cTitle);
  const qOrg = normalizeOrgName(query.organizationName);
  const cOrg = normalizeOrgName(candidate.organizationName);
  if (qOrg && cOrg) {
    const orgSim = qOrg === cOrg ? 1 : diceSimilarity(qOrg, cOrg);
    if (orgSim < 0.85) return null;
    const score = 0.5 + 0.5 * titleSim;
    if (score < 0.6) return null;
    return match(candidate.id, Math.round(score * 100) / 100, titleSim >= 0.95 ? "SAME_ORG_TITLE" : "SAME_ORG_SIMILAR_TITLE");
  }
  if (titleSim >= 0.92) return match(candidate.id, Math.round(titleSim * 70) / 100, "SAME_TITLE");
  return null;
}

export function findDuplicateMatches(query: DuplicateQuery, candidates: DuplicateCandidateInput[], limit = 5): DuplicateMatch[] {
  return candidates
    .map((c) => scoreDuplicate(query, c))
    .filter((m): m is DuplicateMatch => !!m && m.score >= POSSIBLE_DUPLICATE)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
