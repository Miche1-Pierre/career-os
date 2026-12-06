"use client";

import { useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Eye, Mail, Plus, RotateCcw, Target, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormField } from "@/components/app/fields";
import { EmptyState } from "@/components/app/empty-state";
import { useConfirm } from "@/components/app/confirm";
import { useAppData } from "@/components/app/app-data";
import { useAction } from "@/hooks/use-action";
import { createGoalAction, deleteGoalAction, runRulesAction, updateGoalAction, updateSettingsAction } from "@/app/actions/settings";
import { OPPORTUNITY_TYPES, TASK_KINDS, type OpportunityType } from "@/lib/constants";
import { defaultChecklists, defaultEmailTemplates, RULE_KEYS, type AppSettings, type ChecklistTemplateItem, type EmailTemplate, type RuleKey } from "@/lib/settings-schema";
import { previewTemplate } from "@/lib/template-tokens";
import { GOAL_METRICS as METRICS, GOAL_PERIODS as PERIODS } from "@/lib/goal-labels";
import type { Goal } from "@/server/db/schema";
import { SettingsCard } from "./settings-shell";
import { SettingGroup, UnitInput, useUnit } from "./setting-row";
import { InsertVariableMenu, TemplateField, type TemplateFieldHandle } from "./template-editor";
import { cn } from "@/lib/utils";

const NONE = "__none__";
/** When a checklist step ticks itself (settings.checklists.autoRules). */
const AUTO_RULES = [
  { value: NONE, key: "none" },
  { value: "status:APPLIED", key: "applied" },
  { value: "followup", key: "followup" },
  { value: "interview", key: "interview" },
  { value: "doc:CV", key: "cv" },
  { value: "doc:COVER_LETTER", key: "coverLetter" },
  { value: "doc:TRANSCRIPT", key: "transcript" },
  { value: "doc:RECOMMENDATION", key: "recommendation" },
  { value: "doc:LANGUAGE_CERT", key: "languageCert" },
  { value: "doc:PORTFOLIO", key: "portfolio" },
] as const;

// ---------------------------------------------------------------------------
// Checklists
// ---------------------------------------------------------------------------

