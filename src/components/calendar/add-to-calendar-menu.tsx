"use client";

import { useTranslations } from "next-intl";
import { CalendarPlus, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { googleCalendarUrl, linkEventToIcs, outlookCalendarUrl, type CalendarLinkEvent } from "@/lib/calendar-links";
import { buildICS } from "@/lib/ics";
import { cn } from "@/lib/utils";

/** Downloads one event as a small .ics file (Apple Calendrier opens it directly, every app can import it). */
function downloadEvent(event: CalendarLinkEvent, uid: string, fileName: string) {
  const blob = new Blob([buildICS([linkEventToIcs(event, uid)], { name: event.title })], { type: "text/calendar;charset=utf-8" });
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/**
 * « Ajouter à mon agenda » for a single event: opens the event, already filled in, in Google Agenda or Outlook (the
 * user saves it there), or downloads it for Apple Calendrier and the others. No account is connected to Career OS.
 */
export function AddToCalendarMenu({ event, uid, label, className, align = "end" }: { event: CalendarLinkEvent; uid: string; label?: string; className?: string; align?: "start" | "end" }) {
  const t = useTranslations("calendar.addTo");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={label ? "outline" : "ghost-secondary"}
          size={label ? "sm" : "icon-sm"}
          className={cn(className)}
          aria-label={label ?? t("label")}
          title={label ? undefined : t("label")}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <CalendarPlus />
          {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-60" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuLabel>{t("label")}</DropdownMenuLabel>
        <DropdownMenuItem asChild>
          <a href={googleCalendarUrl(event)} target="_blank" rel="noopener noreferrer">
            {t("google")}
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={outlookCalendarUrl(event, "personal")} target="_blank" rel="noopener noreferrer">
            {t("outlookPersonal")}
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={outlookCalendarUrl(event, "work")} target="_blank" rel="noopener noreferrer">
            {t("outlookWork")}
          </a>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => downloadEvent(event, uid, t("fileName"))}>
          <Download /> {t("appleOrOther")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
