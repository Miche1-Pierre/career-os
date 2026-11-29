"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CalendarPlus, FileText, Link2, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { EmptyState } from "@/components/app/empty-state";
import { useAppData } from "@/components/app/app-data";
import { useConfirm } from "@/components/app/confirm";
import { useAction } from "@/hooks/use-action";
import { refreshCalendarSourceAction, removeCalendarSourceAction, updateCalendarSourceAction } from "@/app/actions/calendar";
import { formatInstant, formatRelativeInstant } from "@/lib/dates";
import type { CalendarSourceView } from "@/server/services/calendar-sources";
import { ColorSwatches } from "./color-swatches";

/** Status line of a calendar: when it was last updated, or why it could not be (calmly: the last copy stays). */
function Status({ calendar }: { calendar: CalendarSourceView }) {
  const t = useTranslations("calendar");
  const locale = useLocale();
  const { timezone, dateLocale } = useAppData();
  const events = calendar.eventCount === 0 ? t("sheet.noEvents") : t("sheet.events", { count: calendar.eventCount });
  if (calendar.kind === "FILE") {
    return (
      <p className="copy-xs text-muted-foreground">
        {t("sheet.fileImported", { date: formatInstant(calendar.createdAt, { timeZone: timezone, locale: dateLocale, withTime: false }) })} · {events}
      </p>
    );
  }
  if (calendar.lastError) {
    return (
      <p className="copy-xs text-warning-700">
        {t(`errors.${calendar.lastError}`)}{" "}
        {calendar.hasCopy && calendar.lastSuccessAt ? t("sheet.seeVersion", { date: formatInstant(calendar.lastSuccessAt, { timeZone: timezone, locale: dateLocale }) }) : t("sheet.willRetry")}
      </p>
    );
  }
  return (
    <p className="copy-xs text-muted-foreground">
      {calendar.lastSuccessAt ? t("sheet.updated", { when: formatRelativeInstant(calendar.lastSuccessAt, new Date(), locale) }) : t("sheet.notRead")} · {events}
    </p>
  );
}

function CalendarRow({ calendar, onVisibleChange }: { calendar: CalendarSourceView; onVisibleChange: (visible: boolean) => void }) {
  const t = useTranslations("calendar.sheet");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [name, setName] = useState(calendar.name);
  const [colorOpen, setColorOpen] = useState(false);

  const saveName = () => {
    const next = name.replace(/\s+/g, " ").trim();
    if (!next) {
      setName(calendar.name);
      return;
    }
    if (next !== calendar.name) void run(() => updateCalendarSourceAction(calendar.id, { name: next }), { success: t("nameSaved") });
  };

  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex items-center gap-2">
        <Popover open={colorOpen} onOpenChange={setColorOpen}>
          <PopoverTrigger asChild>
            <button type="button" aria-label={t("changeColor")} title={t("changeColor")} className="size-5 shrink-0 rounded-full ring-offset-2 ring-offset-background outline-none focus-visible:ring-2 focus-visible:ring-highlight-400" style={{ backgroundColor: calendar.color }} />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-3">
            <ColorSwatches
              value={calendar.color}
              onChange={(color) => {
                setColorOpen(false);
                void run(() => updateCalendarSourceAction(calendar.id, { color }));
              }}
            />
          </PopoverContent>
        </Popover>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          maxLength={80}
          aria-label={t("nameAria")}
          className="h-8 min-w-0 flex-1"
        />
        <Switch checked={calendar.visible} onCheckedChange={onVisibleChange} aria-label={calendar.visible ? t("hide") : t("show")} />
      </div>
      <div className="flex items-start gap-2 pl-7">
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="flex items-center gap-1.5 copy-xs text-muted-foreground">
            {calendar.kind === "URL" ? <Link2 className="size-3.5 shrink-0" /> : <FileText className="size-3.5 shrink-0" />}
            <span className="truncate">{calendar.kind === "URL" ? (calendar.site ? t("addressFrom", { site: calendar.site }) : t("calendarAddress")) : (calendar.fileName ?? t("file"))}</span>
          </p>
          <Status calendar={calendar} />
        </div>
        {calendar.kind === "URL" && (
          <Button variant="ghost-secondary" size="icon-sm" aria-label={t("refresh")} title={t("refresh")} disabled={pending} onClick={() => run(() => refreshCalendarSourceAction(calendar.id), { success: (c) => (c.lastError ? "" : t("upToDate")) })}>
            <RefreshCw className={pending ? "animate-spin" : undefined} />
          </Button>
        )}
        <Button
          variant="ghost-secondary"
          size="icon-sm"
          aria-label={t("remove")}
          title={t("remove")}
          disabled={pending}
          onClick={async () => {
            if (
              await confirm({
                title: t("removeTitle", { name: calendar.name }),
                description: t("removeDescription"),
                confirmLabel: tc("remove"),
                destructive: true,
              })
            )
              void run(() => removeCalendarSourceAction(calendar.id), { success: t("removed") });
          }}
        >
          <Trash2 />
        </Button>
      </div>
    </li>
  );
}

/** « Mes agendas »: the other calendars added to Career OS (rename, color, show / hide, update, remove). */
export function CalendarsSheet({
  open,
  onOpenChange,
  calendars,
  onAdd,
  onVisibleChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  calendars: CalendarSourceView[];
  onAdd: () => void;
  onVisibleChange: (id: string, visible: boolean) => void;
}) {
  const t = useTranslations("calendar.sheet");
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{t("title")}</SheetTitle>
          <SheetDescription>{t("description")}</SheetDescription>
        </SheetHeader>
        <div className="space-y-4 px-4 pb-6">
          {calendars.length === 0 ? (
            <EmptyState icon={CalendarPlus} title={t("emptyTitle")} description={t("emptyDescription")}>
              <Button variant="highlight" size="sm" onClick={onAdd}>
                <CalendarPlus /> {t("add")}
              </Button>
            </EmptyState>
          ) : (
            <>
              <ul className="surface-list divide-y divide-separator">
                {calendars.map((c) => (
                  <CalendarRow key={`${c.id}:${c.name}`} calendar={c} onVisibleChange={(visible) => onVisibleChange(c.id, visible)} />
                ))}
              </ul>
              <Button variant="outline" size="sm" onClick={onAdd}>
                <CalendarPlus /> {t("add")}
              </Button>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
