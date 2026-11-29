"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useSidebar } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { DATE_LOCALE, type Locale } from "@/i18n/locales";

interface UsageWindow {
  utilization: number;
  resetsAt: string | null;
}
type Usage = { available: true; fiveHour: UsageWindow | null; sevenDay: UsageWindow | null; plan: string | null } | { available: false; reason: string; apiKey?: boolean };

const REFRESH_MS = 120_000;

function tone(pct: number) {
  return pct >= 95 ? "bg-destructive" : pct >= 80 ? "bg-warning-500" : "bg-highlight-500";
}

type UsageT = ReturnType<typeof useTranslations<"app.usage">>;

function resetLabel(iso: string | null, t: UsageT, locale: Locale) {
  if (!iso) return "";
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString(DATE_LOCALE[locale], { hour: "2-digit", minute: "2-digit" });
  return sameDay ? t("resetAt", { time }) : t("resetOn", { day: d.toLocaleDateString(DATE_LOCALE[locale], { weekday: "long", day: "numeric", month: "short" }), time });
}

function Bar({ label, w }: { label: string; w: UsageWindow }) {
  const t = useTranslations("app.usage");
  const pct = Math.max(0, Math.min(100, Math.round(w.utilization)));
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>{label}</span>
        <span className="tabular-nums">{t("percent", { percent: pct })}</span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-muted-background">
        <div className={cn("h-full rounded-full transition-[width]", tone(pct))} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Claude subscription usage (5-hour session and week), refreshed every 2 minutes, with a warning near the limit. */
export function ClaudeUsage() {
  const t = useTranslations("app.usage");
  const locale = useLocale();
  const { state } = useSidebar();
  const [usage, setUsage] = useState<Usage | null>(null);
  const warned = useRef<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch("/api/v1/ai/usage");
        const body = (await res.json()) as { data?: Usage };
        if (!alive || !body.data) return;
        setUsage(body.data);
        if (body.data.available) {
          for (const [key, w] of [
            ["5h", body.data.fiveHour],
            ["7d", body.data.sevenDay],
          ] as const) {
            if (!w) continue;
            const level = w.utilization >= 95 ? "95" : w.utilization >= 80 ? "80" : null;
            if (level && !warned.current.has(`${key}:${level}:${w.resetsAt}`)) {
              warned.current.add(`${key}:${level}:${w.resetsAt}`);
              const percent = Math.round(w.utilization);
              toast.warning(key === "5h" ? t("warnSession", { percent }) : t("warnWeek", { percent }), { description: resetLabel(w.resetsAt, t, locale) });
            }
          }
        }
      } catch {
        /* offline: keep the last value */
      }
    };
    void load();
    const id = setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [t, locale]);

  if (state === "collapsed" || !usage) return null;
  if (!usage.available) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <p className="truncate px-2 text-[11px] text-faint">{usage.apiKey ? t("apiKey") : t("unavailable")}</p>
        </TooltipTrigger>
        <TooltipContent side="right" className="max-w-64">
          {usage.reason}
        </TooltipContent>
      </Tooltip>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="space-y-1.5 px-2 py-1">
          {usage.fiveHour && <Bar label={t("session")} w={usage.fiveHour} />}
          {usage.sevenDay && <Bar label={t("week")} w={usage.sevenDay} />}
        </div>
      </TooltipTrigger>
      <TooltipContent side="right" className="max-w-64 space-y-0.5">
        <p>{usage.plan ? t("planNamed", { plan: usage.plan }) : t("plan")}</p>
        {usage.fiveHour && <p>{t("sessionReset", { when: resetLabel(usage.fiveHour.resetsAt, t, locale) })}</p>}
        {usage.sevenDay && <p>{t("weekReset", { when: resetLabel(usage.sevenDay.resetsAt, t, locale) })}</p>}
      </TooltipContent>
    </Tooltip>
  );
}
