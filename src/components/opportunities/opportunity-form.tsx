"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ChevronDown, Info, Loader2, Plus, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { FormField, DateInput, ListEditor, NumberInput, TagInput, TimeInput } from "@/components/app/fields";
import { EntityCombobox, type ComboOption } from "@/components/app/entity-combobox";
import { MarkdownEditor } from "@/components/app/markdown";
import { StageBadge } from "@/components/app/badges";
import { useAppData } from "@/components/app/app-data";
import { StageSelect } from "./stage-select";
import { CONTRACT_TYPES, EDUCATION_FORMATS, LINK_KINDS, OPPORTUNITY_TYPES, PRIORITIES, PRIORITY_META, RELATIONSHIPS, REMOTE_POLICIES, SALARY_PERIODS, SOURCES, familyOf, type OpportunityType } from "@/lib/constants";
import type { OpportunityContactRef, OpportunityDetails, OpportunityInput, OpportunityLink, ProvenanceMap } from "@/lib/schemas";
import { checkDuplicatesAction, createOpportunityAction, updateOpportunityAction } from "@/app/actions/opportunities";
import { convertInboxToOpportunityAction } from "@/app/actions/inbox";
import type { DuplicateResult } from "@/server/services/opportunities";
import { cn } from "@/lib/utils";

type Mode = "create" | "edit" | "review";

export interface OpportunityFormProps {
  mode: Mode;
  initial: OpportunityInput;
  provenance?: ProvenanceMap;
  opportunityId?: string;
  captureId?: string;
  organizations: ComboOption[];
  detectedContacts?: OpportunityContactRef[];
  questionsToClarify?: string[];
  warnings?: string[];
  onCancelHref?: string;
}

const NONE = "__none__";

function Group({ title, description, children, defaultOpen = true }: { title: string; description?: string; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="surface min-w-0">
      <CollapsibleTrigger className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left">
        <div className="min-w-0">
          <div className="heading-sm text-foreground">{title}</div>
          {description && <div className="text-xs text-muted-foreground">{description}</div>}
        </div>
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </CollapsibleTrigger>
      <CollapsibleContent className="border-t border-separator p-4 @lg/form:p-5">{children}</CollapsibleContent>
    </Collapsible>
  );
}

/** Two short fields side by side when there is room, stacked otherwise (sizes against their own width). */
function Pair({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("@container min-w-0", className)}>
      <div className="grid gap-4 @xs:grid-cols-2 @xs:gap-2">{children}</div>
    </div>
  );
}

