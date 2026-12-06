"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { Bike, ExternalLink, Footprints, LoaderCircle, TramFront, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ListIcon } from "@/components/app/sparkle";
import { useAppData } from "@/components/app/app-data";
import { COMMUTE_MODES, commuteCost, transitLineKind, type Commute, type CommuteMode, type ListingCommutes } from "@/lib/relocation";
import type { BudgetPlan } from "@/lib/relocation";
import { cn } from "@/lib/utils";
import { mapsDirections } from "./format";
import { useMoney } from "./use-money";

export const COMMUTE_ICON: Record<CommuteMode, LucideIcon> = { WALK: Footprints, BIKE: Bike, TRANSIT: TramFront };
const DIRECTIONS_MODE = { WALK: "walking", BIKE: "bicycling", TRANSIT: "transit" } as const;

/** The words of a commute in the interface language: mode, time (« ≈ » for an estimate), lines taken. */
export function useCommuteWords() {
  const t = useTranslations("moves.commute");
  const { dateLocale } = useAppData();
  const mode = useCallback((m: CommuteMode) => t(`mode.${m}`), [t]);
  const time = useCallback((c: Commute | null | undefined) => (c?.minutes == null ? null : t(c.source === "estimate" ? "minutesApprox" : "minutes", { count: c.minutes })), [t]);
  const lines = useCallback((c: Commute) => c.lines.map((l) => (l.name ? t("line", { kind: t(`kind.${transitLineKind(l.mode)}`), name: l.name }) : t(`kind.${transitLineKind(l.mode)}`))).join(" → "), [t]);
  const km = useCallback((n: number) => n.toLocaleString(dateLocale, { maximumFractionDigits: 1 }), [dateLocale]);
  return { t, mode, time, lines, km };
}

/**
 * The three times to work on one line (« 24 · 9 · 18 min » with icons), the chosen mode first and stronger: for the
 * housing table and cards.
 */
export function CommuteStrip({ commutes, mode, routing, className }: { commutes: ListingCommutes | null; mode: CommuteMode; routing?: boolean; className?: string }) {
  const { mode: modeLabel, time } = useCommuteWords();
  if (!commutes) return <span className="text-muted-foreground">–</span>;
  const order = [mode, ...COMMUTE_MODES.filter((m) => m !== mode)];
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-x-2 gap-y-0.5", className)}>
      {order.map((m, i) => {
        const Icon = COMMUTE_ICON[m];
        const c = commutes[m];
        const value = time(c);
        return (
          <span key={m} title={modeLabel(m)} className={cn("relative inline-flex items-center gap-1 whitespace-nowrap tabular-nums", i === 0 ? "font-medium text-foreground" : "text-xs text-muted-foreground")}>
            <Icon className={cn("shrink-0", i === 0 ? "size-3.5" : "size-3")} aria-hidden />
            <span className="sr-only">{modeLabel(m)}</span>
            {value ?? (c.source === "unknown" && routing ? <LoaderCircle className="size-3 animate-spin" aria-hidden /> : "–")}
          </span>
        );
      })}
    </span>
  );
}

/**
 * The ways to work from one listing, each with its time, what it costs each month and a link to the directions:
 * walking and cycling are free, public transport is the budget's monthly pass (or a price to check). Public transport
 * is never estimated: without a computed route it says so.
 */
export function CommutePanel({
  commutes,
  plan,
  currency,
  workAddress,
  address,
  routing,
  routingEnabled,
}: {
  commutes: ListingCommutes | null;
  plan: BudgetPlan;
  currency: string;
  workAddress: string | null;
  address: string | null;
  routing: boolean;
  routingEnabled: boolean;
}) {
  const { t, mode: modeLabel, time, lines, km } = useCommuteWords();
  const { money } = useMoney();
  if (!commutes) return <p className="copy-sm text-muted-foreground">{workAddress ? t("needAddress") : t("needWork")}</p>;
  const estimated = COMMUTE_MODES.some((m) => commutes[m].source === "estimate");

  const detail = (c: Commute) => {
    if (c.mode === "TRANSIT") {
      if (c.source === "route") return [lines(c), c.transfers === null ? null : c.transfers === 0 ? t("direct") : t("transfers", { count: c.transfers })].filter(Boolean).join(" · ");
      if (c.source === "none") return t("noTransit");
      return routing ? t("computing") : routingEnabled ? t("notYet") : t("routingOff");
    }
    if (c.km === null) return null;
    return c.source === "estimate" ? t("straightKm", { km: km(c.km) }) : t("km", { km: km(c.km) });
  };

  return (
    <div className="space-y-2">
      <ul className="surface-list">
        {COMMUTE_MODES.map((m) => {
          const c = commutes[m];
          const cost = commuteCost(m, plan);
          const value = time(c);
          const link = address && workAddress ? mapsDirections(address, workAddress, DIRECTIONS_MODE[m]) : null;
          return (
            <li key={m} className="flex items-center gap-3 px-3 py-2.5">
              <ListIcon icon={COMMUTE_ICON[m]} tone={m === "TRANSIT" ? "info" : m === "BIKE" ? "success" : undefined} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="label-sm text-foreground">{modeLabel(m)}</span>
                  <Badge size="sm" variant={cost.kind === "free" ? "success" : cost.kind === "pass" ? "default" : "outline"}>
                    {cost.kind === "free" ? t("free") : cost.kind === "pass" ? t("pass", { amount: money(cost.monthly, currency) }) : t("priceToCheck")}
                  </Badge>
                </div>
                <p className="copy-xs truncate text-muted-foreground">{detail(c)}</p>
              </div>
              <div className="shrink-0 text-right">
                <div className={cn("heading-lg tabular-nums", value ? "text-foreground" : "text-faint")}>
                  {value ?? (c.source === "unknown" && routing ? <LoaderCircle className="ml-auto size-4 animate-spin text-muted-foreground" aria-label={t("computing")} /> : "–")}
                </div>
                {link && (
                  <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 copy-xs text-highlight-600 hover:underline">
                    {t("directions")} <ExternalLink className="size-3" aria-hidden />
                  </a>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="space-y-1 copy-xs text-muted-foreground">
        {estimated && <p>{t("estimateNote")}</p>}
        <p>{plan.transitMonthly > 0 ? t("passNote") : t("passMissing")}</p>
        <p>{t("arrivalNote")}</p>
        {/* Attribution asked by OpenStreetMap / FOSSGIS (with a way to report a map error) and by Transitous. */}
        <p className="flex flex-wrap gap-x-3 gap-y-0.5">
          {(
            [
              ["creditsOsm", "https://www.openstreetmap.org/copyright"],
              ["creditsTransitous", "https://transitous.org/sources/"],
              ["creditsFix", "https://www.openstreetmap.org/fixthemap"],
            ] as const
          ).map(([key, href]) => (
            <span key={key}>
              {t.rich(key, {
                link: (chunks) => (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-foreground">
                    {chunks}
                  </a>
                ),
              })}
            </span>
          ))}
        </p>
      </div>
    </div>
  );
}
