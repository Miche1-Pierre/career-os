"use client";

import { Check } from "lucide-react";
import { CALENDAR_COLORS } from "@/lib/calendar-sync";
import { cn } from "@/lib/utils";

/** The colors offered for another calendar. */
export function ColorSwatches({ value, onChange, className }: { value: string; onChange: (color: string) => void; className?: string }) {
  return (
    <div role="radiogroup" aria-label="Couleur" className={cn("flex flex-wrap gap-1.5", className)}>
      {CALENDAR_COLORS.map((c) => {
        const selected = c.value.toLowerCase() === value.toLowerCase();
        return (
          <button
            key={c.value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={c.label}
            title={c.label}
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
