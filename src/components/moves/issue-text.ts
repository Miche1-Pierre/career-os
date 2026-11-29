"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { monthsBetween, type FitIssue } from "@/lib/relocation";
import type { ListingView } from "@/server/services/moves";

/** What the fit checks compare a listing with (the move's dates and housing budget). */
export interface IssueContext {
  arrivalDate: string | null;
  departureDate: string | null;
  housingTarget: number | null;
}

/**
 * Fit issues of a listing in the interface language. `listingFit` (src/lib/relocation.ts) writes its labels in French:
 * the sentence is rebuilt here from the issue's key and level and the listing's own data, the French label staying
 * the fallback for a case this list doesn't know.
 */
export function useIssueText(ctx: IssueContext) {
  const t = useTranslations("moves.issues");
  const { arrivalDate, departureDate, housingTarget } = ctx;

  const label = useCallback(
    (issue: FitIssue, l: ListingView): string => {
      switch (issue.key) {
        case "availability":
          if (issue.level === "ko" && l.availableFrom) return t("availability", { date: l.availableFrom });
          break;
        case "lease":
          if (issue.level === "unknown") return t("leaseUnknown");
          if (issue.level === "ko" && l.minLeaseMonths !== null && arrivalDate && departureDate) return t("lease", { months: l.minLeaseMonths, stay: monthsBetween(arrivalDate, departureDate) });
          break;
        case "furnished":
          return issue.level === "ko" ? t("unfurnished") : issue.level === "warn" ? t("semiFurnished") : t("furnishedUnknown");
        case "budget":
          if (issue.level === "unknown") return t("priceUnknown");
          if (l.total !== null && housingTarget) return t(issue.level === "ko" ? "overBudget" : "aboveBudget", { over: l.total - housingTarget });
          break;
        case "price":
          return t("tooCheap");
        case "distance":
          return t("far");
      }
      return issue.label;
    },
    [t, arrivalDate, departureDate, housingTarget],
  );

  /** The same unknowns, as things to ask in the first message ("À demander : …"). */
  const ask = useCallback(
    (issue: FitIssue): string => {
      if (issue.key === "lease") return t("askLease");
      if (issue.key === "furnished") return t("askFurnished");
      if (issue.key === "budget") return t("askPrice");
      return issue.label.replace(/\?$/, "").trim().toLowerCase();
    },
    [t],
  );

  return { label, ask };
}
