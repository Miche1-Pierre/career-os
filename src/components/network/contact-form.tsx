"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormField, TagInput } from "@/components/app/fields";
import { useAction } from "@/hooks/use-action";
import { createContactAction, updateContactAction } from "@/app/actions/network";
import { RELATIONSHIPS, type Relationship } from "@/lib/constants";

export interface ContactFormValue {
  id?: string;
  fullName: string;
  organizationId?: string | null;
  organizationName?: string | null;
  role?: string | null;
  email?: string | null;
  phone?: string | null;
  linkedinUrl?: string | null;
  relationship?: Relationship | null;
  notes?: string | null;
  tags?: string[];
}

const NONE = "__none__";

export function ContactDialog({ open, onOpenChange, initial }: { open: boolean; onOpenChange: (o: boolean) => void; initial: ContactFormValue }) {
  const router = useRouter();
  const t = useTranslations("network.contactForm");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const [v, setV] = useState(initial);
  const set = <K extends keyof ContactFormValue>(k: K, value: ContactFormValue[K]) => setV((s) => ({ ...s, [k]: value }));
  const clean = (s?: string | null) => (s?.trim() ? s.trim() : null);
  const save = () => {
    const payload = {
      fullName: v.fullName.trim(),
      organizationId: v.organizationId ?? null,
      organizationName: v.organizationId ? null : clean(v.organizationName),
      role: clean(v.role),
      email: clean(v.email),
      phone: clean(v.phone),
      linkedinUrl: clean(v.linkedinUrl),
      relationship: v.relationship ?? null,
      notes: v.notes ?? null,
      tags: v.tags ?? [],
    };
    run(() => (v.id ? updateContactAction(v.id, payload) : createContactAction(payload)), {
      success: v.id ? t("saved") : t("created"),
      onSuccess: (d) => {
        onOpenChange(false);
        if (!v.id) router.push(`/contacts/${d.id}`);
      },
    });
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{v.id ? t("edit") : t("new")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={t("fullName")} className="sm:col-span-2" required>
            <Input value={v.fullName} onChange={(e) => set("fullName", e.target.value)} autoFocus />
          </FormField>
          <FormField label={t("organization")} hint={v.organizationId ? undefined : t("organizationHint")}>
            <Input value={v.organizationName ?? ""} onChange={(e) => setV((s) => ({ ...s, organizationName: e.target.value, organizationId: null }))} />
          </FormField>
          <FormField label={t("role")}>
            <Input value={v.role ?? ""} onChange={(e) => set("role", e.target.value)} />
          </FormField>
          <FormField label={t("email")}>
            <Input type="email" value={v.email ?? ""} onChange={(e) => set("email", e.target.value)} />
          </FormField>
          <FormField label={t("phone")}>
            <Input value={v.phone ?? ""} onChange={(e) => set("phone", e.target.value)} />
          </FormField>
          <FormField label={t("linkedin")}>
            <Input value={v.linkedinUrl ?? ""} onChange={(e) => set("linkedinUrl", e.target.value)} placeholder="https://www.linkedin.com/in/…" />
          </FormField>
          <FormField label={t("relationship")}>
            <Select value={v.relationship ?? NONE} onValueChange={(x) => set("relationship", x === NONE ? null : (x as Relationship))}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>—</SelectItem>
                {RELATIONSHIPS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {tl(`relationship.${r}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label={t("notes")} className="sm:col-span-2">
            <Textarea value={v.notes ?? ""} onChange={(e) => set("notes", e.target.value)} rows={3} placeholder={t("notesPlaceholder")} />
          </FormField>
          <FormField label={t("tags")} className="sm:col-span-2">
            <TagInput value={v.tags ?? []} onChange={(tags) => set("tags", tags)} />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {tc("cancel")}
          </Button>
          <Button onClick={save} disabled={!v.fullName.trim() || pending}>
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
