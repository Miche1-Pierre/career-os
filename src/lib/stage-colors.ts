/**
 * Colours a status (pipeline stage) can take. By default a stage wears the colour of its moment (category); the user
 * can pick another one in Paramètres → Statuts (stored in `pipeline_stages.color` as one of these names). Client-safe.
 */
import { STAGE_CATEGORY_META, type StageCategory } from "./constants";
import { stripAccents } from "./text";

export const STAGE_COLORS = {
  slate: { label: "Gris", badge: "bg-primary-100 text-primary-700 dark:bg-stone-800 dark:text-stone-300", dot: "bg-stone-400" },
  red: { label: "Rouge", badge: "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300", dot: "bg-rose-500" },
  orange: { label: "Orange", badge: "bg-orange-50 text-orange-700 dark:bg-orange-950 dark:text-orange-300", dot: "bg-orange-500" },
  amber: { label: "Jaune", badge: "bg-golden-50 text-golden-800 dark:bg-golden-950 dark:text-golden-300", dot: "bg-golden-500" },
  green: { label: "Vert", badge: "bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-300", dot: "bg-green-500" },
  teal: { label: "Émeraude", badge: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300", dot: "bg-emerald-500" },
  sky: { label: "Turquoise", badge: "bg-cyan-50 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300", dot: "bg-cyan-500" },
  blue: { label: "Bleu", badge: "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300", dot: "bg-blue-500" },
  violet: { label: "Violet", badge: "bg-violet-50 text-violet-700 dark:bg-violet-950 dark:text-violet-300", dot: "bg-violet-500" },
  pink: { label: "Rose", badge: "bg-pink-50 text-pink-700 dark:bg-pink-950 dark:text-pink-300", dot: "bg-pink-500" },
} as const;
export type StageColor = keyof typeof STAGE_COLORS;
export const STAGE_COLOR_NAMES = Object.keys(STAGE_COLORS) as StageColor[];

export function isStageColor(value: unknown): value is StageColor {
  return typeof value === "string" && value in STAGE_COLORS;
}

/** Chip and dot classes of a stage: its own colour when set, else the colour of its category. */
export function stageTone(stage: { category: StageCategory; color?: string | null }): { badge: string; dot: string } {
  if (isStageColor(stage.color)) return STAGE_COLORS[stage.color];
  const meta = STAGE_CATEGORY_META[stage.category];
  return { badge: meta.badge, dot: meta.dot };
}

/** Hidden technical key of a new status, from its name (« Étude de cas » → ETUDE_DE_CAS), unique in the pipeline. */
export function stageKeyFromLabel(label: string, existing: readonly string[]): string {
  const base =
    stripAccents(label)
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 50) || "ETAPE";
  const taken = new Set(existing);
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}_${i}`)) return `${base}_${i}`;
}
