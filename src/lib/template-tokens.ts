/**
 * Email template variables shown as chips with human labels (« Nom de l’entreprise ») while the stored text keeps the
 * `{{organization}}` syntax that `renderTemplate`, Claude and the MCP server use.
 *
 * The editor is a plain <textarea> (native typing, selection, undo, spellcheck, IME): in its text a variable is its
 * label between two invisible zero-width marks, START + label + END. A backdrop drawn behind the textarea paints those
 * spans as chips; the marks take no room, so the text and the chips stay aligned. These helpers convert between the
 * two forms and keep a chip atomic (the caret never lands inside it; Backspace or Delete next to it removes it whole).
 * Pure and client-safe.
 */

export interface TemplateVariable {
  key: string;
  label: string;
  /** Example shown in the preview. */
  example: string;
}

export const TEMPLATE_VARIABLES: readonly TemplateVariable[] = [
  { key: "contactFirstName", label: "Prénom du contact", example: "Camille" },
  { key: "contactName", label: "Nom complet du contact", example: "Camille Martin" },
  { key: "title", label: "Intitulé du poste", example: "Product Manager" },
  { key: "organization", label: "Nom de l’entreprise", example: "Zefir" },
  { key: "appliedDate", label: "Date de candidature", example: "lundi 23 novembre 2026" },
  { key: "applyUrl", label: "Lien de l’offre", example: "https://zefir.example/offre" },
  { key: "userName", label: "Ton nom", example: "Alex Durand" },
  { key: "headline", label: "Ton titre", example: "Ingénieur produit" },
  { key: "userEmail", label: "Ton e-mail", example: "alex@example.com" },
  { key: "userPhone", label: "Ton téléphone", example: "06 12 34 56 78" },
  { key: "today", label: "Date du jour", example: "samedi 28 novembre 2026" },
];

/** Zero-width marks around a chip label in the editor text (WORD JOINER, ZERO WIDTH SPACE). */
export const TOKEN_START = "⁠";
export const TOKEN_END = "​";

const byKey = new Map(TEMPLATE_VARIABLES.map((v) => [v.key, v]));
const byLabel = new Map(TEMPLATE_VARIABLES.map((v) => [v.label, v]));

export function variableLabel(key: string): string | null {
  return byKey.get(key)?.label ?? null;
}

export function tokenText(key: string): string {
  const v = byKey.get(key);
  return v ? `${TOKEN_START}${v.label}${TOKEN_END}` : `{{${key}}}`;
}

const STORED_VARIABLE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
const EDITOR_TOKEN = new RegExp(`${TOKEN_START}([^${TOKEN_START}${TOKEN_END}\\n]*)${TOKEN_END}`, "g");

/** Stored text → editor text: known `{{key}}` become chips; unknown ones stay as typed. */
export function toEditorText(stored: string): string {
  return stored.replace(STORED_VARIABLE, (raw, key: string) => (byKey.has(key) ? tokenText(key) : raw));
}

/**
 * Editor text after any change → clean editor text: `{{key}}` typed or pasted become chips, and a chip whose label was
 * damaged (or a lone mark) turns back into plain text.
 */
export function normalizeEditorText(text: string): string {
  const withChips = toEditorText(text);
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
    const v = byLabel.get(label);
    return v ? `{{${v.key}}}` : label;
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
    const v = byLabel.get(m[1]);
    if (v) out.push({ start: m.index, end: m.index + m[0].length, key: v.key, label: v.label });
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
export function insertVariable(text: string, start: number, end: number, key: string): { text: string; caret: number } {
  const s = snapCaret(text, start);
  const e = Math.max(s, snapCaret(text, end));
  const token = tokenText(key);
  return { text: text.slice(0, s) + token + text.slice(e), caret: s + token.length };
}

/** Stored template filled with the example values (preview). */
export function previewTemplate(stored: string, overrides: Record<string, string | null | undefined> = {}): string {
  return stored.replace(STORED_VARIABLE, (raw, key: string) => overrides[key] || byKey.get(key)?.example || "");
}
