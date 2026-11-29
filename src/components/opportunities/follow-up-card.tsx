"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CalendarPlus, Mail, MoreHorizontal, Pause, Play, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DueBadge } from "@/components/app/badges";
import { DateInput } from "@/components/app/fields";
import { useAppData } from "@/components/app/app-data";
import { useAction } from "@/hooks/use-action";
import { followUpAction } from "@/app/actions/opportunities";
import { formatISODate } from "@/lib/dates";
import type { OpportunityDetail } from "@/server/services/opportunities";
import { EmailDialog } from "./email-dialog";

export function FollowUpCard({ opp, closed, intervalLabel }: { opp: OpportunityDetail; closed: boolean; intervalLabel: string }) {
  const t = useTranslations("applications.followUp");
  const { dateLocale } = useAppData();
  const { run, pending } = useAction();
  const [emailOpen, setEmailOpen] = useState(false);
  const [date, setDate] = useState<string | null>(opp.nextFollowUpAt);
  const submitted = !!opp.appliedAt;
  const act = (action: Parameters<typeof followUpAction>[1], success: string) => run(() => followUpAction(opp.id, action), { success });

  return (
    <div className="surface px-4 py-3.5">
      <div className="mb-1.5 flex items-center justify-between heading-sm text-muted-foreground">
        <span>{t("title")}</span>
        {opp.followUpCount > 0 && <span className="text-xs font-medium tabular-nums">{t("sent", { count: opp.followUpCount })}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-base text-foreground">
        {closed ? (
          <span className="text-muted-foreground">{t("closed")}</span>
        ) : opp.followUpPaused ? (
          <span className="text-muted-foreground">{t("paused")}</span>
        ) : opp.nextFollowUpAt ? (
          <>
            {formatISODate(opp.nextFollowUpAt, "medium", dateLocale)}
            <DueBadge date={opp.nextFollowUpAt} />
          </>
        ) : (
          <span className="text-muted-foreground">{submitted ? t("noneScheduled") : t("afterApplying")}</span>
        )}
      </div>
      {!closed && submitted && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <Button size="xs" onClick={() => act({ action: "done" }, t("doneToast"))} disabled={pending}>
            <Send /> {t("done")}
          </Button>
          <Button size="xs" variant="outline" onClick={() => setEmailOpen(true)}>
            <Mail /> {t("draft")}
          </Button>
          <Popover>
            <PopoverTrigger asChild>
              <Button size="xs" variant="outline">
                <CalendarPlus /> {t("date")}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-64 space-y-2" align="start">
              <p className="text-xs text-muted-foreground">{t("scheduleTitle")}</p>
              <DateInput value={date} onChange={setDate} />
              <div className="flex flex-wrap gap-1">
                {[3, 5, 7, 10, 14, 30].map((d) => (
                  <Button key={d} size="xs" variant="secondary" onClick={() => act({ action: "schedule", days: d }, t("inDays", { days: d }))}>
                    {t("daysShort", { days: d })}
                  </Button>
                ))}
              </div>
              <Button size="sm" className="w-full" disabled={!date} onClick={() => date && act({ action: "schedule", date }, t("scheduled"))}>
                {t("saveDate")}
              </Button>
            </PopoverContent>
          </Popover>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label={t("moreOptions")}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>{t("snooze")}</DropdownMenuLabel>
              {[1, 3, 7].map((d) => (
                <DropdownMenuItem key={d} onClick={() => act({ action: "snooze", days: d }, t("snoozed", { days: d }))}>
                  {t("plusDays", { days: d })}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              {opp.followUpPaused ? (
                <DropdownMenuItem onClick={() => act({ action: "resume" }, t("resumed"))}>
                  <Play /> {t("resume")}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onClick={() => act({ action: "pause" }, t("pausedToast"))}>
                  <Pause /> {t("pause")}
                </DropdownMenuItem>
              )}
              {opp.nextFollowUpAt && <DropdownMenuItem onClick={() => act({ action: "clear" }, t("cleared"))}>{t("clear")}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      {!closed && <p className="mt-1.5 text-xs text-muted-foreground">{t("rule", { rule: intervalLabel })}</p>}
      {emailOpen && <EmailDialog opportunityId={opp.id} open={emailOpen} onOpenChange={setEmailOpen} onSent={() => act({ action: "done", channel: "EMAIL" }, t("saved"))} />}
    </div>
  );
}
