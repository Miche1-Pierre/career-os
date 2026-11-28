/**
 * Saved views and list filters in words: « Tag : International », « Pays : Suisse »… never raw keys. Pure and
 * client-safe (settings page, applications toolbar, tests).
 */
import type { ListFilters } from "./filters";
import { FAMILY_LABEL, OPPORTUNITY_TYPE_META, PRIORITY_META, STAGE_CATEGORY_META, sourceLabel, type OpportunityType, type Priority, type StageCategory } from "./constants";

export const SORT_LABEL: Record<string, string> = {
  updated: "Récemment modifiées",
  created: "Récemment ajoutées",
  priority: "Priorité",
  deadline: "Date limite",
  followup: "Prochaine relance",
  applied: "Date de candidature",
  organization: "Organisation",
  title: "Intitulé",
};

export interface FilterChip {
  /** Stable id: the filter and its value (used as React key and to remove one value). */
  id: string;
  field: keyof ListFilters;
  value?: string;
  label: string;
}

interface StageRef {
  key: string;
  label: string;
}

/** Each filter value as a short human chip, in the order of the toolbar. */
export function describeViewFilters(filters: ListFilters | null | undefined, stages: readonly StageRef[] = []): FilterChip[] {
  const f = filters ?? {};
  const out: FilterChip[] = [];
  const many = <T extends string>(field: keyof ListFilters, values: readonly T[] | undefined, title: string, label: (v: T) => string) => {
    for (const v of values ?? []) out.push({ id: `${field}:${v}`, field, value: v, label: `${title} : ${label(v)}` });
  };
  if (f.q?.trim()) out.push({ id: "q", field: "q", label: `Recherche : « ${f.q.trim()} »` });
  if (f.family) out.push({ id: "family", field: "family", label: FAMILY_LABEL[f.family] ?? f.family });
  many("categories", f.categories, "Statut", (c: StageCategory) => STAGE_CATEGORY_META[c]?.label ?? c);
  many("stages", f.stages, "Étape", (k) => stages.find((s) => s.key === k)?.label ?? humanizeKey(k));
  many("types", f.types, "Type", (t: OpportunityType) => OPPORTUNITY_TYPE_META[t]?.label ?? t);
  many("tags", f.tags, "Tag", (t) => t);
  many("sources", f.sources, "Source", (s) => sourceLabel(s));
  many("priorities", f.priorities, "Priorité", (p: Priority) => PRIORITY_META[p]?.label ?? p);
  many("countries", f.countries, "Pays", (c) => c);
  many("cities", f.cities, "Ville", (c) => c);
  if (f.includeClosed === false) out.push({ id: "closed", field: "includeClosed", label: "Sans les clôturées" });
  if (f.archived) out.push({ id: "archived", field: "archived", label: "Archivées" });
  if (f.sort) out.push({ id: "sort", field: "sort", label: `Tri : ${SORT_LABEL[f.sort] ?? f.sort}` });
  return out;
}

/** "HR_INTERVIEW" → "Hr interview": last resort for a stage that no longer exists. */
function humanizeKey(key: string): string {
  const words = key.toLowerCase().replace(/_/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : key;
}
