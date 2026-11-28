"use client";

import { useRef, useState } from "react";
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
import { OPPORTUNITY_TYPES, OPPORTUNITY_TYPE_META, TASK_KINDS, type OpportunityType } from "@/lib/constants";
import { DEFAULT_CHECKLISTS, DEFAULT_EMAIL_TEMPLATES, ADDED_EMAIL_TEMPLATES, RULE_KEYS, type AppSettings, type ChecklistTemplateItem, type EmailTemplate, type RuleKey } from "@/lib/settings-schema";
import { previewTemplate } from "@/lib/template-tokens";
import { GOAL_METRICS as METRICS, GOAL_PERIODS as PERIODS, goalTitle } from "@/lib/goal-labels";
import type { Goal } from "@/server/db/schema";
import { SettingsCard } from "./settings-shell";
import { SettingGroup, UnitInput } from "./setting-row";
import { InsertVariableMenu, TemplateField, type TemplateFieldHandle } from "./template-editor";
import { cn } from "@/lib/utils";

const NONE = "__none__";
const AUTO_RULES = [
  { value: NONE, label: "Non, à la main" },
  { value: "status:APPLIED", label: "Quand tu postules" },
  { value: "followup", label: "À ta première relance" },
  { value: "interview", label: "Quand un entretien est prévu" },
  { value: "doc:CV", label: "Quand un CV est joint" },
  { value: "doc:COVER_LETTER", label: "Quand une lettre est jointe" },
  { value: "doc:TRANSCRIPT", label: "Quand les relevés de notes sont joints" },
  { value: "doc:RECOMMENDATION", label: "Quand une recommandation est jointe" },
  { value: "doc:LANGUAGE_CERT", label: "Quand un certificat de langue est joint" },
  { value: "doc:PORTFOLIO", label: "Quand un portfolio est joint" },
];

const TASK_KIND_LABEL: Record<(typeof TASK_KINDS)[number], string> = {
  TODO: "À faire",
  CHECKLIST: "Vérification",
  DOCUMENT: "Document",
  FOLLOW_UP: "Relance",
  PREPARATION: "Préparation",
  DEADLINE: "Date limite",
};

const PURPOSE_LABEL: Record<EmailTemplate["purpose"], string> = {
  FOLLOW_UP: "Relance",
  THANK_YOU: "Remerciement",
  NETWORKING: "Réseau",
  WITHDRAW: "Désistement",
  APPLICATION: "Envoi de candidature",
  LINKEDIN: "Message LinkedIn",
  SPONTANEOUS: "Candidature spontanée",
  OTHER: "Autre",
};

// ---------------------------------------------------------------------------
// Checklists
// ---------------------------------------------------------------------------

