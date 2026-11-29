"use client";

import { useLocale } from "next-intl";
import { cn } from "@/lib/utils";

const QUOTES: Record<string, [string, string]> = { fr: ["« ", " »"], en: ["“", "”"] };

/**
 * What the user clicks in another app, quoted the way each language does: « Paramètres » in French, “Settings” in
 * English. Used as the `<b>` tag of the step-by-step messages.
 */
export function UiLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  const [open, close] = QUOTES[useLocale()] ?? QUOTES.en;
  return (
    <span className={cn("font-medium", className)}>
      {open}
      {children}
      {close}
    </span>
  );
}
