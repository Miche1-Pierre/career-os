"use client";

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { cn } from "@/lib/utils";

/** Local copy of a value that resets when the value changes (e.g. a name being edited, then saved elsewhere). */
export function useSyncedState<T>(value: T): [T, (next: T) => void] {
  const [state, setState] = useState(value);
  const [prev, setPrev] = useState(value);
  if (!Object.is(prev, value)) {
    setPrev(value);
    setState(value);
  }
  return [state, setState];
}

/** Unit written next to a number (« 1 jour », « 3 jours », "0 days"), with the plural rules of the interface language. */
export function useUnit() {
  const locale = useLocale();
  const t = useTranslations("settings.units");
  return (unit: "day" | "dayBefore" | "dayAfter" | "followUp", n: number) => t(`${unit}.${new Intl.PluralRules(locale).select(n) === "one" ? "one" : "other"}`);
}

/** Small titled block inside a settings card. */
export function SettingGroup({ title, description, children, className }: { title: string; description?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-3", className)}>
      <div>
        <h3 className="heading-sm text-foreground">{title}</h3>
        {description && <p className="mt-0.5 copy-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  );
}

/** Whole number with its unit written next to it (« 7 jours »), never a bare number. */
export function UnitInput({
  value,
  onChange,
  unit,
  min = 0,
  max = 365,
  label,
  className,
}: {
  value: number;
  onChange: (value: number) => void;
  unit: string;
  min?: number;
  max?: number;
  /** Accessible name when no visible <label> points to the field. */
  label?: string;
  className?: string;
}) {
  return (
    <InputGroup className={cn("w-32 shrink-0", className)}>
      <InputGroupInput
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={Number.isFinite(value) ? value : ""}
        aria-label={label}
        onChange={(e) => {
          const n = e.target.value === "" ? min : Math.round(Number(e.target.value));
          onChange(Math.min(max, Math.max(min, Number.isFinite(n) ? n : min)));
        }}
        className="tabular-nums"
      />
      {unit && <InputGroupAddon align="inline-end">{unit}</InputGroupAddon>}
    </InputGroup>
  );
}

/** One line: what it is on the left, the control on the right (stacks on phones). */
export function SettingRow({ label, hint, children, className }: { label: string; hint?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6", className)}>
      <div className="min-w-0">
        <p className="label-sm text-foreground">{label}</p>
        {hint && <p className="mt-0.5 copy-xs text-muted-foreground">{hint}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

/** A switch with its label on the left, the whole line clickable. */
export function SwitchRow({ label, hint, checked, onCheckedChange, disabled, className }: { label: string; hint?: React.ReactNode; checked: boolean; onCheckedChange: (value: boolean) => void; disabled?: boolean; className?: string }) {
  const id = useId();
  return (
    <div className={cn("flex items-center justify-between gap-6 py-3", className)}>
      <div className="min-w-0">
        <Label htmlFor={id} className="label-sm text-foreground">
          {label}
        </Label>
        {hint && <p className="mt-0.5 copy-xs text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} />
    </div>
  );
}

/** Mutually exclusive options shown as buttons (a radio group for assistive technologies). */
export function ChoiceGroup<T extends string>({
  label,
  value,
  onChange,
  options,
  className,
  itemClassName,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: React.ReactNode; description?: React.ReactNode; icon?: React.ReactNode; style?: React.CSSProperties }[];
  className?: string;
  itemClassName?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("grid gap-2", className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={typeof o.label === "string" ? o.label : undefined}
            onClick={() => onChange(o.value)}
            style={o.style}
            className={cn(
              "flex min-w-0 flex-col items-center gap-1.5 rounded-xl border p-3 text-center text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active ? "border-highlight-500 bg-highlight-50 text-foreground" : "border-border bg-background text-muted-foreground hover:bg-hover hover:text-foreground",
              itemClassName,
            )}
          >
            {o.icon}
            <span className={cn("max-w-full label-sm break-words", active && "text-foreground")}>{o.label}</span>
            {o.description && <span className="copy-xs text-muted-foreground">{o.description}</span>}
          </button>
        );
      })}
    </div>
  );
}