export function TemplateSettings({ value }: { value: AppSettings["templates"] }) {
  const t = useTranslations("settings.checklists");
  const tc = useTranslations("common");
  const tl = useTranslations("labels");
  const locale = useLocale();
  const { run, pending } = useAction();
  const [type, setType] = useState<OpportunityType>("JOB");
  const [v, setV] = useState(value);
  const items = v[type] ?? [];
  const setItems = (next: ChecklistTemplateItem[]) => setV({ ...v, [type]: next });
  const patch = (i: number, p: Partial<ChecklistTemplateItem>) => setItems(items.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const dirty = JSON.stringify(v) !== JSON.stringify(value);
  const invalid = items.some((x) => !x.title.trim());
  return (
    <SettingsCard
      title={t("title")}
      description={t("description")}
      footer={
        <>
          <Button variant="ghost" onClick={() => setItems(defaultChecklists(locale)[type])}>
            <RotateCcw /> {t("reset")}
          </Button>
          <Button disabled={!dirty || invalid || pending} onClick={() => run(() => updateSettingsAction("templates", v), { success: t("saved") })}>
            {tc("save")}
          </Button>
        </>
      }
    >
      <FormField label={t("forType")}>
        <Select value={type} onValueChange={(next) => setType(next as OpportunityType)}>
          <SelectTrigger className="w-full sm:w-60">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {OPPORTUNITY_TYPES.map((o) => (
              <SelectItem key={o} value={o}>
                {tl(`opportunityType.${o}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <div>
        <div className="hidden gap-2 px-1 pb-1.5 text-xs font-medium text-muted-foreground @xl:grid @xl:grid-cols-[1fr_9rem_14rem_2rem]">
          <span>{t("step")}</span>
          <span>{t("kind")}</span>
          <span>{t("auto")}</span>
        </div>
        <ul className="space-y-3 @xl:space-y-2">
          {items.map((item, i) => (
            <li key={i} className="grid items-center gap-2 @xl:grid-cols-[1fr_9rem_14rem_2rem]">
              <div className="min-w-0">
                <Input value={item.title} aria-label={t("stepAria")} placeholder={t("stepPlaceholder")} aria-invalid={!item.title.trim()} onChange={(e) => patch(i, { title: e.target.value })} />
                {item.when && <p className="mt-1 px-1 text-xs text-muted-foreground">{t("conditional")}</p>}
              </div>
              <Select value={item.kind} onValueChange={(k) => patch(i, { kind: k as ChecklistTemplateItem["kind"] })}>
                <SelectTrigger className="w-full" aria-label={t("kindAria")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TASK_KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {t(`taskKinds.${k}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={item.autoRule ?? NONE} onValueChange={(r) => patch(i, { autoRule: r === NONE ? null : r })}>
                <SelectTrigger className="w-full" aria-label={t("auto")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {AUTO_RULES.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      {t(`autoRules.${r.key}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="ghost-secondary" size="icon" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label={t("remove", { name: item.title })}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      </div>
      <Button variant="add" size="sm" onClick={() => setItems([...items, { title: "", kind: "CHECKLIST", autoRule: null, when: null }])}>
        <Plus /> {t("add")}
      </Button>
      <p className="copy-xs text-muted-foreground">{t("documentsNote")}</p>
    </SettingsCard>
  );
}

// ---------------------------------------------------------------------------
// E-mails
// ---------------------------------------------------------------------------

export function EmailTemplateSettings({ value }: { value: AppSettings["emailTemplates"] }) {
  const t = useTranslations("settings.emails");
  const tc = useTranslations("common");
  const locale = useLocale();
  const blank = (id: string): EmailTemplate => ({ id, name: t("newTemplate"), language: locale === "en" ? "en" : "fr", purpose: "OTHER", subject: "", body: "" });
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [list, setList] = useState<EmailTemplate[]>(value);
  const [selected, setSelected] = useState(value[0]?.id ?? "");
  const [preview, setPreview] = useState(false);
  const subjectRef = useRef<TemplateFieldHandle>(null);
  const bodyRef = useRef<TemplateFieldHandle>(null);
  const lastField = useRef<"subject" | "body">("body");
  const current = list.find((x) => x.id === selected);
  const update = (patch: Partial<EmailTemplate>) => setList(list.map((x) => (x.id === selected ? { ...x, ...patch } : x)));
  const dirty = JSON.stringify(list) !== JSON.stringify(value);
  const invalid = list.some((x) => !x.name.trim());
  return (
    <SettingsCard
      title={t("title")}
      description={t("description")}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={async () => {
              if (await confirm({ title: t("resetTitle"), description: t("resetDescription"), confirmLabel: t("resetConfirm") })) {
                const defaults = defaultEmailTemplates(locale);
                setList(defaults);
                setSelected(defaults[0].id);
              }
            }}
          >
            <RotateCcw /> {t("reset")}
          </Button>
          <Button disabled={!dirty || invalid || pending} onClick={() => run(() => updateSettingsAction("emailTemplates", list), { success: t("saved") })}>
            {tc("save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap gap-2">
        <Select value={selected} onValueChange={setSelected}>
          <SelectTrigger className="w-full sm:w-72" aria-label={t("templateAria")}>
            <SelectValue placeholder={t("choose")} />
          </SelectTrigger>
          <SelectContent>
            {list.map((x) => (
              <SelectItem key={x.id} value={x.id}>
                {x.name || t("untitled")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="add"
          onClick={() => {
            const id = `custom-${Date.now()}`;
            setList([...list, blank(id)]);
            setSelected(id);
          }}
        >
          <Plus /> {t("newTemplate")}
        </Button>
        {current && (
          <Button
            variant="ghost-secondary"
            onClick={() => {
              const rest = list.filter((x) => x.id !== selected);
              setList(rest);
              setSelected(rest[0]?.id ?? "");
            }}
          >
            <Trash2 /> {tc("delete")}
          </Button>
        )}
      </div>
      {!current ? (
        <EmptyState icon={Mail} title={t("emptyTitle")} description={t("emptyDescription")}>
          <Button
            variant="add"
            onClick={() => {
              const id = `custom-${Date.now()}`;
              setList([blank(id)]);
              setSelected(id);
            }}
          >
            <Plus /> {t("newTemplate")}
          </Button>
        </EmptyState>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField label={t("name")}>
              <Input value={current.name} onChange={(e) => update({ name: e.target.value })} aria-invalid={!current.name.trim()} />
            </FormField>
            <FormField label={tc("language")}>
              <Select value={current.language} onValueChange={(l) => update({ language: l as "fr" | "en" })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fr">{t("french")}</SelectItem>
                  <SelectItem value="en">{t("english")}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField label={t("purpose")}>
              <Select value={current.purpose} onValueChange={(p) => update({ purpose: p as EmailTemplate["purpose"] })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["APPLICATION", "LINKEDIN", "SPONTANEOUS", "FOLLOW_UP", "THANK_YOU", "NETWORKING", "WITHDRAW", "OTHER"] as const).map((p) => (
                    <SelectItem key={p} value={p}>
                      {t(`purposes.${p}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2">
            <p className="copy-xs text-muted-foreground">{t("variablesHint")}</p>
            <InsertVariableMenu onInsert={(key) => (lastField.current === "subject" ? subjectRef : bodyRef).current?.insert(key)} />
          </div>
          <FormField label={t("subject")}>
            <TemplateField ref={subjectRef} singleLine aria-label={t("subject")} value={current.subject} onFocus={() => (lastField.current = "subject")} onChange={(subject) => update({ subject })} placeholder={t("subjectPlaceholder")} />
          </FormField>
          <FormField label={t("body")}>
            <TemplateField ref={bodyRef} aria-label={t("body")} minRows={8} value={current.body} onFocus={() => (lastField.current = "body")} onChange={(body) => update({ body })} />
          </FormField>
          <div>
            <Button variant="ghost-secondary" size="sm" onClick={() => setPreview(!preview)} aria-expanded={preview}>
              <Eye /> {preview ? t("hideExample") : t("showExample")}
            </Button>
            {preview && <TemplatePreview template={current} />}
          </div>
        </div>
      )}
    </SettingsCard>
  );
}

function TemplatePreview({ template }: { template: EmailTemplate }) {
  const t = useTranslations("settings.emails");
  const { userName } = useAppData();
  const values = { userName: userName || undefined };
  return (
    <div className="mt-2 space-y-2 rounded-xl border border-border bg-background p-4">
      {/* Example values in the template's own language (the email's content), like the real draft. */}
      {template.subject && <p className="heading-sm text-foreground">{previewTemplate(template.subject, values, template.language)}</p>}
      <p className="copy-sm whitespace-pre-wrap text-foreground">{previewTemplate(template.body, values, template.language)}</p>
      <p className="copy-xs text-faint">{t("exampleNote")}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Automatisations
// ---------------------------------------------------------------------------

/** What the number of each rule means (null = no number to set); the words are in settings.automation.rules. */
const RULE_DAYS: Record<RuleKey, { before: "due" | "warn"; unit: "dayBefore" | "dayAfter" } | null> = {
  interview_prep_task: { before: "due", unit: "dayBefore" },
  post_interview_thanks: { before: "due", unit: "dayAfter" },
  deadline_urgent: { before: "warn", unit: "dayBefore" },
  missing_documents: { before: "warn", unit: "dayBefore" },
  ghost_suggestion: null,
  offer_decision: { before: "due", unit: "dayAfter" },
  stale_interview: null,
};

export function AutomationSettings({ value }: { value: AppSettings["automation"] }) {
  const t = useTranslations("settings.automation");
  const tc = useTranslations("common");
  const unit = useUnit();
  const { run, pending } = useAction();
  const [v, setV] = useState(value);
  const dirty = JSON.stringify(v) !== JSON.stringify(value);
  return (
    <SettingsCard
      title={t("title")}
      description={t("description")}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() =>
              run(() => runRulesAction(), {
                success: (s) => {
                  const n = Object.values(s).reduce((a, b) => a + b, 0);
                  return n === 0 ? t("nothingNew") : t("newReminders", { count: n });
                },
              })
            }
          >
            {t("check")}
          </Button>
          <Button disabled={!dirty || pending} onClick={() => run(() => updateSettingsAction("automation", v), { success: t("saved") })}>
            {tc("save")}
          </Button>
        </>
      }
    >
      <ul className="divide-y divide-separator">
        {RULE_KEYS.map((key) => {
          const title = t(`rules.${key}.title`);
          const days = RULE_DAYS[key];
          const before = days ? t(days.before) : "";
          const rule = v[key];
          return (
            <li key={key} className="flex flex-col gap-2 py-3 first:pt-0 sm:flex-row sm:items-center sm:gap-4">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <Switch className="mt-0.5" checked={rule.enabled} aria-label={title} onCheckedChange={(b) => setV({ ...v, [key]: { ...rule, enabled: b } })} />
                <div className="min-w-0">
                  <p className={cn("label-sm", rule.enabled ? "text-foreground" : "text-muted-foreground")}>{title}</p>
                  <p className="copy-xs text-muted-foreground">{t(`rules.${key}.text`)}</p>
                </div>
              </div>
              {days && (
                <div className={cn("flex items-center gap-2 pl-12 sm:pl-0", !rule.enabled && "opacity-50")}>
                  <span className="text-xs text-muted-foreground">{before}</span>
                  <UnitInput className="w-40" label={t("daysLabel", { rule: title, what: before })} value={rule.days} unit={unit(days.unit, rule.days)} onChange={(n) => setV({ ...v, [key]: { ...rule, days: n } })} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="copy-xs text-muted-foreground">{t("alwaysOn")}</p>
    </SettingsCard>
  );
}

// ---------------------------------------------------------------------------
// Objectifs
// ---------------------------------------------------------------------------

const chip = "inline-flex h-5 items-center rounded-lg bg-primary-100 px-1.5 text-xs font-medium text-primary-700 dark:bg-stone-800 dark:text-stone-300";

export function GoalSettings({ goals }: { goals: Goal[] }) {
  const t = useTranslations("settings.goals");
  const tl = useTranslations("labels");
  const to = useTranslations("settings");
  const { run, pending } = useAction();
  const [title, setTitle] = useState("");
  const [metric, setMetric] = useState<string>("APPLICATIONS_SENT");
  const [target, setTarget] = useState(20);
  const [period, setPeriod] = useState<string>("MONTH");
  const [family, setFamily] = useState<string>(NONE);
  const [tag, setTag] = useState("");
  const isMetric = (m: string): m is (typeof METRICS)[number]["value"] => METRICS.some((x) => x.value === m);
  const isPeriod = (p: string): p is (typeof PERIODS)[number]["value"] => PERIODS.some((x) => x.value === p);
  /** « 20 candidatures envoyées par mois », the title when the person leaves it empty. */
  const goalTitle = (m: string, n: number, p: string) => (isMetric(m) && isPeriod(p) ? t(`perPeriod.${p}`, { what: t(`counted.${m}`, { count: n }) }) : String(n));
  const suggested = goalTitle(metric, target, period);
  return (
    <SettingsCard title={t("title")} description={t("description")}>
      {goals.length === 0 ? (
        <EmptyState icon={Target} title={t("emptyTitle")} description={t("emptyDescription")} className="py-6" />
      ) : (
        <ul className="surface-list rounded-xl">
          {goals.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1 space-y-1">
                <p className={cn("label-sm break-words", g.archived ? "text-muted-foreground" : "text-foreground")}>{g.title}</p>
                <div className="flex flex-wrap gap-1">
                  <span className={chip}>{isMetric(g.metric) ? t(`metrics.${g.metric}`) : g.metric}</span>
                  <span className={chip}>{isPeriod(g.period) ? t(`perPeriod.${g.period}`, { what: g.target }) : g.target}</span>
                  {g.filters?.family && <span className={chip}>{g.filters.family === "JOB" || g.filters.family === "EDUCATION" ? tl(`family.${g.filters.family}`) : g.filters.family}</span>}
                  {g.filters?.tags?.map((tag) => (
                    <span key={tag} className={chip}>
                      {t("tag", { name: tag })}
                    </span>
                  ))}
                </div>
              </div>
              <Switch checked={!g.archived} aria-label={t("activeAria", { name: g.title })} onCheckedChange={(b) => run(() => updateGoalAction(g.id, { archived: !b }))} />
              <Button size="icon-xs" variant="ghost-secondary" onClick={() => run(() => deleteGoalAction(g.id), { success: t("deleted") })} aria-label={t("deleteAria", { name: g.title })}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <SettingGroup title={t("new")} className="border-t border-separator pt-4">
        <div className="grid gap-3 @md:grid-cols-2">
          <FormField label={t("metric")}>
            <Select value={metric} onValueChange={setMetric}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {METRICS.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {t(`metrics.${m.value}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <div className="grid grid-cols-[auto_1fr] gap-3">
            <FormField label={t("howMany")}>
              <UnitInput className="w-24" label={t("howMany")} value={target} min={1} max={1000} unit="" onChange={setTarget} />
            </FormField>
            <FormField label={t("per")}>
              <Select value={period} onValueChange={setPeriod}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERIODS.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {t(`periods.${p.value}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </div>
          <FormField label={t("for")}>
            <Select value={family} onValueChange={setFamily}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t("all")}</SelectItem>
                <SelectItem value="JOB">{t("jobs")}</SelectItem>
                <SelectItem value="EDUCATION">{t("education")}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          <FormField label={t("withTag")} hint={to("optional")}>
            <Input value={tag} onChange={(e) => setTag(e.target.value)} placeholder={t("tagPlaceholder")} />
          </FormField>
          <FormField label={t("name")} hint={to("optional")} className="@md:col-span-2">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={suggested} />
          </FormField>
        </div>
        <Button
          disabled={!target || pending}
          onClick={() =>
            run(
              () =>
                createGoalAction({
                  title: title.trim() || suggested,
                  metric: metric as never,
                  target,
                  period: period as "WEEK" | "MONTH" | "QUARTER",
                  filters: { ...(family !== NONE ? { family: family as "JOB" | "EDUCATION" } : {}), ...(tag.trim() ? { tags: [tag.trim()] } : {}) },
                }),
              { success: t("added"), onSuccess: () => (setTitle(""), setTag("")) },
            )
          }
        >
          <Plus /> {t("add")}
        </Button>
      </SettingGroup>
    </SettingsCard>
  );
}
