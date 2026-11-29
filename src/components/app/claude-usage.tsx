"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useSidebar } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { DATE_LOCALE, type Locale } from "@/i18n/locales";
import { USAGE_WARNED_STORAGE_KEY, levelToWarn, parseWarned, recordWarning, type UsageWindowKey, type WarnedEntry } from "@/lib/usage-warnings";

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

/** Warnings already shown, shared by every page and window of the app (storage can be missing: then kept in memory). */
function readWarned(fallback: WarnedEntry[]): WarnedEntry[] {
  try {
    return parseWarned(window.localStorage.getItem(USAGE_WARNED_STORAGE_KEY));
  } catch {
    return fallback;
  }
}

function writeWarned(entries: WarnedEntry[]) {
  try {
    window.localStorage.setItem(USAGE_WARNED_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    /* private mode or blocked storage: the in-memory copy is used */
  }
}

/**
 * Claude subscription usage (5-hour session and week), refreshed every 2 minutes. Near the limit, one toast per
 * threshold (80 %, 95 %) and per usage window, never repeated on navigation or reload; past 95 % the meter itself says
 * when it resets.
 */
export function ClaudeUsage() {
  const t = useTranslations("app.usage");
  const locale = useLocale();
  const { state } = useSidebar();
  const [usage, setUsage] = useState<Usage | null>(null);
  const memory = useRef<WarnedEntry[]>([]);
  // The latest texts, without restarting the polling when they change.
  const texts = useRef({ t, locale });
  useEffect(() => {
    texts.current = { t, locale };
  }, [t, locale]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch("/api/v1/ai/usage");
        const body = (await res.json()) as { data?: Usage };
        if (!alive || !body.data) return;
        setUsage(body.data);
        if (!body.data.available) return;
        const now = Date.now();
        let entries = readWarned(memory.current);
        for (const [key, w] of [
          ["5h", body.data.fiveHour],
          ["7d", body.data.sevenDay],
        ] as [UsageWindowKey, UsageWindow | null][]) {
          if (!w) continue;
          const resetsAt = w.resetsAt ? new Date(w.resetsAt).getTime() : null;
          const level = levelToWarn(entries, key, w.utilization, Number.isFinite(resetsAt) ? resetsAt : null, now);
          if (!level) continue;
          entries = recordWarning(entries, { window: key, level, resetsAt: Number.isFinite(resetsAt) ? resetsAt : null, at: now }, now);
          const { t: tt, locale: lang } = texts.current;
          const percent = Math.min(100, Math.round(w.utilization));
          toast.warning(key === "5h" ? tt("warnSession", { percent }) : tt("warnWeek", { percent }), { id: `claude-usage-${key}`, description: resetLabel(w.resetsAt, tt, lang), duration: 8000 });
        }
        memory.current = entries;
        writeWarned(entries);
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
  }, []);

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
  // Past 95 %, the meter says it calmly (instead of repeating toasts): the window closest to its limit, and when it resets.
  const limited = [usage.fiveHour, usage.sevenDay].filter((w): w is UsageWindow => !!w && w.utilization >= 95).sort((a, b) => b.utilization - a.utilization)[0];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="space-y-1.5 px-2 py-1">
          {usage.fiveHour && <Bar label={t("session")} w={usage.fiveHour} />}
          {usage.sevenDay && <Bar label={t("week")} w={usage.sevenDay} />}
          {limited && (
            <p role="status" className="text-[11px] leading-snug text-info-800">
              {limited.utilization >= 100 ? t("limitReached") : t("limitNear")}
              {limited.resetsAt ? ` · ${resetLabel(limited.resetsAt, t, locale)}` : ""}
            </p>
          )}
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