export function TemplateSettings({ value }: { value: AppSettings["templates"] }) {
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
      title="Modèles de checklist"
      description="Les étapes ajoutées à chaque nouvelle candidature, selon son type. Certaines se cochent toutes seules."
      footer={
        <>
          <Button variant="ghost" onClick={() => setItems(DEFAULT_CHECKLISTS[type])}>
            <RotateCcw /> Revenir au modèle d’origine
          </Button>
          <Button disabled={!dirty || invalid || pending} onClick={() => run(() => updateSettingsAction("templates", v), { success: "Modèles enregistrés" })}>
            Enregistrer
          </Button>
        </>
      }
    >
      <FormField label="Pour les candidatures de type">
        <Select value={type} onValueChange={(t) => setType(t as OpportunityType)}>
          <SelectTrigger className="w-full sm:w-60">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {OPPORTUNITY_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {OPPORTUNITY_TYPE_META[t].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <div>
        <div className="hidden gap-2 px-1 pb-1.5 text-xs font-medium text-muted-foreground @xl:grid @xl:grid-cols-[1fr_9rem_14rem_2rem]">
          <span>Étape</span>
          <span>Genre</span>
          <span>Se coche toute seule</span>
        </div>
        <ul className="space-y-3 @xl:space-y-2">
          {items.map((item, i) => (
            <li key={i} className="grid items-center gap-2 @xl:grid-cols-[1fr_9rem_14rem_2rem]">
              <div className="min-w-0">
                <Input value={item.title} aria-label="Nom de l’étape" placeholder="Par exemple : Relire l’offre" aria-invalid={!item.title.trim()} onChange={(e) => patch(i, { title: e.target.value })} />
                {item.when && <p className="mt-1 px-1 text-xs text-muted-foreground">Ajoutée seulement quand l’offre le demande</p>}
              </div>
              <Select value={item.kind} onValueChange={(k) => patch(i, { kind: k as ChecklistTemplateItem["kind"] })}>
                <SelectTrigger className="w-full" aria-label="Genre de l’étape">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TASK_KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {TASK_KIND_LABEL[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={item.autoRule ?? NONE} onValueChange={(r) => patch(i, { autoRule: r === NONE ? null : r })}>
                <SelectTrigger className="w-full" aria-label="Se coche toute seule">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {AUTO_RULES.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="ghost-secondary" size="icon" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label={`Retirer l’étape ${item.title}`}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      </div>
      <Button variant="outline" size="sm" onClick={() => setItems([...items, { title: "", kind: "CHECKLIST", autoRule: null, when: null }])}>
        <Plus /> Ajouter une étape
      </Button>
      <p className="copy-xs text-muted-foreground">Les documents demandés par une offre s’ajoutent aussi tout seuls à sa checklist.</p>
    </SettingsCard>
  );
}

// ---------------------------------------------------------------------------
// E-mails
// ---------------------------------------------------------------------------

export function EmailTemplateSettings({ value }: { value: AppSettings["emailTemplates"] }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [list, setList] = useState<EmailTemplate[]>(value);
  const [selected, setSelected] = useState(value[0]?.id ?? "");
  const [preview, setPreview] = useState(false);
  const subjectRef = useRef<TemplateFieldHandle>(null);
  const bodyRef = useRef<TemplateFieldHandle>(null);
  const lastField = useRef<"subject" | "body">("body");
  const current = list.find((t) => t.id === selected);
  const update = (patch: Partial<EmailTemplate>) => setList(list.map((t) => (t.id === selected ? { ...t, ...patch } : t)));
  const dirty = JSON.stringify(list) !== JSON.stringify(value);
  const invalid = list.some((t) => !t.name.trim());
  return (
    <SettingsCard
      title="Modèles d’e-mails"
      description="Des messages prêts à l’emploi, complétés avec les informations de chaque candidature. Tu les relis et tu les envoies toi-même."
      footer={
        <>
          <Button
            variant="ghost"
            onClick={async () => {
              if (await confirm({ title: "Revenir aux modèles d’origine ?", description: "Tes modèles et tes modifications seront remplacés après l’enregistrement.", confirmLabel: "Revenir aux modèles d’origine" })) {
                const defaults = [...DEFAULT_EMAIL_TEMPLATES, ...ADDED_EMAIL_TEMPLATES];
                setList(defaults);
                setSelected(defaults[0].id);
              }
            }}
          >
            <RotateCcw /> Modèles d’origine
          </Button>
          <Button disabled={!dirty || invalid || pending} onClick={() => run(() => updateSettingsAction("emailTemplates", list), { success: "Modèles enregistrés" })}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap gap-2">
        <Select value={selected} onValueChange={setSelected}>
          <SelectTrigger className="w-full sm:w-72" aria-label="Modèle à modifier">
            <SelectValue placeholder="Choisis un modèle" />
          </SelectTrigger>
          <SelectContent>
            {list.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.name || "Sans nom"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          onClick={() => {
            const id = `custom-${Date.now()}`;
            setList([...list, { id, name: "Nouveau modèle", language: "fr", purpose: "OTHER", subject: "", body: "" }]);
            setSelected(id);
          }}
        >
          <Plus /> Nouveau modèle
        </Button>
        {current && (
          <Button
            variant="ghost-secondary"
            onClick={() => {
              const rest = list.filter((t) => t.id !== selected);
              setList(rest);
              setSelected(rest[0]?.id ?? "");
            }}
          >
            <Trash2 /> Supprimer
          </Button>
        )}
      </div>
      {!current ? (
        <EmptyState icon={Mail} title="Aucun modèle" description="Crée ton premier modèle de message.">
          <Button
            variant="outline"
            onClick={() => {
              const id = `custom-${Date.now()}`;
              setList([{ id, name: "Nouveau modèle", language: "fr", purpose: "OTHER", subject: "", body: "" }]);
              setSelected(id);
            }}
          >
            <Plus /> Nouveau modèle
          </Button>
        </EmptyState>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField label="Nom du modèle">
              <Input value={current.name} onChange={(e) => update({ name: e.target.value })} aria-invalid={!current.name.trim()} />
            </FormField>
            <FormField label="Langue">
              <Select value={current.language} onValueChange={(l) => update({ language: l as "fr" | "en" })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fr">Français</SelectItem>
                  <SelectItem value="en">Anglais</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="Sert pour">
              <Select value={current.purpose} onValueChange={(p) => update({ purpose: p as EmailTemplate["purpose"] })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["APPLICATION", "LINKEDIN", "SPONTANEOUS", "FOLLOW_UP", "THANK_YOU", "NETWORKING", "WITHDRAW", "OTHER"] as const).map((p) => (
                    <SelectItem key={p} value={p}>
                      {PURPOSE_LABEL[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted-background px-3 py-2">
            <p className="copy-xs text-muted-foreground">Les informations en couleur sont remplies pour chaque candidature.</p>
            <InsertVariableMenu onInsert={(key) => (lastField.current === "subject" ? subjectRef : bodyRef).current?.insert(key)} />
          </div>
          <FormField label="Objet">
            <TemplateField ref={subjectRef} singleLine aria-label="Objet" value={current.subject} onFocus={() => (lastField.current = "subject")} onChange={(subject) => update({ subject })} placeholder="Pas d’objet pour un message LinkedIn" />
          </FormField>
          <FormField label="Message">
            <TemplateField ref={bodyRef} aria-label="Message" minRows={8} value={current.body} onFocus={() => (lastField.current = "body")} onChange={(body) => update({ body })} />
          </FormField>
          <div>
            <Button variant="ghost-secondary" size="sm" onClick={() => setPreview(!preview)} aria-expanded={preview}>
              <Eye /> {preview ? "Masquer l’exemple" : "Voir un exemple rempli"}
            </Button>
            {preview && <TemplatePreview template={current} />}
          </div>
        </div>
      )}
    </SettingsCard>
  );
}

function TemplatePreview({ template }: { template: EmailTemplate }) {
  const { userName } = useAppData();
  const values = { userName: userName || undefined };
  return (
    <div className="mt-2 space-y-2 rounded-xl border border-border bg-background p-4">
      {template.subject && <p className="heading-sm text-foreground">{previewTemplate(template.subject, values)}</p>}
      <p className="copy-sm whitespace-pre-wrap text-foreground">{previewTemplate(template.body, values)}</p>
      <p className="copy-xs text-faint">Exemple avec des informations fictives.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Automatisations
// ---------------------------------------------------------------------------

/** Each rule in words, with what its number means (null = no number to set). */
const RULE_TEXT: Record<RuleKey, { title: string; text: string; days: { before: string; unit: (n: number) => string } | null }> = {
  interview_prep_task: { title: "Préparer un entretien", text: "Ajoute une tâche de préparation avant chaque entretien prévu.", days: { before: "Échéance", unit: (n) => (n <= 1 ? "jour avant" : "jours avant") } },
  post_interview_thanks: { title: "Remercier après un entretien", text: "Ajoute une tâche pour envoyer un mot de remerciement.", days: { before: "Échéance", unit: (n) => (n <= 1 ? "jour après" : "jours après") } },
  deadline_urgent: { title: "Date limite proche", text: "Te prévient quand la date limite d’une candidature approche.", days: { before: "Prévenir", unit: (n) => (n <= 1 ? "jour avant" : "jours avant") } },
  missing_documents: { title: "Documents manquants", text: "Te prévient s’il manque des documents demandés avant la date limite.", days: { before: "Prévenir", unit: (n) => (n <= 1 ? "jour avant" : "jours avant") } },
  ghost_suggestion: { title: "Proposer « Sans réponse »", text: "Après tes relances restées sans réponse, te propose de classer la candidature. Les délais se règlent dans Relances.", days: null },
  offer_decision: { title: "Décider pour une offre", text: "Après une offre ou une admission, ajoute une tâche pour prendre ta décision.", days: { before: "Échéance", unit: (n) => (n <= 1 ? "jour après" : "jours après") } },
  stale_interview: { title: "Noter le résultat d’un entretien", text: "Te rappelle de noter comment s’est passé un entretien.", days: null },
};

export function AutomationSettings({ value }: { value: AppSettings["automation"] }) {
  const { run, pending } = useAction();
  const [v, setV] = useState(value);
  const dirty = JSON.stringify(v) !== JSON.stringify(value);
  return (
    <SettingsCard
      title="Automatisations"
      description="Des rappels et des tâches créés pour toi. Ils ne contactent jamais personne."
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() =>
              run(() => runRulesAction(), {
                success: (s) => {
                  const n = Object.values(s).reduce((a, b) => a + b, 0);
                  return n === 0 ? "Rien de nouveau" : n === 1 ? "1 nouveau rappel" : `${n} nouveaux rappels`;
                },
              })
            }
          >
            Vérifier maintenant
          </Button>
          <Button disabled={!dirty || pending} onClick={() => run(() => updateSettingsAction("automation", v), { success: "Automatisations enregistrées" })}>
            Enregistrer
          </Button>
        </>
      }
    >
      <ul className="divide-y divide-separator">
        {RULE_KEYS.map((key) => {
          const t = RULE_TEXT[key];
          const rule = v[key];
          return (
            <li key={key} className="flex flex-col gap-2 py-3 first:pt-0 sm:flex-row sm:items-center sm:gap-4">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <Switch className="mt-0.5" checked={rule.enabled} aria-label={t.title} onCheckedChange={(b) => setV({ ...v, [key]: { ...rule, enabled: b } })} />
                <div className="min-w-0">
                  <p className={cn("label-sm", rule.enabled ? "text-foreground" : "text-muted-foreground")}>{t.title}</p>
                  <p className="copy-xs text-muted-foreground">{t.text}</p>
                </div>
              </div>
              {t.days && (
                <div className={cn("flex items-center gap-2 pl-12 sm:pl-0", !rule.enabled && "opacity-50")}>
                  <span className="text-xs text-muted-foreground">{t.days.before}</span>
                  <UnitInput className="w-40" label={`${t.title} : ${t.days.before}`} value={rule.days} unit={t.days.unit(rule.days)} onChange={(n) => setV({ ...v, [key]: { ...rule, days: n } })} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="copy-xs text-muted-foreground">Toujours actif : la relance se prévoit quand tu postules, la checklist se coche quand tu joins un document, et les relances en attente s’arrêtent quand un entretien est prévu.</p>
    </SettingsCard>
  );
}

// ---------------------------------------------------------------------------
// Objectifs
// ---------------------------------------------------------------------------

const FAMILY_TEXT: Record<string, string> = { JOB: "Emplois", EDUCATION: "Études" };

const chip = "inline-flex h-5 items-center rounded-lg bg-primary-100 px-1.5 text-xs font-medium text-primary-700 dark:bg-stone-800 dark:text-stone-300";

export function GoalSettings({ goals }: { goals: Goal[] }) {
  const { run, pending } = useAction();
  const [title, setTitle] = useState("");
  const [metric, setMetric] = useState<string>("APPLICATIONS_SENT");
  const [target, setTarget] = useState(20);
  const [period, setPeriod] = useState<string>("MONTH");
  const [family, setFamily] = useState<string>(NONE);
  const [tag, setTag] = useState("");
  const suggested = goalTitle(metric, target, period);
  return (
    <SettingsCard title="Objectifs" description="Fixe-toi un rythme. Ta progression s’affiche sur le tableau de bord.">
      {goals.length === 0 ? (
        <EmptyState icon={Target} title="Aucun objectif pour l’instant" description="Par exemple : 20 candidatures envoyées par mois." className="py-6" />
      ) : (
        <ul className="surface-list rounded-xl">
          {goals.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1 space-y-1">
                <p className={cn("label-sm break-words", g.archived ? "text-muted-foreground" : "text-foreground")}>{g.title}</p>
                <div className="flex flex-wrap gap-1">
                  <span className={chip}>{METRICS.find((m) => m.value === g.metric)?.label ?? g.metric}</span>
                  <span className={chip}>
                    {g.target} {PERIODS.find((p) => p.value === g.period)?.per ?? ""}
                  </span>
                  {g.filters?.family && <span className={chip}>{FAMILY_TEXT[g.filters.family] ?? g.filters.family}</span>}
                  {g.filters?.tags?.map((t) => (
                    <span key={t} className={chip}>
                      Tag : {t}
                    </span>
                  ))}
                </div>
              </div>
              <Switch checked={!g.archived} aria-label={`Objectif « ${g.title} » actif`} onCheckedChange={(b) => run(() => updateGoalAction(g.id, { archived: !b }))} />
              <Button size="icon-xs" variant="ghost-secondary" onClick={() => run(() => deleteGoalAction(g.id), { success: "Objectif supprimé" })} aria-label={`Supprimer l’objectif ${g.title}`}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <SettingGroup title="Nouvel objectif" className="border-t border-separator pt-4">
        <div className="grid gap-3 @md:grid-cols-2">
          <FormField label="Ce que tu comptes">
            <Select value={metric} onValueChange={setMetric}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {METRICS.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <div className="grid grid-cols-[auto_1fr] gap-3">
            <FormField label="Combien">
              <UnitInput className="w-24" label="Combien" value={target} min={1} max={1000} unit="" onChange={setTarget} />
            </FormField>
            <FormField label="Par">
              <Select value={period} onValueChange={setPeriod}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERIODS.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </div>
          <FormField label="Pour">
            <Select value={family} onValueChange={setFamily}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Toutes les candidatures</SelectItem>
                <SelectItem value="JOB">Les emplois, stages et VIE</SelectItem>
                <SelectItem value="EDUCATION">Les études et formations</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          <FormField label="Avec le tag" hint="Facultatif">
            <Input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Par exemple : International" />
          </FormField>
          <FormField label="Nom" hint="Facultatif" className="@md:col-span-2">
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
              { success: "Objectif ajouté", onSuccess: () => (setTitle(""), setTag("")) },
            )
          }
        >
          <Plus /> Ajouter l’objectif
        </Button>
      </SettingGroup>
    </SettingsCard>
  );
}
