/** Goals in words (Paramètres → Objectifs). Client-safe. */

export const GOAL_METRICS = [
  { value: "APPLICATIONS_SENT", label: "Candidatures envoyées", one: "candidature envoyée", many: "candidatures envoyées" },
  { value: "OPPORTUNITIES_ADDED", label: "Offres ajoutées", one: "offre ajoutée", many: "offres ajoutées" },
  { value: "INTERVIEWS", label: "Entretiens", one: "entretien", many: "entretiens" },
  { value: "FOLLOW_UPS", label: "Relances envoyées", one: "relance envoyée", many: "relances envoyées" },
] as const;

export const GOAL_PERIODS = [
  { value: "WEEK", label: "Semaine", per: "par semaine" },
  { value: "MONTH", label: "Mois", per: "par mois" },
  { value: "QUARTER", label: "Trimestre", per: "par trimestre" },
] as const;

/** « 20 candidatures envoyées par mois », the title when the person leaves it empty. */
export function goalTitle(metric: string, target: number, period: string): string {
  const m = GOAL_METRICS.find((x) => x.value === metric);
  const p = GOAL_PERIODS.find((x) => x.value === period);
  if (!m || !p) return `${target}`;
  return `${target} ${target <= 1 ? m.one : m.many} ${p.per}`;
}
