/**
 * Which step of an administrative procedure an imported item (pasted e-mail, .eml, received PDF) is about, without
 * the assistant: same official site, shared acronyms (IRCC, CAQ, NISS…) and words, and the steps that wait for an
 * answer come first. Pure and client-safe; the assistant's reading (when available) is checked against it.
 */
import { isResolved, procedureProgress, stepStatusOf, type ProcedureStatus, type StepOutcomeKind } from "./procedures";
import { normalizeText } from "./text";

export interface MatchItem {
  text: string;
  title?: string | null;
  fileName?: string | null;
  email?: { from?: string | null; subject?: string | null } | null;
  sourceUrl?: string | null;
  hasFile?: boolean;
}

export interface MatchStep {
  id: string;
  title: string;
  detail?: string | null;
  outcome?: string | null;
  outcomeKinds?: StepOutcomeKind[];
  requiredDocuments?: string[];
  officialUrl?: string | null;
  status?: ProcedureStatus | null;
  done?: boolean | null;
}

export interface MatchProcedure {
  id: string;
  title: string;
  summary?: string | null;
  status: ProcedureStatus;
  officialUrl?: string | null;
  sources?: { url: string }[];
  steps: MatchStep[];
}

/** Why a step was proposed (the page says it in words). */
export type MatchReason = "SAME_SITE" | "KEYWORDS" | "WAITING_STEP" | "CURRENT_STEP";

/** What the item seems to change for the step, from its wording. */
export type SuggestedEffect = "COMPLETES" | "WAITING" | "REQUEST" | null;

export interface StepCandidate {
  procedureId: string;
  stepId: string;
  score: number;
  reasons: MatchReason[];
  /** Words or acronyms in common (as written in the item), at most four. */
  keywords: string[];
  effect: SuggestedEffect;
}

const STOP = new Set(
  // i18n-ignore: matching data (French stop words)
  "avec dans pour vous votre vos nous notre sont cette ces etre avoir plus tout tous toute toutes leur leurs sans sous entre apres avant depuis lors elle elles ils ont fait faire peut doit date jour jours mois annee bonjour madame monsieur cordialement merci votre veuillez suite afin ainsi aussi bien chez comme dont encore meme quand quel quelle sera seront etait your with from this that have will please dear regards thank thanks about which when where there their what would could should into only been also more than here https http www html mail email".split(
    " ",
  ),
);
const NOT_ACRONYMS = new Set(["PDF", "URL", "HTML", "CEST", "CET", "UTC", "GMT", "OK", "RE", "TR", "FW", "FWD", "CC", "AM", "PM", "EUR", "USD", "CAD", "CHF", "GBP", "FR", "EN", "NB", "PS", "ID"]);

function stem(word: string) {
  return word.length > 5 ? word.replace(/(ements?|ations?|ment|tion|s|e)$/, "") : word.replace(/s$/, "");
}

/** Meaningful words (4 letters or more, accents and case ignored), stemmed. Pure. */
export function matchWords(text: string | null | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const raw of (text ?? "").split(/[^\p{L}\p{N}]+/u)) {
    const n = normalizeText(raw);
    if (n.length < 4 || STOP.has(n) || /^\d+$/.test(n)) continue;
    const key = stem(n);
    if (!out.has(key)) out.set(key, raw);
  }
  return out;
}

/** Acronyms written in capitals (IRCC, CAQ, NISS, BSN…). Pure. */
export function acronyms(text: string | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const m of (text ?? "").matchAll(/\b[A-Z][A-Z0-9]{1,5}\b/g)) if (!NOT_ACRONYMS.has(m[0]) && /[A-Z].*[A-Z]/.test(m[0])) out.add(m[0]);
  return out;
}

const SECOND_LEVEL = new Set(["gc", "gouv", "gov", "co", "ac", "admin", "org", "com", "net"]);

/** Registrable part of a host ("dofi.ibz.be" → "ibz.be", "cic.gc.ca" → "cic.gc.ca"). Pure. */
export function siteOf(host: string): string {
  const labels = host.toLowerCase().replace(/^www\./, "").split(".").filter(Boolean);
  if (labels.length <= 2) return labels.join(".");
  const take = SECOND_LEVEL.has(labels[labels.length - 2]) ? 3 : 2;
  return labels.slice(-take).join(".");
}

