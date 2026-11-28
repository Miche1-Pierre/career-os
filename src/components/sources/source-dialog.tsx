"use client";

import { useState } from "react";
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
import { guessNature, normalizeSourceUrl, SOURCE_CATEGORIES, SOURCE_CATEGORY_LABEL, SOURCE_NATURE_LABEL, SOURCE_NATURES, sourceDomain, TRUSTED_SOFT_LIMIT, type SourceCategory, type SourceNature } from "@/lib/trusted-sources";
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
      setError("Cette adresse ne ressemble pas à un site web. Exemple : francetravail.fr");
      return;
    }
    if (!categories.length) {
      setError("Choisis au moins un usage.");
      return;
    }
    setError(null);
    const payload = { country, name: name.trim() || domain || normalized, url: normalized, categories, nature: effectiveNature, note: note.trim() || null };
    if (initial) {
      run(() => updateTrustedSourceAction(initial.id, payload), { success: "Source modifiée", onSuccess: () => onSaved(country), onError: setError });
    } else {
      run(() => addTrustedSourceAction(payload), {
        success: (d) => (!d.created ? "Ce site est déjà dans ta liste pour ce pays" : d.restored ? "Source remise dans ta liste" : "Source ajoutée"),
        onSuccess: () => onSaved(country),
        onError: setError,
      });
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{initial ? "Modifier la source" : "Ajouter une source fiable"}</DialogTitle>
          <DialogDescription>Un site que tu juges sûr pour ce pays. Les recherches et l’assistant le liront avant le reste du web.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <FormField label="Adresse du site" htmlFor="source-url" required>
            <Input id="source-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="francetravail.fr" inputMode="url" autoComplete="off" autoFocus={!initial} />
          </FormField>
          <FormField label="Nom" htmlFor="source-name" hint={!name.trim() && domain ? `Sans nom, on garde l’adresse : ${domain}` : undefined}>
            <Input id="source-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="France Travail" maxLength={120} />
          </FormField>
          <FormField label="Pays">
            <CountryPicker countries={countries} value={country} onChange={setCountry} />
          </FormField>
          <FormField label="À quoi il sert" required>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="À quoi il sert">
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
                    {SOURCE_CATEGORY_LABEL[c]}
                  </button>
                );
              })}
            </div>
          </FormField>
          <FormField label="Nature du site" hint={!nature && domain && guessNature(domain) ? "Adresse gouvernementale reconnue : marquée comme site officiel." : undefined}>
            <Select value={effectiveNature} onValueChange={(v) => setNature(v as SourceNature)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SOURCE_NATURES.map((n) => (
                  <SelectItem key={n} value={n}>
                    {SOURCE_NATURE_LABEL[n]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label="Note" htmlFor="source-note">
            <Textarea id="source-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Pourquoi tu lui fais confiance, ce qu’on y trouve…" maxLength={500} rows={2} />
          </FormField>
          {crowded && <p className="rounded-xl bg-info-50 px-3 py-2 copy-sm text-info-800">Ce pays a déjà une belle liste. Tu peux ajouter celle-ci, et peut-être retirer une source qui te sert moins.</p>}
          {error && <p className="copy-sm text-warning-700">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" disabled={!valid || pending}>
              {initial ? "Enregistrer" : "Ajouter"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CountryPicker({ countries, value, onChange }: { countries: CountryOption[]; value: string; onChange: (code: string) => void }) {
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
          <CommandInput placeholder="Chercher un pays…" />
          <CommandList>
            <CommandEmpty>Aucun pays ne correspond.</CommandEmpty>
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
