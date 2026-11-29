"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { Building2, GraduationCap, Link2, Mail, Phone, Plus, Tags, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EntityCombobox, type ComboOption } from "@/components/app/entity-combobox";
import { FormField, TagInput } from "@/components/app/fields";
import { TagList } from "@/components/app/badges";
import { useAction } from "@/hooks/use-action";
import { addContactAction, unlinkContactAction, updateOpportunityAction } from "@/app/actions/opportunities";
import { RELATIONSHIPS, type Relationship } from "@/lib/constants";
import { initials } from "@/lib/text";
import type { OpportunityDetail } from "@/server/services/opportunities";

export function DetailSidebar({ opp, contactOptions }: { opp: OpportunityDetail; contactOptions: ComboOption[] }) {
  const t = useTranslations();
  const { run } = useAction();
  const [addOpen, setAddOpen] = useState(false);
  const [editTags, setEditTags] = useState(false);
  const [tags, setTags] = useState(opp.tags);
  const org = opp.organization;
  return (
    <aside className="space-y-4">
      {org && (
        <div className="surface p-4">
          <div className="mb-2 text-xs font-medium text-muted-foreground">{org.kind === "INSTITUTION" ? t("applications.institution") : t("applications.company")}</div>
          <Link href={`/${org.kind === "INSTITUTION" ? "institutions" : "companies"}/${org.id}`} className="flex items-center gap-2 font-medium hover:underline">
            {org.kind === "INSTITUTION" ? <GraduationCap className="size-4 text-muted-foreground" /> : <Building2 className="size-4 text-muted-foreground" />}
            {org.name}
          </Link>
          <p className="mt-1 text-xs text-muted-foreground">{[org.industry, org.city, org.country].filter(Boolean).join(" · ") || t("applications.sidebar.noDetails")}</p>
          {org.website && (
            <a href={org.website} target="_blank" rel="noopener noreferrer" className="mt-1 block truncate text-xs text-primary hover:underline">
              {org.website.replace(/^https?:\/\//, "")}
            </a>
          )}
        </div>
      )}

      <div className="surface p-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">{t("applications.sidebar.contacts")}</span>
          <Button size="icon-xs" variant="ghost" onClick={() => setAddOpen(true)} aria-label={t("applications.sidebar.addContact")}>
            <UserPlus />
          </Button>
        </div>
        {opp.contacts.length === 0 ? (
          <button type="button" onClick={() => setAddOpen(true)} className="text-sm text-muted-foreground hover:text-foreground">
            {t("applications.sidebar.addRecruiter")}
          </button>
        ) : (
          <ul className="space-y-3">
            {opp.contacts.map((c) => (
              <li key={c.id} className="group flex items-start gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">{initials(c.fullName)}</span>
                <div className="min-w-0 flex-1">
                  <Link href={`/contacts/${c.id}`} className="block truncate text-sm font-medium hover:underline">
                    {c.fullName}
                  </Link>
                  <p className="truncate text-xs text-muted-foreground">{c.opportunityRole ?? c.role ?? (c.relationship ? t(`labels.relationship.${c.relationship}`) : "")}</p>
                  <div className="mt-1 flex gap-1">
                    {c.email && (
                      <Button size="icon-xs" variant="ghost" asChild>
                        <a href={`mailto:${c.email}`} aria-label={t("applications.sidebar.writeTo", { name: c.fullName })}>
                          <Mail />
                        </a>
                      </Button>
                    )}
                    {c.phone && (
                      <Button size="icon-xs" variant="ghost" asChild>
                        <a href={`tel:${c.phone}`} aria-label={t("applications.sidebar.call", { name: c.fullName })}>
                          <Phone />
                        </a>
                      </Button>
                    )}
                    {c.linkedinUrl && (
                      <Button size="icon-xs" variant="ghost" asChild>
                        <a href={c.linkedinUrl} target="_blank" rel="noopener noreferrer" aria-label="LinkedIn">
                          <Link2 />
                        </a>
                      </Button>
                    )}
                  </div>
                </div>
                <button type="button" className="opacity-0 group-hover:opacity-100" onClick={() => run(() => unlinkContactAction(opp.id, c.id), { success: t("applications.sidebar.unlinked") })} aria-label={t("applications.sidebar.unlink")}>
                  <X className="size-3.5 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="surface p-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <Tags className="size-3.5" /> {t("applications.sidebar.tags")}
          </span>
          <Button size="xs" variant="ghost" onClick={() => setEditTags((v) => !v)}>
            {editTags ? t("applications.sidebar.done") : t("common.edit")}
          </Button>
        </div>
        {editTags ? (
          <div className="space-y-2">
            <TagInput value={tags} onChange={setTags} />
            <Button size="xs" onClick={() => run(() => updateOpportunityAction(opp.id, { tags }), { success: t("applications.sidebar.tagsSaved"), onSuccess: () => setEditTags(false) })}>
              {t("applications.sidebar.saveTags")}
            </Button>
          </div>
        ) : opp.tags.length ? (
          <TagList tags={opp.tags} max={20} />
        ) : (
          <p className="text-sm text-muted-foreground">{t("applications.sidebar.noTags")}</p>
        )}
      </div>
      {addOpen && <AddContactDialog opportunityId={opp.id} contactOptions={contactOptions} onClose={() => setAddOpen(false)} />}
    </aside>
  );
}

function AddContactDialog({ opportunityId, contactOptions, onClose }: { opportunityId: string; contactOptions: ComboOption[]; onClose: () => void }) {
  const t = useTranslations();
  const { run, pending } = useAction();
  const [existing, setExisting] = useState<{ id: string | null; name: string | null }>({ id: null, name: null });
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState("");
  const [email, setEmail] = useState("");
  const [linkedinUrl, setLinkedin] = useState("");
  const [relationship, setRelationship] = useState<Relationship>("RECRUITER");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("applications.sidebar.addContact")}</DialogTitle>
        </DialogHeader>
        <Tabs defaultValue="new">
          <TabsList>
            <TabsTrigger value="new">
              <Plus /> {t("applications.sidebar.new")}
            </TabsTrigger>
            <TabsTrigger value="existing">{t("applications.sidebar.existing")}</TabsTrigger>
          </TabsList>
          <TabsContent value="new" className="space-y-3 pt-2">
            <FormField label={t("applications.sidebar.fullName")}>
              <Input value={fullName} onChange={(e) => setFullName(e.target.value)} autoFocus />
            </FormField>
            <div className="grid grid-cols-2 gap-2">
              <FormField label={t("applications.sidebar.role")}>
                <Input value={role} onChange={(e) => setRole(e.target.value)} placeholder={t("applications.sidebar.rolePlaceholder")} />
              </FormField>
              <FormField label={t("applications.sidebar.relationship")}>
                <Select value={relationship} onValueChange={(v) => setRelationship(v as Relationship)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RELATIONSHIPS.map((r) => (
                      <SelectItem key={r} value={r}>
                        {t(`labels.relationship.${r}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            </div>
            <FormField label={t("applications.sidebar.email")}>
              <Input value={email} onChange={(e) => setEmail(e.target.value)} type="email" />
            </FormField>
            <FormField label="LinkedIn">
              <Input value={linkedinUrl} onChange={(e) => setLinkedin(e.target.value)} placeholder="https://www.linkedin.com/in/…" />
            </FormField>
            <DialogFooter>
              <Button
                disabled={!fullName.trim() || pending}
                onClick={() =>
                  run(() => addContactAction(opportunityId, { fullName: fullName.trim(), role: role || null, opportunityRole: role || null, email: email || null, linkedinUrl: linkedinUrl || null, relationship }), {
                    success: t("applications.sidebar.contactAdded"),
                    onSuccess: onClose,
                  })
                }
              >
                {t("common.add")}
              </Button>
            </DialogFooter>
          </TabsContent>
          <TabsContent value="existing" className="space-y-3 pt-2">
            <EntityCombobox options={contactOptions} value={existing} onChange={setExisting} placeholder={t("applications.sidebar.chooseContact")} allowCreate={false} />
            <DialogFooter>
              <Button disabled={!existing.id || pending} onClick={() => existing.id && run(() => addContactAction(opportunityId, { contactId: existing.id }), { success: t("applications.sidebar.contactLinked"), onSuccess: onClose })}>
                {t("applications.sidebar.link")}
              </Button>
            </DialogFooter>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
