"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PlaceInput } from "@/components/app/place-input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DateInput, FormField, NumberInput } from "@/components/app/fields";
import { useAction } from "@/hooks/use-action";
import { createListingAction, updateListingAction } from "@/app/actions/moves";
import { FURNISHED, HOUSING_TYPES, type Furnished, type HousingType, type ListingContacts } from "@/lib/relocation";
import type { HousingListing } from "@/server/db/schema";

interface FormState {
  title: string;
  url: string;
  type: HousingType | "";
  address: string;
  district: string;
  distanceKm: number | null;
  rent: number | null;
  charges: number | null;
  allInclusive: boolean;
  chargesInclude: string;
  deposit: number | null;
  depositText: string;
  availableFrom: string | null;
  minLeaseMonths: number | null;
  leaseText: string;
  furnished: Furnished;
  roomSizeM2: number | null;
  privateBathroom: boolean;
  housemates: number | null;
  housemateProfile: string;
  contacts: ListingContacts;
  notes: string;
}

const empty: FormState = {
  title: "",
  url: "",
  type: "",
  address: "",
  district: "",
  distanceKm: null,
  rent: null,
  charges: null,
  allInclusive: false,
  chargesInclude: "",
  deposit: null,
  depositText: "",
  availableFrom: null,
  minLeaseMonths: null,
  leaseText: "",
  furnished: "UNKNOWN",
  roomSizeM2: null,
  privateBathroom: false,
  housemates: null,
  housemateProfile: "",
  contacts: {},
  notes: "",
};

function fromListing(l: HousingListing): FormState {
  return {
    title: l.title,
    url: l.url ?? "",
    type: l.type ?? "",
    address: l.address ?? "",
    district: l.district ?? "",
    distanceKm: l.distanceKm,
    rent: l.rent,
    charges: l.charges,
    allInclusive: l.allInclusive,
    chargesInclude: (l.chargesInclude ?? []).join(", "),
    deposit: l.deposit,
    depositText: l.depositText ?? "",
    availableFrom: l.availableFrom,
    minLeaseMonths: l.minLeaseMonths,
    leaseText: l.leaseText ?? "",
    furnished: l.furnished,
    roomSizeM2: l.roomSizeM2,
    privateBathroom: !!l.privateBathroom,
    housemates: l.housemates,
    housemateProfile: l.housemateProfile ?? "",
    contacts: l.contacts ?? {},
    notes: l.notes ?? "",
  };
}

