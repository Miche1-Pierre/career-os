"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormField } from "@/components/app/fields";
import { Flag } from "@/components/app/flag";
import { useAction } from "@/hooks/use-action";
import { addTrustedSourceAction, updateTrustedSourceAction } from "@/app/actions/trusted-sources";
import { guessNature, normalizeSourceUrl, SOURCE_CATEGORIES, SOURCE_NATURES, sourceDomain, TRUSTED_SOFT_LIMIT, type SourceCategory, type SourceNature } from "@/lib/trusted-sources";
import { normalizeText } from "@/lib/text";
import { cn } from "@/lib/utils";
import type { TrustedSource } from "@/server/services/trusted-sources";

export interface CountryOption {
  code: string;
  label: string;
}

/** Add or edit a trusted source. The name defaults to the site's address, the nature is deduced for government sites. */
export function SourceDialog({
  countries,
  initial,
  initialCountry,
  countOf,
  onClose,
  onSaved,
}: {
  countries: CountryOption[];
  initial: TrustedSource | null;
  initialCountry: string;
  countOf: (code: string) => number;
  onClose: () => void;
  onSaved: (country: string) => void;
}) {
  const t = useTranslations("sources.dialog");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const [url, setUrl] = useState(initial?.url ?? "");
  const [name, setName] = useState(initial?.name ?? "");
  const [country, setCountry] = useState(initial?.country ?? initialCountry);
  const [categories, setCategories] = useState<SourceCategory[]>((initial?.categories as SourceCategory[]) ?? []);
  const [nature, setNature] = useState<SourceNature | null>((initial?.nature as SourceNature) ?? null);
  const [note, setNote] = useState(initial?.note ?? "");
  const [error, setError] = useState<string | null>(null);

  const normalized = normalizeSourceUrl(url);
  const domain = normalized ? sourceDomain(normalized) : null;
  const effectiveNature: SourceNature = nature ?? (domain ? guessNature(domain) : null) ?? "OTHER";
  const crowded = !initial && countOf(country) >= TRUSTED_SOFT_LIMIT;
  const valid = !!normalized && categories.length > 0;

  const toggle = (c: SourceCategory) => setCategories((list) => (list.includes(c) ? list.filter((x) => x !== c) : [...list, c]));

  const submit = () => {
    if (!normalized) {
      setError(t("invalidUrl"));
      return;
    }
    if (!categories.length) {
      setError(t("noCategory"));
      return;
    }
    setError(null);
    const payload = { country, name: name.trim() || domain || normalized, url: normalized, categories, nature: effectiveNature, note: note.trim() || null };
    if (initial) {
      run(() => updateTrustedSourceAction(initial.id, payload), { success: t("updated"), onSuccess: () => onSaved(country), onError: setError });
    } else {
      run(() => addTrustedSourceAction(payload), {
        success: (d) => (!d.created ? t("alreadyThere") : d.restored ? t("restored") : t("added")),
        onSuccess: () => onSaved(country),
        onError: setError,
      });
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{initial ? t("editTitle") : t("addTitle")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <FormField label={t("url")} htmlFor="source-url" required>
            <Input id="source-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t("urlPlaceholder")} inputMode="url" autoComplete="off" autoFocus={!initial} />
          </FormField>
          <FormField label={t("name")} htmlFor="source-name" hint={!name.trim() && domain ? t("nameHint", { domain }) : undefined}>
            <Input id="source-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("namePlaceholder")} maxLength={120} />
          </FormField>
          <FormField label={t("country")}>
            <CountryPicker countries={countries} value={country} onChange={setCountry} />
          </FormField>
          <FormField label={t("usage")} required>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("usage")}>
              {SOURCE_CATEGORIES.map((c) => {
                const on = categories.includes(c);
                return (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(c)}
                    className={cn(
                      "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors",
                      on ? "border-transparent bg-highlight-50 text-highlight-700" : "border-border text-muted-foreground hover:bg-hover",
                    )}
                  >
                    {on && <Check className="size-3" />}
                    {tl(`sourceCategory.${c}`)}
                  </button>
                );
              })}
            </div>
          </FormField>
          <FormField label={t("nature")} hint={!nature && domain && guessNature(domain) ? t("natureHint") : undefined}>
            <Select value={effectiveNature} onValueChange={(v) => setNature(v as SourceNature)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SOURCE_NATURES.map((n) => (
                  <SelectItem key={n} value={n}>
                    {tl(`sourceNature.${n}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label={t("note")} htmlFor="source-note">
            <Textarea id="source-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("notePlaceholder")} maxLength={500} rows={2} />
          </FormField>
          {crowded && <p className="rounded-xl bg-info-50 px-3 py-2 copy-sm text-info-800">{t("crowded")}</p>}
          {error && <p className="copy-sm text-warning-700">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={!valid || pending}>
              {initial ? tc("save") : tc("add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CountryPicker({ countries, value, onChange }: { countries: CountryOption[]; value: string; onChange: (code: string) => void }) {
  const t = useTranslations("sources.dialog");
  const [open, setOpen] = useState(false);
  const current = countries.find((c) => c.code === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between font-normal">
          <span className="flex min-w-0 items-center gap-2">
            <Flag code={value} />
            <span className="truncate">{current?.label ?? value}</span>
          </span>
          <ChevronsUpDown className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder={t("searchCountry")} />
          <CommandList>
            <CommandEmpty>{t("noCountry")}</CommandEmpty>
            <CommandGroup>
              {countries.map((c) => (
                <CommandItem
                  key={c.code}
                  value={`${c.label} ${normalizeText(c.label)} ${c.code}`}
                  onSelect={() => {
                    onChange(c.code);
                    setOpen(false);
                  }}
                >
                  <Flag code={c.code} />
                  <span className="truncate">{c.label}</span>
                  {c.code === value && <Check className="ml-auto" />}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
