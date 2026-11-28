"use client";

import { useState } from "react";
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
import { CALENDAR_ERROR_MESSAGE } from "@/lib/calendar-sync";
import { formatInstant, formatRelativeInstant } from "@/lib/dates";
import type { CalendarSourceView } from "@/server/services/calendar-sources";
import { ColorSwatches } from "./color-swatches";

const count = (n: number) => (n === 0 ? "aucun événement" : n === 1 ? "1 événement" : `${n} événements`);

/** Status line of a calendar: when it was last updated, or why it could not be (calmly: the last copy stays). */
function Status({ calendar }: { calendar: CalendarSourceView }) {
  const { timezone, dateLocale } = useAppData();
  if (calendar.kind === "FILE") {
    return (
      <p className="copy-xs text-muted-foreground">
        Fichier importé le {formatInstant(calendar.createdAt, { timeZone: timezone, locale: dateLocale, withTime: false })} · {count(calendar.eventCount)}
      </p>
    );
  }
  if (calendar.lastError) {
    return (
      <p className="copy-xs text-warning-700">
        {CALENDAR_ERROR_MESSAGE[calendar.lastError]}{" "}
        {calendar.hasCopy && calendar.lastSuccessAt
          ? `Tu vois la version du ${formatInstant(calendar.lastSuccessAt, { timeZone: timezone, locale: dateLocale })}. Career OS réessaiera tout seul.`
          : "Career OS réessaiera tout seul."}
      </p>
    );
  }
  return (
    <p className="copy-xs text-muted-foreground">
      {calendar.lastSuccessAt ? `Mis à jour ${formatRelativeInstant(calendar.lastSuccessAt)}` : "Pas encore lu"} · {count(calendar.eventCount)}
    </p>
  );
}

function CalendarRow({ calendar, onVisibleChange }: { calendar: CalendarSourceView; onVisibleChange: (visible: boolean) => void }) {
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
    if (next !== calendar.name) void run(() => updateCalendarSourceAction(calendar.id, { name: next }), { success: "Nom enregistré" });
  };

  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex items-center gap-2">
        <Popover open={colorOpen} onOpenChange={setColorOpen}>
          <PopoverTrigger asChild>
            <button type="button" aria-label="Changer la couleur" title="Changer la couleur" className="size-5 shrink-0 rounded-full ring-offset-2 ring-offset-background outline-none focus-visible:ring-2 focus-visible:ring-highlight-400" style={{ backgroundColor: calendar.color }} />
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
          aria-label="Nom de l’agenda"
          className="h-8 min-w-0 flex-1"
        />
        <Switch checked={calendar.visible} onCheckedChange={onVisibleChange} aria-label={calendar.visible ? "Masquer cet agenda" : "Afficher cet agenda"} />
      </div>
      <div className="flex items-start gap-2 pl-7">
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="flex items-center gap-1.5 copy-xs text-muted-foreground">
            {calendar.kind === "URL" ? <Link2 className="size-3.5 shrink-0" /> : <FileText className="size-3.5 shrink-0" />}
            <span className="truncate">{calendar.kind === "URL" ? `Adresse de ${calendar.site ?? "l’agenda"}` : (calendar.fileName ?? "Fichier")}</span>
          </p>
          <Status calendar={calendar} />
        </div>
        {calendar.kind === "URL" && (
          <Button variant="ghost-secondary" size="icon-sm" aria-label="Mettre à jour" title="Mettre à jour" disabled={pending} onClick={() => run(() => refreshCalendarSourceAction(calendar.id), { success: (c) => (c.lastError ? "" : "Agenda à jour") })}>
            <RefreshCw className={pending ? "animate-spin" : undefined} />
          </Button>
        )}
        <Button
          variant="ghost-secondary"
          size="icon-sm"
          aria-label="Retirer cet agenda"
          title="Retirer cet agenda"
          disabled={pending}
          onClick={async () => {
            if (
              await confirm({
                title: `Retirer « ${calendar.name} » ?`,
                description: "Ses événements ne s’afficheront plus dans Career OS. Rien ne change dans ton agenda d’origine : tu pourras l’ajouter à nouveau.",
                confirmLabel: "Retirer",
                destructive: true,
              })
            )
              void run(() => removeCalendarSourceAction(calendar.id), { success: "Agenda retiré" });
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
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Mes agendas</SheetTitle>
          <SheetDescription>Les agendas ajoutés s’affichent dans le calendrier, en lecture seule. Rien ne change dans Google, Outlook ou Apple.</SheetDescription>
        </SheetHeader>
        <div className="space-y-4 px-4 pb-6">
          {calendars.length === 0 ? (
            <EmptyState icon={CalendarPlus} title="Aucun autre agenda" description="Ajoute ton agenda Google, Outlook ou Apple pour voir tes autres rendez-vous à côté de tes candidatures.">
              <Button variant="highlight" size="sm" onClick={onAdd}>
                <CalendarPlus /> Ajouter un agenda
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
                <CalendarPlus /> Ajouter un agenda
              </Button>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
