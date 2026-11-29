"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DateInput, FormField, NumberInput } from "@/components/app/fields";
import { useAppData } from "@/components/app/app-data";
import { ProvenanceMark } from "@/components/app/badges";
import { useAction } from "@/hooks/use-action";
import { convertInboxToListingAction } from "@/app/actions/inbox";
import { emptyListingDraft, listingDraftFromCapture, type ListingDraft } from "@/lib/capture-mapping";
import { FURNISHED, HOUSING_TYPES, type Furnished, type HousingType, type ListingContacts } from "@/lib/relocation";
import type { FieldProvenance } from "@/lib/schemas";
import { withScheme } from "@/lib/text";
import { ValidateBar, type DestinationContext } from "./destinations";

const NEW_MOVE = "__new__";

/**
 * A housing listing filed into an installation project (« Installation »): the move is picked, or created on the way
 * from the city of the listing. Values read by the assistant carry their provenance mark until edited.
 */
export function HousingDestination({ item, result, moves }: DestinationContext) {
  const router = useRouter();
  const t = useTranslations("inbox.destinations.housing");
  const tf = useTranslations("moves.listingForm");
  const tm = useTranslations("moves.form");
  const tfu = useTranslations("moves.furnished");
  const tl = useTranslations("labels");
  const { currency: userCurrency } = useAppData();
  const { run, pending } = useAction();
  const fromAi = result ? listingDraftFromCapture(result, item, { by: item.resultMeta?.by === "CLAUDE" ? "CLAUDE" : "AI" }) : null;
  const [f, setF] = useState<ListingDraft>(() => fromAi?.listing ?? emptyListingDraft(item));
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [chargesInclude, setChargesInclude] = useState((fromAi?.listing.chargesInclude ?? []).join(", "));
  const [moveId, setMoveId] = useState<string>(() => fromAi?.matchedMoveId ?? (moves.length === 1 ? moves[0].id : moves.length === 0 ? NEW_MOVE : ""));
  const city = fromAi?.city ?? null;
  const [newMove, setNewMove] = useState({ title: city ? t("newMoveTitle", { city }) : "", city: city ?? "", country: fromAi?.country ?? "" });

  const set = <K extends keyof ListingDraft>(key: K, value: ListingDraft[K]) => {
    setF((s) => ({ ...s, [key]: value }));
    setTouched((s) => new Set(s).add(key));
  };
  const setContact = (key: keyof ListingContacts, value: string) => {
    setF((s) => ({ ...s, contacts: { ...s.contacts, [key]: value || null } }));
    setTouched((s) => new Set(s).add("contacts"));
  };
  const prov = (key: string): FieldProvenance | null => (touched.has(key) ? null : (fromAi?.provenance[key] ?? null));
  const move = moves.find((m) => m.id === moveId);
  const currency = move?.currency ?? result?.housing?.currency ?? userCurrency;
  const creatingMove = moveId === NEW_MOVE;
  const ready = !!f.title.trim() && (creatingMove ? !!newMove.title.trim() : !!move);

  const validate = () => {
    const provenance = Object.fromEntries(Object.entries(fromAi?.provenance ?? {}).filter(([key]) => !touched.has(key)));
    const listing = {
      ...f,
      title: f.title.trim(),
      url: withScheme(f.url),
      charges: f.allInclusive && f.charges === null ? 0 : f.charges,
      chargesInclude: chargesInclude
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      contacts: Object.fromEntries(Object.entries(f.contacts).filter(([, v]) => v)),
      notes: f.notes?.trim() || null,
      provenance,
    };
    run(
      () =>
        convertInboxToListingAction(item.id, {
          moveId: creatingMove ? null : moveId,
          newMove: creatingMove ? { title: newMove.title.trim(), city: newMove.city.trim() || null, country: newMove.country.trim() || null } : null,
          listing,
        }),
      {
        success: (r) => (r.created ? t("done", { move: creatingMove ? newMove.title.trim() : (move?.title ?? "") }) : t("updated")),
        onSuccess: (r) => router.push(`/moves/${r.moveId}?listing=${r.listingId}`),
      },
    );
  };

  return (
    <div className="space-y-5 surface p-4">
      <section className="space-y-3">
        <FormField label={t("move")} required hint={moves.length === 0 ? t("noMoveYet") : fromAi?.matchedMoveId && moveId === fromAi.matchedMoveId ? t("moveMatched") : undefined}>
          <Select value={moveId || undefined} onValueChange={setMoveId}>
            <SelectTrigger className="w-full sm:w-96">
              <SelectValue placeholder={t("pickMove")} />
            </SelectTrigger>
            <SelectContent>
              {moves.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.title}
                  {m.city ? <span className="text-muted-foreground"> · {m.city}</span> : null}
                </SelectItem>
              ))}
              <SelectItem value={NEW_MOVE}>
                <Plus className="size-3.5" /> {t("newMove")}
              </SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        {creatingMove && (
          <div className="grid gap-3 rounded-xl border border-separator p-3 sm:grid-cols-3">
            <FormField label={tm("name")} htmlFor="hm-title" required>
              <Input id="hm-title" value={newMove.title} onChange={(e) => setNewMove((s) => ({ ...s, title: e.target.value }))} placeholder={tm("namePlaceholder")} />
            </FormField>
            <FormField label={tm("city")} htmlFor="hm-city">
              <Input id="hm-city" value={newMove.city} onChange={(e) => setNewMove((s) => ({ ...s, city: e.target.value }))} placeholder={tm("cityPlaceholder")} />
            </FormField>
            <FormField label={tm("country")} htmlFor="hm-country">
              <Input id="hm-country" value={newMove.country} onChange={(e) => setNewMove((s) => ({ ...s, country: e.target.value }))} />
            </FormField>
          </div>
        )}
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        <FormField label={tf("title")} htmlFor="hl-title" required className="sm:col-span-2" provenance={prov("title")}>
          <Input id="hl-title" value={f.title} onChange={(e) => set("title", e.target.value)} placeholder={tf("titlePlaceholder")} />
        </FormField>
        <FormField label={tf("url")} htmlFor="hl-url" className="sm:col-span-2" provenance={prov("url")}>
          <Input id="hl-url" value={f.url ?? ""} onChange={(e) => set("url", e.target.value || null)} placeholder="https://…" />
        </FormField>
        <FormField label={tf("type")} provenance={prov("type")}>
          <Select value={f.type ?? "none"} onValueChange={(v) => set("type", v === "none" ? null : (v as HousingType))}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{tf("notSpecified")}</SelectItem>
              {HOUSING_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {tl(`housingType.${type}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label={tf("furnished")} provenance={prov("furnished")}>
          <Select value={f.furnished} onValueChange={(v) => set("furnished", v as Furnished)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FURNISHED.map((x) => (
                <SelectItem key={x} value={x}>
                  {tfu(x)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      </section>

      <section className="space-y-3">
        <h3 className="heading-sm text-foreground">{tf("cost", { currency })}</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField label={tf("rent")} htmlFor="hl-rent" provenance={prov("rent")}>
            <NumberInput id="hl-rent" value={f.rent} onChange={(v) => set("rent", v)} />
          </FormField>
          <FormField label={tf("charges")} htmlFor="hl-charges" provenance={prov("charges")}>
            <NumberInput id="hl-charges" value={f.charges} onChange={(v) => set("charges", v)} />
          </FormField>
          <div className="flex items-end gap-2 pb-2">
            <Switch id="hl-allin" checked={f.allInclusive} onCheckedChange={(v) => set("allInclusive", v)} />
            <label htmlFor="hl-allin" className="text-sm">
              {tf("allInclusive")}
            </label>
          </div>
          <FormField label={tf("chargesInclude")} htmlFor="hl-incl" className="sm:col-span-3" provenance={prov("chargesInclude")}>
            <Input id="hl-incl" value={chargesInclude} onChange={(e) => (setChargesInclude(e.target.value), setTouched((s) => new Set(s).add("chargesInclude")))} placeholder={tf("chargesIncludePlaceholder")} />
          </FormField>
          <FormField label={tf("deposit")} htmlFor="hl-dep" provenance={prov("deposit")}>
            <NumberInput id="hl-dep" value={f.deposit} onChange={(v) => set("deposit", v)} />
          </FormField>
          <FormField label={tf("depositText")} htmlFor="hl-dept" className="sm:col-span-2" provenance={prov("depositText")}>
            <Input id="hl-dept" value={f.depositText ?? ""} onChange={(e) => set("depositText", e.target.value || null)} placeholder={tf("depositTextPlaceholder")} />
          </FormField>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="heading-sm text-foreground">{tf("conditions")}</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField label={tf("availableFrom")} htmlFor="hl-av" provenance={prov("availableFrom")} hint={f.availableText && !f.availableFrom ? f.availableText : undefined}>
            <DateInput id="hl-av" value={f.availableFrom} onChange={(v) => set("availableFrom", v)} />
          </FormField>
          <FormField label={tf("minLease")} htmlFor="hl-lease" provenance={prov("minLeaseMonths")}>
            <NumberInput id="hl-lease" value={f.minLeaseMonths} onChange={(v) => set("minLeaseMonths", v)} />
          </FormField>
          <FormField label={tf("roomSize")} htmlFor="hl-m2" provenance={prov("roomSizeM2")}>
            <NumberInput id="hl-m2" value={f.roomSizeM2} onChange={(v) => set("roomSizeM2", v)} />
          </FormField>
          <FormField label={tf("housemates")} htmlFor="hl-hm" provenance={prov("housemates")}>
            <NumberInput id="hl-hm" value={f.housemates} onChange={(v) => set("housemates", v)} />
          </FormField>
          <FormField label={tf("housemateProfile")} htmlFor="hl-hmp" className="sm:col-span-2" provenance={prov("housemateProfile")}>
            <Input id="hl-hmp" value={f.housemateProfile ?? ""} onChange={(e) => set("housemateProfile", e.target.value || null)} placeholder={tf("housemateProfilePlaceholder")} />
          </FormField>
          <div className="flex items-center gap-2">
            <Switch id="hl-bath" checked={!!f.privateBathroom} onCheckedChange={(v) => set("privateBathroom", v)} />
            <label htmlFor="hl-bath" className="text-sm">
              {tf("privateBathroom")}
            </label>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="heading-sm text-foreground">{tf("location")}</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField label={tf("address")} htmlFor="hl-addr" className="sm:col-span-2" provenance={prov("address")}>
            <Input id="hl-addr" value={f.address ?? ""} onChange={(e) => set("address", e.target.value || null)} placeholder={tf("addressPlaceholder")} />
          </FormField>
          <FormField label={tf("district")} htmlFor="hl-dist" provenance={prov("district")}>
            <Input id="hl-dist" value={f.district ?? ""} onChange={(e) => set("district", e.target.value || null)} />
          </FormField>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="flex items-center gap-1 heading-sm text-foreground">
          {tf("contact")} <ProvenanceMark provenance={prov("contacts")} />
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={tf("app")} htmlFor="hl-app">
            <Input id="hl-app" value={f.contacts.app ?? ""} onChange={(e) => setContact("app", e.target.value)} />
          </FormField>
          <FormField label={tf("email")} htmlFor="hl-mail">
            <Input id="hl-mail" value={f.contacts.email ?? ""} onChange={(e) => setContact("email", e.target.value)} />
          </FormField>
          <FormField label={tf("phone")} htmlFor="hl-phone">
            <Input id="hl-phone" value={f.contacts.phone ?? ""} onChange={(e) => setContact("phone", e.target.value)} />
          </FormField>
          <FormField label={tf("whatsapp")} htmlFor="hl-wa">
            <Input id="hl-wa" value={f.contacts.whatsapp ?? ""} onChange={(e) => setContact("whatsapp", e.target.value)} />
          </FormField>
          <FormField label={tf("manager")} htmlFor="hl-mgr" className="sm:col-span-2">
            <Input id="hl-mgr" value={f.contacts.manager ?? ""} onChange={(e) => setContact("manager", e.target.value)} />
          </FormField>
        </div>
      </section>

      <FormField label={tf("notes")} htmlFor="hl-notes">
        <Textarea id="hl-notes" value={f.notes ?? ""} onChange={(e) => set("notes", e.target.value || null)} rows={3} />
      </FormField>

      <ValidateBar onValidate={validate} disabled={!ready} pending={pending} label={t("validate")} />
    </div>
  );
}
