"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Building2, GraduationCap, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EntityCombobox } from "@/components/app/entity-combobox";
import { FormField } from "@/components/app/fields";
import { useAction } from "@/hooks/use-action";
import { convertInboxToContactsAction, convertInboxToOrganizationAction } from "@/app/actions/inbox";
import { contactDraftsFromCapture, organizationDraftFromCapture, type ContactDraft, type OrganizationDraft } from "@/lib/capture-mapping";
import { RELATIONSHIPS, type Relationship } from "@/lib/constants";
import { withScheme } from "@/lib/text";
import { cn } from "@/lib/utils";
import { ValidateBar, type DestinationContext } from "./destinations";

const NONE = "__none__";

const emptyContact: ContactDraft = { fullName: "", role: null, organizationName: null, email: null, phone: null, linkedinUrl: null, relationship: null };

/** One or several people, matched with the contacts already known (same email or name) rather than duplicated. */
export function ContactsDestination({ item, result, opportunities }: DestinationContext) {
  const router = useRouter();
  const t = useTranslations("inbox.destinations.contact");
  const tc = useTranslations("network.contactForm");
  const tl = useTranslations("labels");
  const { run, pending } = useAction();
  const [people, setPeople] = useState(() => {
    const found = contactDraftsFromCapture(result);
    return (found.length ? found : [{ ...emptyContact }]).map((c) => ({ ...c, include: true }));
  });
  const [target, setTarget] = useState<{ id: string | null; name: string | null }>({ id: null, name: null });
  const update = (i: number, patch: Partial<ContactDraft & { include: boolean }>) => setPeople((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const chosen = people.filter((p) => p.include && p.fullName.trim());

  const validate = () =>
    run(
      () =>
        convertInboxToContactsAction(item.id, {
          contacts: chosen.map(({ include: _include, ...c }) => (void _include, { ...c, fullName: c.fullName.trim(), email: c.email?.trim() || null, linkedinUrl: withScheme(c.linkedinUrl) })),
          opportunityId: target.id,
        }),
      {
        success: (saved) => t("done", { count: saved.length }),
        onSuccess: (saved) => router.push(saved.length === 1 ? `/contacts/${saved[0].id}` : target.id ? `/applications/${target.id}` : "/contacts"),
      },
    );

  return (
    <div className="space-y-4 surface p-4">
      {people.map((p, i) => (
        <div key={i} className={cn("space-y-3 rounded-xl border border-border bg-background p-3", !p.include && "opacity-60")}>
          <div className="flex items-center justify-between gap-2">
            <label className="flex cursor-pointer items-center gap-2 label-sm text-foreground">
              <Checkbox checked={p.include} onCheckedChange={(v) => update(i, { include: !!v })} />
              {p.fullName.trim() || t("person", { index: i + 1 })}
            </label>
            {people.length > 1 && (
              <Button variant="ghost-secondary" size="icon-xs" aria-label={t("remove")} onClick={() => setPeople((ps) => ps.filter((_, j) => j !== i))}>
                <Trash2 />
              </Button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label={tc("fullName")} htmlFor={`person-${i}-name`} required>
              <Input id={`person-${i}-name`} value={p.fullName} onChange={(e) => update(i, { fullName: e.target.value })} />
            </FormField>
            <FormField label={tc("role")} htmlFor={`person-${i}-role`}>
              <Input id={`person-${i}-role`} value={p.role ?? ""} onChange={(e) => update(i, { role: e.target.value || null })} />
            </FormField>
            <FormField label={tc("organization")} htmlFor={`person-${i}-org`} hint={tc("organizationHint")}>
              <Input id={`person-${i}-org`} value={p.organizationName ?? ""} onChange={(e) => update(i, { organizationName: e.target.value || null })} />
            </FormField>
            <FormField label={tc("relationship")}>
              <Select value={p.relationship ?? NONE} onValueChange={(v) => update(i, { relationship: v === NONE ? null : (v as Relationship) })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("noRelationship")}</SelectItem>
                  {RELATIONSHIPS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {tl(`relationship.${r}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label={tc("email")} htmlFor={`person-${i}-email`}>
              <Input id={`person-${i}-email`} type="email" value={p.email ?? ""} onChange={(e) => update(i, { email: e.target.value || null })} />
            </FormField>
            <FormField label={tc("phone")} htmlFor={`person-${i}-phone`}>
              <Input id={`person-${i}-phone`} value={p.phone ?? ""} onChange={(e) => update(i, { phone: e.target.value || null })} />
            </FormField>
            <FormField label={tc("linkedin")} htmlFor={`person-${i}-linkedin`} className="sm:col-span-2">
              <Input id={`person-${i}-linkedin`} value={p.linkedinUrl ?? ""} onChange={(e) => update(i, { linkedinUrl: e.target.value || null })} placeholder="https://www.linkedin.com/in/…" />
            </FormField>
          </div>
        </div>
      ))}
      <Button variant="add" size="sm" onClick={() => setPeople((ps) => [...ps, { ...emptyContact, include: true }])}>
        <Plus /> {t("add")}
      </Button>
      <FormField label={t("linkTo")} hint={t("linkToHint")}>
        <EntityCombobox options={opportunities} value={target} onChange={setTarget} placeholder={t("pickApplication")} allowCreate={false} />
      </FormField>
      <ValidateBar onValidate={validate} disabled={!chosen.length} pending={pending} label={chosen.length > 1 ? t("validateMany", { count: chosen.length }) : t("validate")} />
    </div>
  );
}

/** A company or a school: completes the one already known under the same name instead of creating a twin. */
export function OrganizationDestination({ item, result }: DestinationContext) {
  const router = useRouter();
  const t = useTranslations("inbox.destinations.organization");
  const to = useTranslations("network.orgForm");
  const { run, pending } = useAction();
  const [f, setF] = useState<OrganizationDraft>(() => organizationDraftFromCapture(result, item));
  const set = <K extends keyof OrganizationDraft>(key: K, value: OrganizationDraft[K]) => setF((s) => ({ ...s, [key]: value }));
  const school = f.kind === "INSTITUTION";

  const validate = () =>
    run(() => convertInboxToOrganizationAction(item.id, { ...f, name: f.name.trim(), website: withScheme(f.website), linkedinUrl: withScheme(f.linkedinUrl) }), {
      success: (r) => (r.created ? (school ? to("createdInstitution") : to("createdCompany")) : t("completed")),
      onSuccess: (r) => router.push(`/${r.kind === "INSTITUTION" ? "institutions" : "companies"}/${r.id}`),
    });

  return (
    <div className="space-y-4 surface p-4">
      <div role="radiogroup" aria-label={t("kind")} className="grid gap-2 sm:grid-cols-2">
        {(["COMPANY", "INSTITUTION"] as const).map((kind) => {
          const Icon = kind === "COMPANY" ? Building2 : GraduationCap;
          const active = f.kind === kind;
          return (
            <button
              key={kind}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => set("kind", kind)}
              className={cn(
                "flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active ? "border-foreground/40 bg-selected" : "border-border hover:bg-hover",
              )}
            >
              <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span>
                <span className="block label-sm text-foreground">{kind === "COMPANY" ? to("newCompany") : to("newInstitution")}</span>
                <span className="block copy-xs text-muted-foreground">{kind === "COMPANY" ? to("companyDescription") : to("institutionDescription")}</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={to("name")} htmlFor="org-name" required className="sm:col-span-2">
          <Input id="org-name" value={f.name} onChange={(e) => set("name", e.target.value)} />
        </FormField>
        <FormField label={to("website")} htmlFor="org-website" hint={to("websiteHint")}>
          <Input id="org-website" value={f.website ?? ""} onChange={(e) => set("website", e.target.value || null)} placeholder="https://…" />
        </FormField>
        <FormField label={to("linkedin")} htmlFor="org-linkedin">
          <Input id="org-linkedin" value={f.linkedinUrl ?? ""} onChange={(e) => set("linkedinUrl", e.target.value || null)} placeholder="https://www.linkedin.com/company/…" />
        </FormField>
        <FormField label={school ? to("institutionType") : to("industry")} htmlFor="org-industry">
          <Input id="org-industry" value={f.industry ?? ""} onChange={(e) => set("industry", e.target.value || null)} placeholder={school ? to("institutionTypePlaceholder") : to("industryPlaceholder")} />
        </FormField>
        <FormField label={to("size")} htmlFor="org-size">
          <Input id="org-size" value={f.size ?? ""} onChange={(e) => set("size", e.target.value || null)} placeholder={school ? to("institutionSizePlaceholder") : to("companySizePlaceholder")} />
        </FormField>
        <FormField label={to("city")} htmlFor="org-city">
          <Input id="org-city" value={f.city ?? ""} onChange={(e) => set("city", e.target.value || null)} />
        </FormField>
        <FormField label={to("country")} htmlFor="org-country">
          <Input id="org-country" value={f.country ?? ""} onChange={(e) => set("country", e.target.value || null)} />
        </FormField>
        <FormField label={to("description")} htmlFor="org-description" className="sm:col-span-2">
          <Textarea id="org-description" value={f.description ?? ""} onChange={(e) => set("description", e.target.value || null)} rows={3} />
        </FormField>
      </div>
      <ValidateBar onValidate={validate} disabled={!f.name.trim()} pending={pending} label={school ? t("validateSchool") : t("validateCompany")} />
    </div>
  );
}
