/**
 * Email template variables shown as chips with human labels (« Nom de l’entreprise ») while the stored text keeps the
 * `{{organization}}` syntax that `renderTemplate`, Claude and the MCP server use.
 *
 * The editor is a plain <textarea> (native typing, selection, undo, spellcheck, IME): in its text a variable is its
 * label between two invisible zero-width marks, START + label + END. A backdrop drawn behind the textarea paints those
 * spans as chips; the marks take no room, so the text and the chips stay aligned. These helpers convert between the
 * two forms and keep a chip atomic (the caret never lands inside it; Backspace or Delete next to it removes it whole).
 * Pure and client-safe.
 *
 * Labels and examples follow the interface language (`locale`, French by default). The labels are part of what the
 * editor reads back, so they live here for both languages: a chip in either language turns back into its `{{key}}`
 * (text kept from before a language switch, or pasted from the other language).
 */
import type { Locale } from "@/i18n/locales";

export interface TemplateVariable {
  key: string;
  label: string;
  /** Example shown in the preview. */
  example: string;
}

const KEYS = ["contactFirstName", "contactName", "title", "organization", "appliedDate", "applyUrl", "userName", "headline", "userEmail", "userPhone", "today"] as const;
type VariableKey = (typeof KEYS)[number];

const VOCABULARY: Record<Locale, Record<VariableKey, { label: string; example: string }>> = {
  // i18n-ignore-start: the chips' labels in each language (data the editor reads back, both languages at once)
  fr: {
    contactFirstName: { label: "Prénom du contact", example: "Camille" },
    contactName: { label: "Nom complet du contact", example: "Camille Martin" },
    title: { label: "Intitulé du poste", example: "Product Manager" },
    organization: { label: "Nom de l’entreprise", example: "Zefir" },
    appliedDate: { label: "Date de candidature", example: "lundi 23 novembre 2026" },
    applyUrl: { label: "Lien de l’offre", example: "https://zefir.example/offre" },
    userName: { label: "Ton nom", example: "Alex Durand" },
    headline: { label: "Ton titre", example: "Ingénieur produit" },
    userEmail: { label: "Ton e-mail", example: "alex@example.com" },
    userPhone: { label: "Ton téléphone", example: "06 12 34 56 78" },
    today: { label: "Date du jour", example: "samedi 28 novembre 2026" },
  },
  en: {
    contactFirstName: { label: "Contact's first name", example: "Jamie" },
    contactName: { label: "Contact's full name", example: "Jamie Smith" },
    title: { label: "Job title", example: "Product Manager" },
    organization: { label: "Company name", example: "Zefir" },
    appliedDate: { label: "Application date", example: "Monday 23 November 2026" },
    applyUrl: { label: "Job posting link", example: "https://zefir.example/job" },
    userName: { label: "Your name", example: "Alex Taylor" },
    headline: { label: "Your headline", example: "Product engineer" },
    userEmail: { label: "Your email", example: "alex@example.com" },
    userPhone: { label: "Your phone", example: "+44 7700 900123" },
    today: { label: "Today's date", example: "Saturday 28 November 2026" },
  },
  // i18n-ignore-end
};

/** The variables in the given language, in menu order. */
export function templateVariables(locale: Locale = "fr"): TemplateVariable[] {
  return KEYS.map((key) => ({ key, ...VOCABULARY[locale][key] }));
}

/** French variables (kept for code without a language at hand). */
export const TEMPLATE_VARIABLES: readonly TemplateVariable[] = templateVariables("fr");

/** Zero-width marks around a chip label in the editor text (WORD JOINER, ZERO WIDTH SPACE). */
export const TOKEN_START = "⁠";
export const TOKEN_END = "​";

const isKey = (key: string): key is VariableKey => (KEYS as readonly string[]).includes(key);
/** Every label of every language → its key. */
const byLabel = new Map<string, VariableKey>(Object.values(VOCABULARY).flatMap((vocab) => KEYS.map((key) => [vocab[key].label, key] as const)));

export function tokenText(key: string, locale: Locale = "fr"): string {
  return isKey(key) ? `${TOKEN_START}${VOCABULARY[locale][key].label}${TOKEN_END}` : `{{${key}}}`;
}

const STORED_VARIABLE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
const EDITOR_TOKEN = new RegExp(`${TOKEN_START}([^${TOKEN_START}${TOKEN_END}\\n]*)${TOKEN_END}`, "g");

