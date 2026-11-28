import type { Metadata } from "next";
import { trustedOverview } from "@/server/services/trusted-sources";
import { listMoves } from "@/server/services/moves";
import { COUNTRY_CODES, countryLabel, EU_SCOPE, INT_SCOPE, isKnownScope } from "@/lib/trusted-sources";
import { countryCode } from "@/lib/procedures";
import { TrustedSourcesView } from "@/components/sources/trusted-sources-view";

export const metadata: Metadata = { title: "Sources fiables" };

export default async function SourcesPage({ searchParams }: { searchParams: Promise<{ country?: string }> }) {
  const { country } = await searchParams;
  const [groups, moves] = await Promise.all([trustedOverview(), listMoves()]);
  // Opens on the asked country, else the destination of the latest installation, else France.
  const fromMove = moves.map((m) => countryCode(m.country)).find((c): c is string => !!c && isKnownScope(c)) ?? null;
  const initial = country && isKnownScope(country) ? country.toUpperCase() : (fromMove ?? (groups.some((g) => g.code === "FR") ? "FR" : (groups[0]?.code ?? "FR")));
  const countries = [EU_SCOPE, INT_SCOPE, ...COUNTRY_CODES].map((code) => ({ code, label: countryLabel(code) })).sort((a, b) => a.label.localeCompare(b.label, "fr"));
  return <TrustedSourcesView groups={JSON.parse(JSON.stringify(groups))} countries={countries} initialCountry={initial} />;
}
