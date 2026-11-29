"use client";

import { useTranslations } from "next-intl";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { STAGE_CATEGORIES, type PipelineKey } from "@/lib/constants";
import { useStages } from "@/components/app/app-data";
import { cn } from "@/lib/utils";
import { stageTone } from "@/lib/stage-colors";

export function StageSelect({
  pipeline,
  value,
  onChange,
  size = "default",
  className,
  disabled,
}: {
  pipeline: PipelineKey;
  value: string | null | undefined;
  onChange: (key: string) => void;
  size?: "sm" | "default";
  className?: string;
  disabled?: boolean;
}) {
  const t = useTranslations();
  const stages = useStages(pipeline);
  const current = stages.find((s) => s.key === value);
  return (
    <Select value={value ?? undefined} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger size={size} className={cn("min-w-40", className)}>
        <SelectValue placeholder={t("applications.stageSelect.placeholder")}>
          {current && (
            <span className="flex items-center gap-2">
              <span className={cn("size-2 rounded-full", stageTone(current).dot)} />
              {current.label}
            </span>
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {STAGE_CATEGORIES.map((category, index) => {
          const items = stages.filter((s) => s.category === category);
          if (!items.length) return null;
          return (
            <SelectGroup key={category}>
              {index > 0 && <SelectSeparator />}
              <SelectLabel className="text-xs">{t(`labels.stageCategory.${category}`)}</SelectLabel>
              {items.map((s) => (
                <SelectItem key={s.id} value={s.key}>
                  <span className={cn("size-2 rounded-full", stageTone(s).dot)} />
                  {s.label}
                </SelectItem>
              ))}
            </SelectGroup>
          );
        })}
      </SelectContent>
    </Select>
  );
}