/** Stored text → editor text: known `{{key}}` become chips; unknown ones stay as typed. */
export function toEditorText(stored: string, locale: Locale = "fr"): string {
  return stored.replace(STORED_VARIABLE, (raw, key: string) => (isKey(key) ? tokenText(key, locale) : raw));
}

/**
 * Editor text after any change → clean editor text: `{{key}}` typed or pasted become chips, and a chip whose label was
 * damaged (or a lone mark) turns back into plain text.
 */
export function normalizeEditorText(text: string, locale: Locale = "fr"): string {
  const withChips = toEditorText(text, locale);
  const repaired = withChips.replace(EDITOR_TOKEN, (raw, label: string) => (byLabel.has(label) ? raw : label));
  // Marks left alone (outside a valid chip) are removed.
  let out = "";
  let last = 0;
  for (const m of repaired.matchAll(EDITOR_TOKEN)) {
    out += stripMarks(repaired.slice(last, m.index)) + m[0];
    last = m.index + m[0].length;
  }
  return out + stripMarks(repaired.slice(last));
}

function stripMarks(s: string): string {
  return s.split(TOKEN_START).join("").split(TOKEN_END).join("");
}

/** Editor text → stored text (`{{key}}`). */
export function fromEditorText(text: string): string {
  const normalized = normalizeEditorText(text);
  return normalized.replace(EDITOR_TOKEN, (raw, label: string) => {
    const key = byLabel.get(label);
    return key ? `{{${key}}}` : label;
  });
}

export interface TokenRange {
  start: number;
  end: number;
  key: string;
  label: string;
}

export function tokenRanges(text: string): TokenRange[] {
  const out: TokenRange[] = [];
  for (const m of text.matchAll(EDITOR_TOKEN)) {
    const key = byLabel.get(m[1]);
    if (key) out.push({ start: m.index, end: m.index + m[0].length, key, label: m[1] });
  }
  return out;
}

export type Segment = { type: "text"; text: string } | { type: "token"; text: string; key: string; label: string };

/** Editor text split into plain text and chips (what the backdrop draws). */
export function editorSegments(text: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const r of tokenRanges(text)) {
    if (r.start > last) out.push({ type: "text", text: text.slice(last, r.start) });
    out.push({ type: "token", text: text.slice(r.start, r.end), key: r.key, label: r.label });
    last = r.end;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}

/** A caret inside a chip moves to its nearest edge. */
export function snapCaret(text: string, pos: number): number {
  for (const r of tokenRanges(text)) {
    if (pos > r.start && pos < r.end) return pos - r.start <= r.end - pos ? r.start : r.end;
  }
  return pos;
}

/**
 * The selection a key press should act on so a chip is never cut: Backspace right after a chip (or Delete right
 * before one) selects it whole, and a selection that touches part of a chip grows to cover it.
 * Returns null when nothing needs to change.
 */
export function selectionForEdit(text: string, start: number, end: number, key: "Backspace" | "Delete" | "insert"): [number, number] | null {
  const ranges = tokenRanges(text);
  if (start === end) {
    if (key === "Backspace") {
      const r = ranges.find((t) => t.end === start || (start > t.start && start < t.end));
      return r ? [r.start, r.end] : null;
    }
    if (key === "Delete") {
      const r = ranges.find((t) => t.start === start || (start > t.start && start < t.end));
      return r ? [r.start, r.end] : null;
    }
    const inside = ranges.find((t) => start > t.start && start < t.end);
    return inside ? [snapCaret(text, start), snapCaret(text, start)] : null;
  }
  let s = start;
  let e = end;
  for (const r of ranges) {
    if (r.start < s && r.end > s) s = r.start;
    if (r.start < e && r.end > e) e = r.end;
  }
  return s !== start || e !== end ? [s, e] : null;
}

/** Inserts a chip in place of the selection; returns the new text and where the caret goes. */
export function insertVariable(text: string, start: number, end: number, key: string, locale: Locale = "fr"): { text: string; caret: number } {
  const s = snapCaret(text, start);
  const e = Math.max(s, snapCaret(text, end));
  const token = tokenText(key, locale);
  return { text: text.slice(0, s) + token + text.slice(e), caret: s + token.length };
}

/** Stored template filled with the example values of the given language (preview). */
export function previewTemplate(stored: string, overrides: Record<string, string | null | undefined> = {}, locale: Locale = "fr"): string {
  return stored.replace(STORED_VARIABLE, (raw, key: string) => overrides[key] || (isKey(key) ? VOCABULARY[locale][key].example : ""));
}
