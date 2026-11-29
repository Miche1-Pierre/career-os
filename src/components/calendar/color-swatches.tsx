"use client";

import { useTranslations } from "next-intl";
import { Check } from "lucide-react";
import { CALENDAR_COLORS } from "@/lib/calendar-sync";
import { cn } from "@/lib/utils";

/** Name of each offered color in messages (`calendar.colors`). */
const COLOR_KEY = {
  "#2563eb": "blue",
  "#16a34a": "green",
  "#dc2626": "red",
  "#d97706": "orange",
  "#7c3aed": "violet",
  "#db2777": "pink",
  "#0891b2": "teal",
  "#78716c": "gray",
} as const satisfies Record<(typeof CALENDAR_COLORS)[number]["value"], string>;

/** The colors offered for another calendar. */
export function ColorSwatches({ value, onChange, className }: { value: string; onChange: (color: string) => void; className?: string }) {
  const t = useTranslations("calendar.colors");
  return (
    <div role="radiogroup" aria-label={t("label")} className={cn("flex flex-wrap gap-1.5", className)}>
      {CALENDAR_COLORS.map((c) => {
        const selected = c.value.toLowerCase() === value.toLowerCase();
        const name = t(COLOR_KEY[c.value]);
        return (
          <button
            key={c.value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={name}
            title={name}
            onClick={() => onChange(c.value)}
            className={cn("flex size-7 items-center justify-center rounded-full ring-offset-2 ring-offset-background transition-shadow outline-none focus-visible:ring-2 focus-visible:ring-highlight-400", selected && "ring-2 ring-foreground/40")}
            style={{ backgroundColor: c.value }}
          >
            {selected && <Check className="size-3.5 text-white" />}
          </button>
        );
      })}
    </div>
  );
}
