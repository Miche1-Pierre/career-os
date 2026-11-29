"use client";

import { useTranslations } from "next-intl";
import { Check, ChevronRight, Loader2, TriangleAlert } from "lucide-react";
import type { InboxStatus } from "@/lib/constants";
import { cn } from "@/lib/utils";

/**
 * The path of every import, in plain words: Importé → Analysé → À vérifier → Rangé. Shown on an item (where it stands)
 * and in the empty « À trier » page (how it works).
 */
export const PIPELINE_STEPS = ["imported", "analyzed", "review", "filed"] as const;
export type PipelineStep = (typeof PIPELINE_STEPS)[number];
type StepState = "done" | "current" | "running" | "skipped" | "failed" | "todo";

/** Where an inbox item stands. Without an assistant (or after a failure) the analysis is skipped: sorting by hand. */
export function pipelineStates(status: InboxStatus, analyzed: boolean): Record<PipelineStep, StepState> {
  if (status === "CONVERTED") return { imported: "done", analyzed: analyzed ? "done" : "skipped", review: "done", filed: "done" };
  if (status === "QUEUED" || status === "PROCESSING") return { imported: "done", analyzed: "running", review: "todo", filed: "todo" };
  if (status === "FAILED") return { imported: "done", analyzed: "failed", review: "current", filed: "todo" };
  return { imported: "done", analyzed: analyzed ? "done" : "skipped", review: "current", filed: "todo" };
}

export function PipelineSteps({ status, analyzed, className }: { status: InboxStatus; analyzed: boolean; className?: string }) {
  const t = useTranslations("inbox.pipeline");
  const states = pipelineStates(status, analyzed);
  return (
    <ol aria-label={t("label")} className={cn("flex items-center gap-1.5 sm:gap-2", className)}>
      {PIPELINE_STEPS.map((step, i) => {
        const state = states[step];
        return (
          <li key={step} className="flex min-w-0 items-center gap-1.5 sm:gap-2" aria-current={state === "current" || state === "running" ? "step" : undefined}>
            {i > 0 && <span aria-hidden className={cn("h-px w-3 shrink-0 sm:w-6", state === "todo" ? "bg-border" : "bg-highlight-300 dark:bg-highlight-700")} />}
            <StepDot state={state} index={i + 1} />
            {/* On a phone only the step in progress keeps its label; the others stay readable by screen readers. */}
            <span
              className={cn(
                "truncate text-xs",
                state === "current" || state === "running" ? "font-medium text-foreground" : cn("max-sm:sr-only", state === "todo" || state === "skipped" ? "text-faint" : "text-muted-foreground"),
              )}
            >
              {t(`steps.${step}`)}
              <span className="sr-only"> ({t(`states.${state}`)})</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function StepDot({ state, index }: { state: StepState; index: number }) {
  const base = "flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-medium tabular-nums";
  if (state === "done") return <span aria-hidden className={cn(base, "bg-highlight-50 text-highlight-700")}><Check className="size-3" /></span>;
  if (state === "running") return <span aria-hidden className={cn(base, "bg-highlight-50 text-highlight-700")}><Loader2 className="size-3 animate-spin" /></span>;
  if (state === "failed") return <span aria-hidden className={cn(base, "bg-warning-50 text-warning-700")}><TriangleAlert className="size-3" /></span>;
  if (state === "current") return <span aria-hidden className={cn(base, "bg-linear-to-b from-highlight-solid-from to-highlight-solid-to text-white")}>{index}</span>;
  return <span aria-hidden className={cn(base, "border border-dashed border-border text-faint", state === "todo" && "border-solid")}>{index}</span>;
}

/** The four steps explained, for the empty « À trier » page and the quick import dialog. */
export function PipelineExplainer({ className }: { className?: string }) {
  const t = useTranslations("inbox.pipeline");
  return (
    <ol className={cn("grid gap-3 text-left sm:grid-cols-4", className)}>
      {PIPELINE_STEPS.map((step, i) => (
        <li key={step} className="flex gap-2.5 sm:flex-col sm:gap-1.5">
          <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-highlight-50 text-xs font-medium text-highlight-700 tabular-nums">
            {i + 1}
          </span>
          <span className="min-w-0">
            <span className="block label-sm text-foreground">{t(`steps.${step}`)}</span>
            <span className="block copy-xs text-muted-foreground">{t(`explain.${step}`)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The four steps on one line, for the quick import dialog. */
export function PipelineInline({ className }: { className?: string }) {
  const t = useTranslations("inbox.pipeline");
  return (
    <ol aria-label={t("label")} className={cn("flex flex-wrap items-center gap-x-1.5 gap-y-1 label-xs text-foreground", className)}>
      {PIPELINE_STEPS.map((step, i) => (
        <li key={step} className="flex items-center gap-1.5">
          {i > 0 && <ChevronRight aria-hidden className="size-3 text-faint" />}
          <span aria-hidden className="flex size-4 items-center justify-center rounded-full bg-highlight-50 text-[10px] text-highlight-700 tabular-nums">
            {i + 1}
          </span>
          {t(`steps.${step}`)}
        </li>
      ))}
    </ol>
  );
}