function OptionalSelect<T extends string>({ value, onChange, options, label, placeholder }: { value: T | null | undefined; onChange: (v: T | null) => void; options: readonly T[]; label: (option: T) => string; placeholder?: string }) {
  const t = useTranslations("applications.form");
  const empty = placeholder ?? t("unknown");
  return (
    <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : (v as T))}>
      <SelectTrigger className="w-full">
        <SelectValue placeholder={empty} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>
          <span className="text-muted-foreground">{empty}</span>
        </SelectItem>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {label(o)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function OpportunityForm({ mode, initial, provenance = {}, opportunityId, captureId, organizations, detectedContacts = [], questionsToClarify = [], warnings = [], onCancelHref }: OpportunityFormProps) {
  const router = useRouter();
  const t = useTranslations("applications.form");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const tDup = useTranslations("server.lib.duplicates");
  const { stages } = useAppData();
  const [draft, setDraft] = useState<OpportunityInput>(initial);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [contacts, setContacts] = useState<(OpportunityContactRef & { include: boolean })[]>(detectedContacts.map((c) => ({ ...c, include: true })));
  const [saving, setSaving] = useState(false);
  const [duplicates, setDuplicates] = useState<DuplicateResult[] | null>(null);
  const family = familyOf(draft.type);
  const details = draft.details ?? {};

  const set = <K extends keyof OpportunityInput>(key: K, value: OpportunityInput[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setTouched((prev) => new Set(prev).add(key === "organizationName" || key === "organizationId" ? "organizationId" : String(key)));
  };
  const setDetail = <K extends keyof OpportunityDetails>(key: K, value: OpportunityDetails[K]) => {
    setDraft((d) => ({ ...d, details: { ...(d.details ?? {}), [key]: value } }));
    setTouched((prev) => new Set(prev).add(`details.${String(key)}`));
  };
  const prov = (key: string) => (touched.has(key) ? null : provenance[key]);

  const statusKey = draft.status ?? stages.find((s) => s.pipeline === family && s.isDefault)?.key ?? null;
  const submittedStage = stages.find((s) => s.pipeline === family && s.key === statusKey);
  const isSubmitted = submittedStage && ["APPLIED", "INTERVIEW", "OFFER", "WON"].includes(submittedStage.category);

  const finalProvenance = useMemo(() => {
    const out: ProvenanceMap = {};
    for (const [key, value] of Object.entries(provenance)) if (!touched.has(key)) out[key] = value;
    return out;
  }, [provenance, touched]);

  function buildInput(): OpportunityInput {
    const cleanDetails = Object.fromEntries(Object.entries(draft.details ?? {}).filter(([, v]) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length))) as OpportunityDetails;
    return {
      ...draft,
      status: statusKey,
      details: cleanDetails,
      links: (draft.links ?? []).filter((l) => l.url.trim()),
      provenance: finalProvenance,
      contacts: contacts.filter((c) => c.include && (c.fullName?.trim() || c.email?.trim())).map(({ include: _i, ...c }) => (void _i, c)),
      captureId: captureId ?? draft.captureId ?? null,
    };
  }

  function buildPatch() {
    const input = buildInput();
    const patch: Record<string, unknown> = {};
    for (const key of Object.keys(input) as (keyof OpportunityInput)[]) {
      if (["contacts", "provenance", "captureId", "applyTemplate", "status"].includes(key)) continue;
      if (JSON.stringify(input[key] ?? null) !== JSON.stringify(initial[key] ?? null)) patch[key] = input[key] ?? null;
    }
    if (patch.organizationName !== undefined || patch.organizationId !== undefined) {
      patch.organizationId = input.organizationId ?? undefined;
      patch.organizationName = input.organizationId ? undefined : (input.organizationName ?? null);
    }
    if (input.status && input.status !== initial.status) patch.status = input.status;
    return patch;
  }

  async function submit(force = false) {
    if (!draft.title.trim()) return void toast.error(t("titleRequired"));
    setSaving(true);
    try {
      if (mode === "edit" && opportunityId) {
        const patch = buildPatch();
        if (!Object.keys(patch).length) {
          router.push(`/applications/${opportunityId}`);
          return;
        }
        const r = await updateOpportunityAction(opportunityId, patch);
        if (!r.ok) return void toast.error(r.error);
        toast.success(t("saved"));
        router.push(`/applications/${opportunityId}`);
        return;
      }
      const input = buildInput();
      if (!force) {
        const dup = await checkDuplicatesAction({ title: input.title, organizationName: input.organizationName, organizationId: input.organizationId, url: input.url });
        if (dup.ok && dup.data.length) {
          setDuplicates(dup.data);
          return;
        }
      }
      const r = captureId ? await convertInboxToOpportunityAction(captureId, input, true) : await createOpportunityAction(input, true);
      if (!r.ok) return void toast.error(r.error);
      toast.success(captureId ? t("createdFromCapture") : t("created"));
      router.push(`/applications/${r.data.id}`);
    } finally {
      setSaving(false);
    }
  }

  const links = draft.links ?? [];
  const setLink = (index: number, patch: Partial<OpportunityLink>) => set("links", links.map((l, i) => (i === index ? { ...l, ...patch } : l)));

  return (
    <div className="@container/form min-w-0 space-y-4">
      {(warnings.length > 0 || questionsToClarify.length > 0) && (
        <Alert>
          <Info />
          <AlertTitle>{t("checkBeforeSaving")}</AlertTitle>
          <AlertDescription>
            <ul className="list-disc space-y-0.5 pl-4">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
              {questionsToClarify.map((q) => (
                <li key={q} className="text-muted-foreground">
                  {t("toClarify", { question: q })}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <Group title={t("groups.essentials")}>
        <div className="grid gap-4 @xl/form:grid-cols-2">
          <FormField label={t("fields.type")} htmlFor="type">
            <Select
              value={draft.type}
              onValueChange={(v) => {
                const nextType = v as OpportunityType;
                const nextFamily = familyOf(nextType);
                setDraft((d) => ({ ...d, type: nextType, status: nextFamily === family ? d.status : null }));
                setTouched((prev) => new Set(prev).add("type"));
              }}
            >
              <SelectTrigger id="type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OPPORTUNITY_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {tl(`opportunityType.${type}`)} <span className="text-xs text-muted-foreground">— {tl(`opportunityTypeDescription.${type}`)}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label={family === "EDUCATION" ? t("fields.programTitle") : t("fields.position")} htmlFor="title" provenance={prov("title")} required>
            <Input id="title" value={draft.title} onChange={(e) => set("title", e.target.value)} placeholder={family === "EDUCATION" ? t("fields.programPlaceholder") : t("fields.positionPlaceholder")} />
          </FormField>
          <FormField label={family === "EDUCATION" ? t("fields.institution") : t("fields.company")} provenance={prov("organizationId")}>
            <EntityCombobox
              options={organizations}
              value={{ id: draft.organizationId, name: draft.organizationName }}
              onChange={(v) => {
                setDraft((d) => ({ ...d, organizationId: v.id, organizationName: v.name }));
                setTouched((prev) => new Set(prev).add("organizationId"));
              }}
              placeholder={family === "EDUCATION" ? t("fields.chooseInstitution") : t("fields.chooseCompany")}
            />
          </FormField>
          <FormField label={t("fields.status")}>
            <StageSelect pipeline={family} value={statusKey} onChange={(v) => set("status", v)} className="w-full" />
          </FormField>
          <FormField label={t("fields.priority")}>
            <Select value={draft.priority ?? "NORMAL"} onValueChange={(v) => set("priority", v as OpportunityInput["priority"])}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRIORITIES.map((p) => (
                  <SelectItem key={p} value={p}>
                    <span className={cn("size-2 rounded-full", PRIORITY_META[p].dot)} /> {tl(`priority.${p}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <Pair>
            <FormField label={t("fields.source")} provenance={prov("source")}>
              <OptionalSelect value={draft.source as (typeof SOURCES)[number] | null} onChange={(v) => set("source", v)} options={SOURCES} label={(s) => tl(`source.${s}`)} placeholder="—" />
            </FormField>
            <FormField label={t("fields.sourceDetail")}>
              <Input value={draft.sourceDetail ?? ""} onChange={(e) => set("sourceDetail", e.target.value || null)} placeholder={t("fields.sourceDetailPlaceholder")} />
            </FormField>
          </Pair>
          <FormField label={t("fields.tags")} className="@xl/form:col-span-2">
            <TagInput value={draft.tags ?? []} onChange={(v) => set("tags", v)} placeholder={t("fields.tagPlaceholder")} />
          </FormField>
        </div>
      </Group>

      <Group title={t("groups.placeDates")}>
        <div className="grid gap-4 @lg/form:grid-cols-2 @3xl/form:grid-cols-3">
          <FormField label={t("fields.city")} provenance={prov("locationCity")}>
            <Input value={draft.locationCity ?? ""} onChange={(e) => set("locationCity", e.target.value || null)} />
          </FormField>
          <FormField label={t("fields.country")} provenance={prov("locationCountry")}>
            <Input value={draft.locationCountry ?? ""} onChange={(e) => set("locationCountry", e.target.value || null)} />
          </FormField>
          {family === "JOB" ? (
            <FormField label={t("fields.remote")} provenance={prov("remotePolicy")}>
              <OptionalSelect value={draft.remotePolicy} onChange={(v) => set("remotePolicy", v)} options={REMOTE_POLICIES} label={(r) => tl(`remote.${r}`)} />
            </FormField>
          ) : (
            <FormField label={t("fields.format")} provenance={prov("details.format")}>
              <OptionalSelect value={details.format} onChange={(v) => setDetail("format", v)} options={EDUCATION_FORMATS} label={(f) => tl(`educationFormat.${f}`)} />
            </FormField>
          )}
          <FormField label={t("fields.deadline")} provenance={prov("deadline")}>
            <div className="@container min-w-0">
              <div className="flex flex-col gap-2 @2xs:flex-row">
                <div className="min-w-0 flex-1">
                  <DateInput value={draft.deadline} onChange={(v) => set("deadline", v)} />
                </div>
                <TimeInput value={draft.deadlineTime} onChange={(v) => set("deadlineTime", v)} className="@2xs:w-28 @2xs:shrink-0" />
              </div>
            </div>
          </FormField>
          {family === "EDUCATION" && (
            <FormField label={t("fields.opens")} provenance={prov("applicationOpensAt")}>
              <DateInput value={draft.applicationOpensAt} onChange={(v) => set("applicationOpensAt", v)} />
            </FormField>
          )}
          {(mode !== "review" || isSubmitted) && (
            <FormField label={t("fields.appliedOn")} hint={isSubmitted && !draft.appliedAt ? t("fields.appliedDefault") : undefined}>
              <DateInput value={draft.appliedAt} onChange={(v) => set("appliedAt", v)} />
            </FormField>
          )}
          <FormField label={t("fields.expectedResponse")} hint={t("fields.expectedResponseHint")}>
            <DateInput value={draft.expectedResponseAt} onChange={(v) => set("expectedResponseAt", v)} />
          </FormField>
        </div>
      </Group>

      {family === "JOB" ? (
        <Group title={t("groups.contractPay")}>
          <div className="grid gap-4 @lg/form:grid-cols-2 @3xl/form:grid-cols-3">
            <FormField label={t("fields.contract")} provenance={prov("details.contractType")}>
              <OptionalSelect value={details.contractType} onChange={(v) => setDetail("contractType", v)} options={CONTRACT_TYPES} label={(c) => tl(`contract.${c}`)} />
            </FormField>
            <FormField label={t("fields.seniority")} provenance={prov("details.seniority")}>
              <Input value={details.seniority ?? ""} onChange={(e) => setDetail("seniority", e.target.value || null)} placeholder={t("fields.seniorityPlaceholder")} />
            </FormField>
            <FormField label={t("fields.experience")} provenance={prov("details.experienceYears")}>
              <NumberInput value={details.experienceYears} onChange={(v) => setDetail("experienceYears", v)} />
            </FormField>
            <FormField label={t("fields.salaryMin")} provenance={prov("details.salaryMin")}>
              <NumberInput value={details.salaryMin} onChange={(v) => setDetail("salaryMin", v)} placeholder="55000" step={1000} />
            </FormField>
            <FormField label={t("fields.salaryMax")} provenance={prov("details.salaryMax")}>
              <NumberInput value={details.salaryMax} onChange={(v) => setDetail("salaryMax", v)} placeholder="68000" step={1000} />
            </FormField>
            <Pair>
              <FormField label={t("fields.currency")} provenance={prov("details.salaryCurrency")}>
                <Input value={details.salaryCurrency ?? ""} onChange={(e) => setDetail("salaryCurrency", e.target.value.toUpperCase() || null)} placeholder="EUR" />
              </FormField>
              <FormField label={t("fields.period")}>
                <OptionalSelect value={details.salaryPeriod} onChange={(v) => setDetail("salaryPeriod", v)} options={SALARY_PERIODS} label={(p) => t(`salaryPeriod.${p}`)} placeholder="—" />
              </FormField>
            </Pair>
            <FormField label={t("fields.salaryText")} provenance={prov("details.salaryText")} className="@lg/form:col-span-2">
              <Input value={details.salaryText ?? ""} onChange={(e) => setDetail("salaryText", e.target.value || null)} />
            </FormField>
            <FormField label={t("fields.team")} provenance={prov("details.department")}>
              <Input value={details.department ?? ""} onChange={(e) => setDetail("department", e.target.value || null)} />
            </FormField>
            <FormField label={t("fields.startDate")} provenance={prov("details.startDate")}>
              <Input value={details.startDate ?? ""} onChange={(e) => setDetail("startDate", e.target.value || null)} placeholder={t("fields.startDatePlaceholder")} />
            </FormField>
            {(draft.type === "INTERNSHIP" || draft.type === "VIE" || draft.type === "ALTERNANCE") && (
              <FormField label={t("fields.duration")} provenance={prov("details.duration")}>
                <Input value={details.duration ?? ""} onChange={(e) => setDetail("duration", e.target.value || null)} placeholder={t("fields.durationInternshipPlaceholder")} />
              </FormField>
            )}
          </div>
        </Group>
      ) : (
        <Group title={t("groups.programDetails")}>
          <div className="grid gap-4 @lg/form:grid-cols-2 @3xl/form:grid-cols-3">
            <FormField label={t("fields.faculty")} provenance={prov("details.department")}>
              <Input value={details.department ?? ""} onChange={(e) => setDetail("department", e.target.value || null)} />
            </FormField>
            <FormField label={t("fields.level")} provenance={prov("details.level")}>
              <Input value={details.level ?? ""} onChange={(e) => setDetail("level", e.target.value || null)} placeholder={t("fields.levelPlaceholder")} />
            </FormField>
            <FormField label={t("fields.entry")} provenance={prov("details.entryYear")}>
              <Input value={details.entryYear ?? ""} onChange={(e) => setDetail("entryYear", e.target.value || null)} placeholder={t("fields.entryPlaceholder")} />
            </FormField>
            <FormField label={t("fields.duration")} provenance={prov("details.duration")}>
              <Input value={details.duration ?? ""} onChange={(e) => setDetail("duration", e.target.value || null)} placeholder={t("fields.durationProgramPlaceholder")} />
            </FormField>
            <FormField label={t("fields.teachingLanguage")} provenance={prov("details.teachingLanguage")}>
              <Input value={details.teachingLanguage ?? ""} onChange={(e) => setDetail("teachingLanguage", e.target.value || null)} />
            </FormField>
            <FormField label={t("fields.languageRequirement")} provenance={prov("details.languageRequirement")}>
              <Input value={details.languageRequirement ?? ""} onChange={(e) => setDetail("languageRequirement", e.target.value || null)} placeholder={t("fields.languageRequirementPlaceholder")} />
            </FormField>
            <FormField label={t("fields.tuition")} provenance={prov("details.tuitionFees")}>
              <Input value={details.tuitionFees ?? ""} onChange={(e) => setDetail("tuitionFees", e.target.value || null)} />
            </FormField>
            <FormField label={t("fields.applicationFee")} provenance={prov("details.applicationFee")}>
              <Input value={details.applicationFee ?? ""} onChange={(e) => setDetail("applicationFee", e.target.value || null)} />
            </FormField>
            <FormField label={t("fields.alternance")} provenance={prov("details.alternance")}>
              <Select value={details.alternance == null ? NONE : details.alternance ? "yes" : "no"} onValueChange={(v) => setDetail("alternance", v === NONE ? null : v === "yes")}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("unknown")}</SelectItem>
                  <SelectItem value="yes">{t("fields.possible")}</SelectItem>
                  <SelectItem value="no">{tc("no")}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField label={t("fields.subjects")} provenance={prov("details.subjects")}>
              <ListEditor value={details.subjects ?? []} onChange={(v) => setDetail("subjects", v)} rows={3} />
            </FormField>
            <FormField label={t("fields.outcomes")} provenance={prov("details.careerOutcomes")} className="@lg/form:col-span-2">
              <ListEditor value={details.careerOutcomes ?? []} onChange={(v) => setDetail("careerOutcomes", v)} rows={3} />
            </FormField>
          </div>
        </Group>
      )}

      <Group title={t("groups.content")} description={t("groups.contentDescription")}>
        <div className="grid gap-4 @xl/form:grid-cols-2">
          <FormField label={t("fields.summary")} provenance={prov("summary")} className="@xl/form:col-span-2">
            <Textarea value={draft.summary ?? ""} onChange={(e) => set("summary", e.target.value || null)} rows={2} />
          </FormField>
          <FormField label={family === "EDUCATION" ? t("fields.programContent") : t("fields.missions")} provenance={prov("responsibilities")}>
            <ListEditor value={draft.responsibilities ?? []} onChange={(v) => set("responsibilities", v)} />
          </FormField>
          <FormField label={t("fields.requirements")} provenance={prov("requirements")}>
            <ListEditor value={draft.requirements ?? []} onChange={(v) => set("requirements", v)} />
          </FormField>
          <FormField label={t("fields.skills")} provenance={prov("skills")}>
            <ListEditor value={draft.skills ?? []} onChange={(v) => set("skills", v)} rows={3} />
          </FormField>
          <FormField label={t("fields.technologies")} provenance={prov("technologies")}>
            <ListEditor value={draft.technologies ?? []} onChange={(v) => set("technologies", v)} rows={3} />
          </FormField>
          <FormField label={t("fields.niceToHave")} provenance={prov("niceToHave")}>
            <ListEditor value={draft.niceToHave ?? []} onChange={(v) => set("niceToHave", v)} rows={3} />
          </FormField>
          <FormField label={t("fields.benefits")} provenance={prov("benefits")}>
            <ListEditor value={draft.benefits ?? []} onChange={(v) => set("benefits", v)} rows={3} />
          </FormField>
          <FormField label={t("fields.requiredDocuments")} provenance={prov("requiredDocuments")} hint={t("fields.requiredDocumentsHint")} className="@xl/form:col-span-2">
            <ListEditor value={draft.requiredDocuments ?? []} onChange={(v) => set("requiredDocuments", v)} rows={3} />
          </FormField>
        </div>
      </Group>

      <Group title={t("groups.links")}>
        <div className="space-y-3">
          <FormField label={family === "EDUCATION" ? t("fields.programPage") : t("fields.postingUrl")} provenance={prov("url")}>
            <Input value={draft.url ?? ""} onChange={(e) => set("url", e.target.value || null)} placeholder="https://…" />
          </FormField>
          {links.map((link, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 @lg/form:grid-cols-[12rem_minmax(0,1fr)_auto]">
              <Select value={link.kind} onValueChange={(v) => setLink(i, { kind: v as OpportunityLink["kind"] })}>
                <SelectTrigger className="w-full" aria-label={t("fields.linkType")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LINK_KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {tl(`linkKind.${k}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input value={link.url} onChange={(e) => setLink(i, { url: e.target.value })} placeholder="https://…" aria-label={t("fields.linkUrl")} className="order-last col-span-2 @lg/form:order-none @lg/form:col-span-1" />
              <Button variant="ghost" size="icon" onClick={() => set("links", links.filter((_, j) => j !== i))} aria-label={t("fields.deleteLink")}>
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button variant="add" size="sm" onClick={() => set("links", [...links, { kind: "APPLICATION", url: "", label: null }])}>
            <Plus /> {t("fields.addLink")}
          </Button>
        </div>
      </Group>

      {mode !== "edit" && (
        <Group title={t("groups.contacts")} description={contacts.length ? t("groups.contactsDetected") : t("groups.contactsHint")}>
          <div className="space-y-2">
            {contacts.map((c, i) => (
              <div key={i} className="flex items-start gap-2 rounded-xl border border-border bg-background p-2 @3xl/form:rounded-none @3xl/form:border-0 @3xl/form:bg-transparent @3xl/form:p-0">
                <Checkbox className="mt-2" checked={c.include} onCheckedChange={(v) => setContacts((cs) => cs.map((x, j) => (j === i ? { ...x, include: !!v } : x)))} aria-label={t("fields.includeContact")} />
                <div className="grid min-w-0 flex-1 gap-2 @lg/form:grid-cols-2 @3xl/form:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_10rem]">
                  <Input value={c.fullName ?? ""} onChange={(e) => setContacts((cs) => cs.map((x, j) => (j === i ? { ...x, fullName: e.target.value } : x)))} placeholder={t("fields.fullName")} />
                  <Input value={c.role ?? ""} onChange={(e) => setContacts((cs) => cs.map((x, j) => (j === i ? { ...x, role: e.target.value, opportunityRole: e.target.value } : x)))} placeholder={t("fields.role")} />
                  <Input value={c.email ?? ""} onChange={(e) => setContacts((cs) => cs.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))} placeholder={t("fields.email")} />
                  <Select value={c.relationship ?? NONE} onValueChange={(v) => setContacts((cs) => cs.map((x, j) => (j === i ? { ...x, relationship: v === NONE ? null : (v as never) } : x)))}>
                    <SelectTrigger className="w-full" aria-label={t("fields.relationship")}>
                      <SelectValue placeholder={t("fields.relationship")} />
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
                </div>
                <Button variant="ghost" size="icon" onClick={() => setContacts((cs) => cs.filter((_, j) => j !== i))} aria-label={t("fields.removeContact")}>
                  <Trash2 />
                </Button>
              </div>
            ))}
            <Button variant="add" size="sm" onClick={() => setContacts((cs) => [...cs, { fullName: "", include: true }])}>
              <UserPlus /> {t("fields.addContact")}
            </Button>
          </div>
        </Group>
      )}

      <Group title={t("groups.description")} description={mode === "review" ? t("groups.descriptionReview") : undefined} defaultOpen={mode !== "review"}>
        <MarkdownEditor value={draft.description ?? ""} onChange={(v) => set("description", v || null)} minRows={10} />
      </Group>

      <Group title={t("groups.followUpRules")} defaultOpen={false} description={t("groups.followUpRulesDescription")}>
        <div className="grid gap-4 @lg/form:grid-cols-2 @3xl/form:grid-cols-3">
          <FormField label={t("fields.interval")} hint={t("fields.intervalHint")}>
            <NumberInput value={draft.followUpIntervalDays} onChange={(v) => set("followUpIntervalDays", v == null ? null : Math.max(0, Math.round(v)))} placeholder={t("fields.byDefault")} />
          </FormField>
          <FormField label={t("fields.businessDays")}>
            <Select value={draft.followUpBusinessDays == null ? NONE : draft.followUpBusinessDays ? "yes" : "no"} onValueChange={(v) => set("followUpBusinessDays", v === NONE ? null : v === "yes")}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t("fields.byDefault")}</SelectItem>
                <SelectItem value="yes">{tc("yes")}</SelectItem>
                <SelectItem value="no">{tc("no")}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          <FormField label={t("fields.nextFollowUp")}>
            <DateInput value={draft.nextFollowUpAt} onChange={(v) => set("nextFollowUpAt", v)} />
          </FormField>
        </div>
      </Group>

      {duplicates && duplicates.length > 0 && (
        <Alert variant="destructive" className="border-info-200 bg-info-50 text-info-900">
          <AlertTriangle />
          <AlertTitle>{t("duplicates.title")}</AlertTitle>
          <AlertDescription className="text-inherit">
            <ul className="mt-1 space-y-1">
              {duplicates.map((d) => (
                <li key={d.id} className="flex min-w-0 flex-wrap items-center gap-2">
                  <Link href={`/applications/${d.id}`} className="min-w-0 font-medium break-words underline underline-offset-2">
                    {d.organizationName ? `${d.organizationName} — ` : ""}
                    {d.title}
                  </Link>
                  <span className="text-xs opacity-80">
                    {tDup(d.reasonCode)} · {Math.round(d.score * 100)} % · {d.stageLabel}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" asChild>
                <Link href={`/applications/${duplicates[0].id}`}>{t("duplicates.openExisting")}</Link>
              </Button>
              <Button size="sm" onClick={() => submit(true)} disabled={saving}>
                {t("duplicates.createAnyway")}
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}

      <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-between gap-2 border-t bg-background/90 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="hidden min-w-0 items-center gap-2 text-xs text-muted-foreground sm:flex">
          {submittedStage && <StageBadge label={submittedStage.label} category={submittedStage.category} />}
          {mode === "review" && Object.keys(finalProvenance).length > 0 && (
            <span className="truncate">{t("aiFilled", { count: Object.keys(finalProvenance).length })}</span>
          )}
        </div>
        <div className="ml-auto flex shrink-0 gap-2">
          <Button variant="ghost" asChild>
            <Link href={onCancelHref ?? (opportunityId ? `/applications/${opportunityId}` : "/applications")}>{tc("cancel")}</Link>
          </Button>
          <Button onClick={() => submit(false)} disabled={saving}>
            {saving && <Loader2 className="animate-spin" />}
            {mode === "edit" ? tc("save") : mode === "review" ? t("createApplication") : t("create")}
          </Button>
        </div>
      </div>
    </div>
  );
}
