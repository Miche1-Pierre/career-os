"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField, TagInput } from "@/components/app/fields";
import { useAction } from "@/hooks/use-action";
import { createOrganizationAction, updateOrganizationAction } from "@/app/actions/network";
import type { OrgKind } from "@/lib/constants";

export interface OrganizationFormValue {
  id?: string;
  kind: OrgKind;
  name: string;
  website?: string | null;
  linkedinUrl?: string | null;
  industry?: string | null;
  size?: string | null;
  city?: string | null;
  country?: string | null;
  description?: string | null;
  tags?: string[];
}

export function OrganizationDialog({ open, onOpenChange, initial }: { open: boolean; onOpenChange: (o: boolean) => void; initial: OrganizationFormValue }) {
  const router = useRouter();
  const t = useTranslations("network.orgForm");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const [v, setV] = useState(initial);
  const institution = v.kind === "INSTITUTION";
  const set = <K extends keyof OrganizationFormValue>(k: K, value: OrganizationFormValue[K]) => setV((s) => ({ ...s, [k]: value }));
  const clean = (s?: string | null) => (s?.trim() ? s.trim() : null);
  const save = () => {
    const payload = {
      kind: v.kind,
      name: v.name.trim(),
      website: clean(v.website),
      linkedinUrl: clean(v.linkedinUrl),
      industry: clean(v.industry),
      size: clean(v.size),
      city: clean(v.city),
      country: clean(v.country),
      description: clean(v.description),
      tags: v.tags ?? [],
    };
    run(() => (v.id ? updateOrganizationAction(v.id, payload) : createOrganizationAction(payload)), {
      success: v.id ? t("saved") : institution ? t("createdInstitution") : t("createdCompany"),
      onSuccess: (d) => {
        onOpenChange(false);
        if (!v.id) router.push(`/${institution ? "institutions" : "companies"}/${d.id}`);
      },
    });
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{v.id ? (institution ? t("editInstitution") : t("editCompany")) : institution ? t("newInstitution") : t("newCompany")}</DialogTitle>
          <DialogDescription>{institution ? t("institutionDescription") : t("companyDescription")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={t("name")} className="sm:col-span-2" required>
            <Input value={v.name} onChange={(e) => set("name", e.target.value)} autoFocus />
          </FormField>
          <FormField label={t("website")} hint={t("websiteHint")}>
            <Input value={v.website ?? ""} onChange={(e) => set("website", e.target.value)} placeholder="https://…" />
          </FormField>
          <FormField label={t("linkedin")}>
            <Input value={v.linkedinUrl ?? ""} onChange={(e) => set("linkedinUrl", e.target.value)} placeholder="https://www.linkedin.com/company/…" />
          </FormField>
          <FormField label={institution ? t("institutionType") : t("industry")}>
            <Input value={v.industry ?? ""} onChange={(e) => set("industry", e.target.value)} placeholder={institution ? t("institutionTypePlaceholder") : t("industryPlaceholder")} />
          </FormField>
          <FormField label={t("size")}>
            <Input value={v.size ?? ""} onChange={(e) => set("size", e.target.value)} placeholder={institution ? t("institutionSizePlaceholder") : t("companySizePlaceholder")} />
          </FormField>
          <FormField label={t("city")}>
            <Input value={v.city ?? ""} onChange={(e) => set("city", e.target.value)} />
          </FormField>
          <FormField label={t("country")}>
            <Input value={v.country ?? ""} onChange={(e) => set("country", e.target.value)} />
          </FormField>
          <FormField label={t("description")} className="sm:col-span-2">
            <Textarea value={v.description ?? ""} onChange={(e) => set("description", e.target.value)} rows={3} />
          </FormField>
          <FormField label={t("tags")} className="sm:col-span-2">
            <TagInput value={v.tags ?? []} onChange={(tags) => set("tags", tags)} />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {tc("cancel")}
          </Button>
          <Button onClick={save} disabled={!v.name.trim() || pending}>
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