export function ListingFormDialog({
  open,
  onOpenChange,
  moveId,
  listing,
  currency,
  near,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  moveId: string;
  listing?: HousingListing | null;
  currency: string;
  /** Bias for the address suggestions (the workplace). */
  near?: { lat: number; lng: number } | null;
  onSaved?: (id: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <ListingFormBody key={listing?.id ?? "new"} onOpenChange={onOpenChange} moveId={moveId} listing={listing} currency={currency} near={near} onSaved={onSaved} />
      </DialogContent>
    </Dialog>
  );
}

function ListingFormBody({
  onOpenChange,
  moveId,
  listing,
  currency,
  near,
  onSaved,
}: {
  onOpenChange: (open: boolean) => void;
  moveId: string;
  listing?: HousingListing | null;
  currency: string;
  near?: { lat: number; lng: number } | null;
  onSaved?: (id: string) => void;
}) {
  const t = useTranslations("moves.listingForm");
  const tf = useTranslations("moves.furnished");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const [f, setF] = useState<FormState>(() => (listing ? fromListing(listing) : empty));
  /** Coordinates of a picked address suggestion (typed addresses are located by the server). */
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setF((s) => ({ ...s, [key]: value }));
  const setContact = (key: keyof ListingContacts, value: string) => setF((s) => ({ ...s, contacts: { ...s.contacts, [key]: value || null } }));

  const submit = () => {
    const payload = {
      title: f.title.trim(),
      url: f.url.trim() || null,
      type: f.type || null,
      address: f.address.trim() || null,
      ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
      district: f.district.trim() || null,
      distanceKm: f.distanceKm,
      distanceEstimated: f.distanceKm !== null,
      rent: f.rent,
      charges: f.allInclusive && f.charges === null ? 0 : f.charges,
      allInclusive: f.allInclusive,
      chargesInclude: f.chargesInclude
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      deposit: f.deposit,
      depositText: f.depositText.trim() || null,
      availableFrom: f.availableFrom,
      minLeaseMonths: f.minLeaseMonths,
      leaseText: f.leaseText.trim() || null,
      furnished: f.furnished,
      roomSizeM2: f.roomSizeM2,
      privateBathroom: f.privateBathroom,
      housemates: f.housemates,
      housemateProfile: f.housemateProfile.trim() || null,
      contacts: f.contacts,
      notes: f.notes.trim() || null,
    };
    if (listing) {
      run(() => updateListingAction(listing.id, payload), { success: t("saved"), onSuccess: () => (onOpenChange(false), onSaved?.(listing.id)) });
    } else {
      run(() => createListingAction({ ...payload, moveId }), {
        success: (d) => (d.created ? t("added") : t("alreadyTracked")),
        onSuccess: (d) => (onOpenChange(false), onSaved?.(d.id)),
      });
    }
  };

  return (
    <>
        <DialogHeader>
          <DialogTitle>{listing ? t("editTitle") : t("addTitle")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          <section className="grid gap-3 sm:grid-cols-2">
            <FormField label={t("title")} htmlFor="l-title" required className="sm:col-span-2">
              <Input id="l-title" value={f.title} onChange={(e) => set("title", e.target.value)} placeholder={t("titlePlaceholder")} autoFocus />
            </FormField>
            <FormField label={t("url")} htmlFor="l-url" className="sm:col-span-2" hint={t("urlHint")}>
              <Input id="l-url" value={f.url} onChange={(e) => set("url", e.target.value)} placeholder="https://…" />
            </FormField>
            <FormField label={t("type")}>
              <Select value={f.type || "none"} onValueChange={(v) => set("type", v === "none" ? "" : (v as HousingType))}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("notSpecified")}</SelectItem>
                  {HOUSING_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {tl(`housingType.${type}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label={t("furnished")}>
              <Select value={f.furnished} onValueChange={(v) => set("furnished", v as Furnished)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FURNISHED.map((x) => (
                    <SelectItem key={x} value={x}>
                      {tf(x)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </section>

          <section className="space-y-3">
            <h3 className="heading-sm text-foreground">{t("cost", { currency })}</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <FormField label={t("rent")} htmlFor="l-rent">
                <NumberInput id="l-rent" value={f.rent} onChange={(v) => set("rent", v)} />
              </FormField>
              <FormField label={t("charges")} htmlFor="l-charges">
                <NumberInput id="l-charges" value={f.charges} onChange={(v) => set("charges", v)} />
              </FormField>
              <div className="flex items-end gap-2 pb-2">
                <Switch id="l-allin" checked={f.allInclusive} onCheckedChange={(v) => set("allInclusive", v)} />
                <label htmlFor="l-allin" className="text-sm">
                  {t("allInclusive")}
                </label>
              </div>
              <FormField label={t("chargesInclude")} htmlFor="l-incl" className="sm:col-span-3">
                <Input id="l-incl" value={f.chargesInclude} onChange={(e) => set("chargesInclude", e.target.value)} placeholder={t("chargesIncludePlaceholder")} />
              </FormField>
              <FormField label={t("deposit")} htmlFor="l-dep">
                <NumberInput id="l-dep" value={f.deposit} onChange={(v) => set("deposit", v)} />
              </FormField>
              <FormField label={t("depositText")} htmlFor="l-dept" className="sm:col-span-2">
                <Input id="l-dept" value={f.depositText} onChange={(e) => set("depositText", e.target.value)} placeholder={t("depositTextPlaceholder")} />
              </FormField>
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="heading-sm text-foreground">{t("conditions")}</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <FormField label={t("availableFrom")} htmlFor="l-av">
                <DateInput id="l-av" value={f.availableFrom} onChange={(v) => set("availableFrom", v)} />
              </FormField>
              <FormField label={t("minLease")} htmlFor="l-lease">
                <NumberInput id="l-lease" value={f.minLeaseMonths} onChange={(v) => set("minLeaseMonths", v)} />
              </FormField>
              <FormField label={t("roomSize")} htmlFor="l-m2">
                <NumberInput id="l-m2" value={f.roomSizeM2} onChange={(v) => set("roomSizeM2", v)} />
              </FormField>
              <FormField label={t("leaseText")} htmlFor="l-leaset" className="sm:col-span-3">
                <Input id="l-leaset" value={f.leaseText} onChange={(e) => set("leaseText", e.target.value)} placeholder={t("leaseTextPlaceholder")} />
              </FormField>
              <FormField label={t("housemates")} htmlFor="l-hm">
                <NumberInput id="l-hm" value={f.housemates} onChange={(v) => set("housemates", v)} />
              </FormField>
              <FormField label={t("housemateProfile")} htmlFor="l-hmp" className="sm:col-span-2">
                <Input id="l-hmp" value={f.housemateProfile} onChange={(e) => set("housemateProfile", e.target.value)} placeholder={t("housemateProfilePlaceholder")} />
              </FormField>
              <div className="flex items-center gap-2">
                <Switch id="l-bath" checked={f.privateBathroom} onCheckedChange={(v) => set("privateBathroom", v)} />
                <label htmlFor="l-bath" className="text-sm">
                  {t("privateBathroom")}
                </label>
              </div>
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="heading-sm text-foreground">{t("location")}</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <FormField label={t("address")} htmlFor="l-addr" className="sm:col-span-2" hint={t("addressHint")}>
                <PlaceInput
                  id="l-addr"
                  value={f.address}
                  near={near}
                  onChange={(v) => {
                    set("address", v);
                    setCoords(null);
                  }}
                  onSelect={(p) => setCoords({ lat: p.lat, lng: p.lng })}
                  placeholder={t("addressPlaceholder")}
                />
              </FormField>
              <FormField label={t("district")} htmlFor="l-dist">
                <Input id="l-dist" value={f.district} onChange={(e) => set("district", e.target.value)} />
              </FormField>
              <FormField label={t("distance")} htmlFor="l-km" hint={t("distanceHint")}>
                <NumberInput id="l-km" value={f.distanceKm} onChange={(v) => set("distanceKm", v)} step={0.1} />
              </FormField>
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="heading-sm text-foreground">{t("contact")}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={t("app")} htmlFor="l-app">
                <Input id="l-app" value={f.contacts.app ?? ""} onChange={(e) => setContact("app", e.target.value)} placeholder="https://cohabs.com" />
              </FormField>
              <FormField label={t("email")} htmlFor="l-mail">
                <Input id="l-mail" value={f.contacts.email ?? ""} onChange={(e) => setContact("email", e.target.value)} />
              </FormField>
              <FormField label={t("phone")} htmlFor="l-phone">
                <Input id="l-phone" value={f.contacts.phone ?? ""} onChange={(e) => setContact("phone", e.target.value)} />
              </FormField>
              <FormField label={t("whatsapp")} htmlFor="l-wa">
                <Input id="l-wa" value={f.contacts.whatsapp ?? ""} onChange={(e) => setContact("whatsapp", e.target.value)} />
              </FormField>
              <FormField label={t("manager")} htmlFor="l-mgr" className="sm:col-span-2">
                <Input id="l-mgr" value={f.contacts.manager ?? ""} onChange={(e) => setContact("manager", e.target.value)} />
              </FormField>
            </div>
          </section>

          <FormField label={t("notes")} htmlFor="l-notes">
            <Textarea id="l-notes" value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={3} />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tc("cancel")}
          </Button>
          <Button variant="highlight" onClick={submit} disabled={!f.title.trim() || pending}>
            {listing ? tc("save") : t("submitAdd")}
          </Button>
        </DialogFooter>
    </>
  );
}
