import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { trustedOverview } from "@/server/services/trusted-sources";
import { listMoves } from "@/server/services/moves";
import { COUNTRY_CODES, countryLabel, EU_SCOPE, INT_SCOPE, isKnownScope } from "@/lib/trusted-sources";
import { countryCode } from "@/lib/procedures";
import { TrustedSourcesView } from "@/components/sources/trusted-sources-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sources");
  return { title: t("meta.title") };
}

export default async function SourcesPage({ searchParams }: { searchParams: Promise<{ country?: string }> }) {
  const { country } = await searchParams;
  const [groups, moves, locale, t] = await Promise.all([trustedOverview(), listMoves(), getLocale(), getTranslations("sources")]);
  // Country names in the interface language, from their codes (the European Union and "International" are scopes of
  // Career OS, named in the messages).
  let regions: Intl.DisplayNames | null = null;
  try {
    regions = new Intl.DisplayNames(locale, { type: "region" });
  } catch {
    regions = null;
  }
  const labelOf = (code: string) => {
    const c = code.toUpperCase();
    if (c === EU_SCOPE) return t("scope.EU");
    if (c === INT_SCOPE) return t("scope.INT");
    return regions?.of(c) ?? countryLabel(c);
  };
  // Opens on the asked country, else the destination of the latest installation, else France.
  const fromMove = moves.map((m) => countryCode(m.country)).find((c): c is string => !!c && isKnownScope(c)) ?? null;
  const initial = country && isKnownScope(country) ? country.toUpperCase() : (fromMove ?? (groups.some((g) => g.code === "FR") ? "FR" : (groups[0]?.code ?? "FR")));
  const countries = [EU_SCOPE, INT_SCOPE, ...COUNTRY_CODES].map((code) => ({ code, label: labelOf(code) })).sort((a, b) => a.label.localeCompare(b.label, locale));
  const localized = groups.map((g) => ({ ...g, label: labelOf(g.code) })).sort((a, b) => a.label.localeCompare(b.label, locale));
  return <TrustedSourcesView groups={JSON.parse(JSON.stringify(localized))} countries={countries} initialCountry={initial} />;
}