/** Sites an item comes from or points to: sender domain, links. Pure. */
export function sitesIn(text: string | null | undefined): Set<string> {
  const out = new Set<string>();
  const s = text ?? "";
  for (const m of s.matchAll(/@([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)) out.add(siteOf(m[1]));
  for (const m of s.matchAll(/https?:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)) out.add(siteOf(m[1]));
  return out;
}

// Matched on the text without accents, in lower case.
const ACK = /(bien recu|avons recu|accuse de reception|en cours de traitement|en cours d.examen|received your|we have received|is being processed|under review|acknowledg)/;
const DONE_WORDS = /(approuv|acceptee|favorable|validee|delivre|est prete?\b|ci-joint|veuillez trouver|vous trouverez|approved|granted|issued|is ready|attached|enclosed|congratulations|felicitations)/;
const REQUEST = /(manquant|veuillez (nous )?(fournir|transmettre|envoyer|completer)|merci de (nous )?(fournir|transmettre|envoyer)|piece.{0,20}manque|complement d.information|please (provide|submit|send|upload)|missing (document|information)|additional (document|information))/;

/** What the wording of an item suggests for a step. Pure. */
export function suggestedEffect(text: string, step: { status: ProcedureStatus }): SuggestedEffect {
  const n = normalizeText(text);
  if (REQUEST.test(n)) return "REQUEST";
  if (DONE_WORDS.test(n)) return "COMPLETES";
  if (ACK.test(n)) return step.status === "WAITING" ? null : "WAITING";
  return step.status === "WAITING" ? "COMPLETES" : null;
}

/**
 * Steps of the open procedures an item may be about, best first (at most `limit`, only reasonably likely ones).
 * Steps already done count less, the current step and the steps waiting for an answer count more. Pure.
 */
export function stepCandidates(item: MatchItem, list: MatchProcedure[], options: { limit?: number; minScore?: number; today?: string } = {}): StepCandidate[] {
  const full = [item.title, item.email?.subject, item.email?.from, item.fileName, item.sourceUrl, item.text].filter(Boolean).join("\n");
  const words = matchWords(full);
  const caps = acronyms(full);
  const sites = sitesIn(full);
  const today = options.today ?? "2000-01-01";
  const out: StepCandidate[] = [];
  for (const p of list) {
    if (isResolved(p.status) || !p.steps.length) continue;
    const progress = procedureProgress(p, today);
    const procWords = matchWords([p.title, p.summary].filter(Boolean).join(" "));
    const procSites = new Set([p.officialUrl, ...(p.sources ?? []).map((s) => s.url), ...p.steps.map((s) => s.officialUrl)].flatMap((u) => (u ? [...sitesIn(u)] : [])));
    const sameSite = [...sites].some((s) => procSites.has(s));
    p.steps.forEach((s, index) => {
      const status = stepStatusOf(s);
      const stepText = [s.title, s.detail, s.outcome, ...(s.requiredDocuments ?? [])].filter(Boolean).join(" ");
      const stepWords = matchWords(stepText);
      const stepCaps = acronyms([stepText, p.title, p.summary].filter(Boolean).join(" "));
      const common: string[] = [];
      let score = 0;
      let wordHits = 0;
      for (const [key, raw] of words) {
        if (stepWords.has(key)) {
          wordHits += 2;
          common.push(raw);
        } else if (procWords.has(key)) {
          wordHits += 1;
          common.push(raw);
        }
      }
      score += Math.min(wordHits, 10);
      const sharedCaps = [...caps].filter((c) => stepCaps.has(c));
      score += Math.min(sharedCaps.length * 4, 8);
      const reasons: MatchReason[] = [];
      if (sameSite) {
        score += 4;
        reasons.push("SAME_SITE");
      }
      if (wordHits || sharedCaps.length) reasons.push("KEYWORDS");
      if (progress.current?.index === index) {
        score += 3;
        reasons.push("CURRENT_STEP");
      }
      if (status === "WAITING") {
        score += 3;
        reasons.push("WAITING_STEP");
      }
      if (item.hasFile && s.outcomeKinds?.some((k) => k === "DOCUMENT" || k === "CARD" || k === "LETTER")) score += 1;
      if (isResolved(status)) score -= 4;
      // Without anything in common, being the current step is not enough.
      if (!sameSite && !wordHits && !sharedCaps.length) return;
      const keywords = [...new Set([...sharedCaps, ...common])].slice(0, 4);
      out.push({ procedureId: p.id, stepId: s.id, score, reasons, keywords, effect: suggestedEffect(full, { status }) });
    });
  }
  return out.filter((c) => c.score >= (options.minScore ?? 6)).sort((a, b) => b.score - a.score).slice(0, options.limit ?? 3);
}

/** Whether a short quote really appears in the item (accents, case and spacing ignored). Pure. */
export function quoteFound(quote: string | null | undefined, text: string): boolean {
  const q = normalizeText(quote).replace(/[«»"“”]/g, "").trim();
  return q.length >= 4 && normalizeText(text).includes(q);
}
