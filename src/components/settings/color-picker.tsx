"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { STAGE_COLORS, STAGE_COLOR_NAMES, type StageColor } from "@/lib/stage-colors";
import { cn } from "@/lib/utils";

/**
 * Round colour button opening a small palette. `defaultLabel` adds a first choice "back to the automatic colour"
 * (value null), shown with `defaultDot`.
 */
export function ColorPicker({
  value,
  onChange,
  label,
  dot,
  defaultLabel,
  defaultDot,
}: {
  value: string | null | undefined;
  onChange: (color: StageColor | null) => void;
  /** Accessible name of the trigger, e.g. « Couleur de Postulé ». */
  label: string;
  /** Classes of the dot currently shown. */
  dot: string;
  defaultLabel?: string;
  defaultDot?: string;
}) {
  const t = useTranslations("settings.colors");
  const [open, setOpen] = useState(false);
  const pick = (color: StageColor | null) => {
    setOpen(false);
    onChange(color);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={label} className="flex size-7 shrink-0 items-center justify-center rounded-lg outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring">
          <span className={cn("size-3 rounded-full ring-1 ring-black/5", dot)} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-2">
        <div role="radiogroup" aria-label={label} className="grid grid-cols-5 gap-1">
          {defaultLabel && (
            <button type="button" role="radio" aria-checked={!value} onClick={() => pick(null)} className="col-span-5 mb-1 flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-hover">
              <span className={cn("size-3 rounded-full", defaultDot)} />
              <span className="flex-1">{defaultLabel}</span>
              {!value && <Check className="size-4 text-muted-foreground" />}
            </button>
          )}
          {STAGE_COLOR_NAMES.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={value === c}
              aria-label={t(c)}
              title={t(c)}
              onClick={() => pick(c)}
              className="flex size-8 items-center justify-center rounded-lg hover:bg-hover"
            >
              <span className={cn("flex size-5 items-center justify-center rounded-full text-white", STAGE_COLORS[c].dot)}>{value === c && <Check className="size-3.5" />}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
