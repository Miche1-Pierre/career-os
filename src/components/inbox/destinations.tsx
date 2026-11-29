"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2, Sparkles, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EntityCombobox, type ComboOption } from "@/components/app/entity-combobox";
import { FormField } from "@/components/app/fields";
import { useAction } from "@/hooks/use-action";
import { convertInboxToNoteAction } from "@/app/actions/inbox";
import type { OpportunityDraft } from "@/lib/capture-mapping";
import type { StoredCaptureResult } from "@/lib/capture-schema";
import type { InboxItem } from "@/server/db/schema";
import { cn } from "@/lib/utils";

/**
 * « Où ranger ça ? » — the places an inbox item can be filed into. Each destination is one entry of a list (see
 * `INBOX_DESTINATIONS` in capture-review.tsx): an icon, when the analysis points to it, and the form whose « Valider »
 * files the item. A new destination plugs in by adding its key here, its entry there, and its texts under
 * `inbox.destinations.<key>` in both languages.
 */
export const DESTINATION_KEYS = ["application", "timeline", "housing", "procedure", "contact", "organization"] as const;
export type DestinationKey = (typeof DESTINATION_KEYS)[number];

export interface MoveOption {
  id: string;
  title: string;
  city: string | null;
  country: string | null;
  currency: string;
}

/** Everything a destination form may need about the item being sorted. */
export interface DestinationContext {
  item: InboxItem;
  result: StoredCaptureResult | null;
  draft: OpportunityDraft | null;
  organizations: ComboOption[];
  opportunities: ComboOption[];
  moves: MoveOption[];
  /** Switches to another destination (e.g. an email that turns out to be a new opportunity). */
  select: (key: DestinationKey) => void;
}

export interface InboxDestination {
  key: DestinationKey;
  icon: LucideIcon;
  /** True when the analysis says the item belongs here (pre-selected, marked « Suggéré »). */
  suggested: (ctx: DestinationContext) => boolean;
  /** True when the place makes no sense for this person (e.g. paperwork without any installation). */
  hidden?: (ctx: DestinationContext) => boolean;
  render: (ctx: DestinationContext) => React.ReactNode;
}

export function DestinationPicker({
  destinations,
  ctx,
  value,
  onChange,
}: {
  destinations: InboxDestination[];
  ctx: DestinationContext;
  value: DestinationKey | null;
  onChange: (key: DestinationKey) => void;
}) {
  const t = useTranslations("inbox.destinations");
  return (
    <section className="space-y-2">
      <h2 className="heading-sm text-foreground">{t("title")}</h2>
      <div role="radiogroup" aria-label={t("title")} className="flex flex-wrap gap-2">
        {destinations.filter((d) => !d.hidden?.(ctx)).map((d) => {
          const active = value === d.key;
          const suggested = d.suggested(ctx);
          return (
            <button
              key={d.key}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(d.key)}
              className={cn(
                "flex items-center gap-2 rounded-xl border px-3 py-1.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active ? "border-foreground/40 bg-selected text-foreground" : "border-border text-muted-foreground hover:bg-hover hover:text-foreground",
              )}
            >
              <d.icon className="size-4 shrink-0" />
              {t(`${d.key}.title`)}
              {suggested && (
                <span className="inline-flex items-center gap-0.5 rounded-md bg-highlight-50 px-1 label-xs text-highlight-700">
                  <Sparkles className="size-3" aria-hidden />
                  {t("suggested")}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className="copy-xs text-muted-foreground">{value ? t(`${value}.description`) : t("pick")}</p>
    </section>
  );
}

/** The bar that ends every destination form: « Plus tard » and the one « Valider ». */
export function ValidateBar({ onValidate, disabled, pending, label }: { onValidate: () => void; disabled?: boolean; pending?: boolean; label?: string }) {
  const t = useTranslations("inbox.destinations");
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-separator pt-3">
      <p className="mr-auto copy-xs text-muted-foreground">{t("validateHint")}</p>
      <Button variant="highlight" onClick={onValidate} disabled={disabled || pending}>
        {pending && <Loader2 className="animate-spin" />}
        {label ?? t("validate")}
      </Button>
    </div>
  );
}

const EVENT_TYPES = ["NOTE", "EMAIL", "MESSAGE"] as const;

/**
 * Without an analysis: keeps the capture in the history of an application, as the note, email or message it is.
 * (With an analysis, the proposed actions of the email or note are shown instead.)
 */
export function AttachToApplication({ item, opportunities }: DestinationContext) {
  const router = useRouter();
  const t = useTranslations("inbox.destinations.timeline");
  const { run, pending } = useAction();
  const [target, setTarget] = useState<{ id: string | null; name: string | null }>({ id: null, name: null });
  const [type, setType] = useState<(typeof EVENT_TYPES)[number]>(item.kind === "EMAIL" ? "EMAIL" : item.kind === "MESSAGE" ? "MESSAGE" : "NOTE");
  const [title, setTitle] = useState(item.title ?? "");
  return (
    <div className="space-y-3 surface p-4">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <FormField label={t("application")} required>
          <EntityCombobox options={opportunities} value={target} onChange={setTarget} placeholder={t("pickApplication")} allowCreate={false} />
        </FormField>
        <FormField label={t("as")}>
          <Select value={type} onValueChange={(v) => setType(v as typeof type)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EVENT_TYPES.map((x) => (
                <SelectItem key={x} value={x}>
                  {t(`types.${x}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label={t("titleLabel")} htmlFor="attach-title" className="sm:col-span-2">
          <Input id="attach-title" value={title} onChange={(e) => setTitle(e.target.value)} />
        </FormField>
      </div>
      <ValidateBar
        pending={pending}
        disabled={!target.id}
        onValidate={() =>
          target.id &&
          run(() => convertInboxToNoteAction(item.id, { opportunityId: target.id, type, title: title.trim() || null }), {
            success: t("done"),
            onSuccess: () => router.push(`/applications/${target.id}?tab=timeline`),
          })
        }
      />
    </div>
  );
}
