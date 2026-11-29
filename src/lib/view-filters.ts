/**
 * Saved views and list filters as chips, one per filter value, in the order of the toolbar. The settings page words
 * them in the interface language (messages `settings.views.chips.*`): never raw keys. Pure and client-safe.
 */
import type { ListFilters } from "./filters";

export interface FilterChip {
  /** Stable id: the filter and its value (used as React key and to remove one value). */
  id: string;
  field: keyof ListFilters;
  value?: string;
}

export function describeViewFilters(filters: ListFilters | null | undefined): FilterChip[] {
  const f = filters ?? {};
  const out: FilterChip[] = [];
  const many = (field: keyof ListFilters, values: readonly string[] | undefined) => {
    for (const v of values ?? []) out.push({ id: `${field}:${v}`, field, value: v });
  };
  if (f.q?.trim()) out.push({ id: "q", field: "q", value: f.q.trim() });
  if (f.family) out.push({ id: "family", field: "family", value: f.family });
  many("categories", f.categories);
  many("stages", f.stages);
  many("types", f.types);
  many("tags", f.tags);
  many("sources", f.sources);
  many("priorities", f.priorities);
  many("countries", f.countries);
  many("cities", f.cities);
  if (f.includeClosed === false) out.push({ id: "closed", field: "includeClosed" });
  if (f.archived) out.push({ id: "archived", field: "archived" });
  if (f.sort) out.push({ id: "sort", field: "sort", value: f.sort });
  return out;
}
