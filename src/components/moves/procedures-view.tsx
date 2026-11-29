"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { BadgeCheck, Building2, ChevronDown, ExternalLink, FileText, HeartPulse, Landmark, Plus, Receipt, ShieldCheck, Sparkles, Stamp, TramFront, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DueBadge } from "@/components/app/badges";
import { EmptyState } from "@/components/app/empty-state";
import { SectionHeader } from "@/components/app/sparkle";
import { useConfirm } from "@/components/app/confirm";
import { useAppData } from "@/components/app/app-data";
import { useAction } from "@/hooks/use-action";
import { addProcedureAction, addStepAction, addTemplateProceduresAction, deleteProcedureAction, deleteStepAction, researchProceduresAction, updateProcedureAction, updateStepAction } from "@/app/actions/moves";
import { OPEN_PROCEDURE_STATUSES, PROCEDURE_CATEGORIES, PROCEDURE_STATUSES, type ProcedureCategory, type ProcedureStatus } from "@/lib/procedures";
import { formatISODate } from "@/lib/dates";
import type { ProcedureView } from "@/server/services/procedures";
import { cn } from "@/lib/utils";

export interface ProcedureTemplatesInfo {
  countryCode: string | null;
  suggested: string[];
  all: { key: string; title: string; checkedAt: string; count: number; applied: boolean; caveats: string[] }[];
}

const CATEGORY_ICON: Record<ProcedureCategory, React.ComponentType<{ className?: string }>> = {
  VISA: Stamp,
  RESIDENCE: Building2,
  HEALTH: HeartPulse,
  TAX: Receipt,
  BANK: Landmark,
  TRANSPORT: TramFront,
  INSURANCE: ShieldCheck,
  OTHER: FileText,
};

/** "A et B" / "A and B", in the interface language. */
function listOf(items: string[], locale: string) {
  try {
    return new Intl.ListFormat(locale, { type: "conjunction" }).format(items);
  } catch {
    return items.join(", ");
  }
}

/** Procedures tab of a move: templates, Claude research, steps to tick, official links. */
export function ProceduresView({ moveId, country, procedures, templates }: { moveId: string; country: string | null; procedures: ProcedureView[]; templates: ProcedureTemplatesInfo }) {
  const t = useTranslations("moves.procedures");
  const locale = useLocale();
  const { dateLocale } = useAppData();
  const { run, pending } = useAction();
  const [researching, setResearching] = useState(false);
  const [adding, setAdding] = useState(false);
  const open = procedures.filter((p) => OPEN_PROCEDURE_STATUSES.includes(p.status));
  const closed = procedures.filter((p) => !OPEN_PROCEDURE_STATUSES.includes(p.status));
  const toApply = templates.all.filter((tpl) => templates.suggested.includes(tpl.key) && !tpl.applied);
  const toCheck = procedures.filter((p) => p.toCheck).length;
  const steps = procedures.flatMap((p) => p.steps);

  const applyTemplates = (keys?: string[]) => run(() => addTemplateProceduresAction(moveId, keys), { success: (d) => (d.added ? t("added", { count: d.added }) : t("allPresent")) });
  const research = () => {
    setResearching(true);
    run(() => researchProceduresAction(moveId), {
      success: (d) => (d.added ? t("found", { count: d.added }) : t("nothingNew")),
      onSuccess: () => setResearching(false),
      onError: () => setResearching(false),
    });
  };

  const actions = (
    <div className="flex flex-wrap gap-2">
      {toApply.length > 0 && (
        <Button variant="outline" onClick={() => applyTemplates(toApply.map((tpl) => tpl.key))} disabled={pending}>
          <Plus /> {t("addTemplates", { titles: toApply.map((tpl) => tpl.title).join(" + ") })}
        </Button>
      )}
      <Button variant="highlight" onClick={research} disabled={researching}>
        {researching ? <Spinner /> : <Sparkles />} {t("research")}
      </Button>
      <Button variant="ghost" onClick={() => setAdding((v) => !v)}>
        <Plus /> {t("newProcedure")}
      </Button>
    </div>
  );

  return (
    <div className="space-y-6">
      {procedures.length === 0 ? (
        <EmptyState
          icon={Stamp}
          title={t("emptyTitle")}
          description={
            toApply.length
              ? t("emptyWithTemplates", {
                  titles: listOf(
                    toApply.map((tpl) => tpl.title),
                    locale,
                  ),
                  date: formatISODate(toApply[0].checkedAt, "medium", dateLocale),
                })
              : t("emptyNoTemplate", { country: country ?? t("thisCountry") })
          }
        >
          {actions}
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="copy-sm text-muted-foreground">
            {t("summary", { open: open.length, done: steps.filter((s) => s.done).length, total: steps.length })}
            {toCheck ? ` · ${t("toCheckCount", { count: toCheck })}` : ""}
          </p>
          {actions}
        </div>
      )}

      {researching && <p className="copy-sm text-muted-foreground">{t("researching")}</p>}
      {adding && <NewProcedureForm moveId={moveId} onDone={() => setAdding(false)} />}

      {open.length > 0 && (
        <section className="space-y-2">
          <SectionHeader title={t("toDo")} count={open.length} />
          {open.map((p) => (
            <ProcedureCard key={p.id} p={p} />
          ))}
        </section>
      )}
      {closed.length > 0 && (
        <section className="space-y-2">
          <SectionHeader title={t("closed")} count={closed.length} />
          {closed.map((p) => (
            <ProcedureCard key={p.id} p={p} />
          ))}
        </section>
      )}
      {templates.all.some((tpl) => tpl.applied && tpl.caveats.length > 0) && (
        <details className="surface px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium text-foreground">{t("caveats")}</summary>
          <ul className="mt-2 space-y-1.5">
            {templates.all
              .filter((tpl) => tpl.applied)
              .flatMap((tpl) => tpl.caveats.map((c) => ({ key: `${tpl.key}:${c}`, text: c })))
              .map((c) => (
                <li key={c.key} className="copy-sm text-muted-foreground">
                  · {c.text}
                </li>
              ))}
          </ul>
        </details>
      )}
      {procedures.length > 0 && <p className="text-xs text-faint">{t("disclaimer")}</p>}
    </div>
  );
}

function ProcedureCard({ p }: { p: ProcedureView }) {
  const t = useTranslations("moves.procedures");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const { dateLocale } = useAppData();
  const { run } = useAction();
  const confirm = useConfirm();
  const [expanded, setExpanded] = useState(false);
  const [notes, setNotes] = useState(p.notes ?? "");
  const [step, setStep] = useState("");
  const Icon = CATEGORY_ICON[p.category];
  const doneSteps = p.steps.filter((s) => s.done).length;
  const closed = !OPEN_PROCEDURE_STATUSES.includes(p.status);
  const update = (patch: Record<string, unknown>, success?: string) => run(() => updateProcedureAction(p.id, patch), { success });
  // Conditions written as a full clause ("si…", "en cas de…", "if…") are shown as they are.
  const appliesIf = p.appliesIf ? (/^(si|en|tant|pour|lors|if|when|unless|for|while)\b/i.test(p.appliesIf) ? p.appliesIf : t("appliesIf", { condition: p.appliesIf })) : null;
  const source = p.source === "TEMPLATE" ? t("sourceTemplate", { key: p.templateKey ?? "" }) : p.source === "AI" ? t("sourceAi") : t("sourceManual");

  return (
    <div className={cn("overflow-hidden rounded-2xl border border-border bg-background", closed && "opacity-70")}>
      <div className="flex items-center gap-3 px-4 py-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted-background text-muted-foreground">
          <Icon className="size-4" />
        </span>
        <button type="button" onClick={() => setExpanded((v) => !v)} className="min-w-0 flex-1 text-left" aria-expanded={expanded}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={cn("text-sm font-medium text-foreground", p.status === "DONE" && "line-through")}>{p.title}</span>
            {p.dueDate && !closed && <DueBadge date={p.dueDate} />}
            {p.toCheck && (
              <Badge size="sm" variant="destructive">
                {t("toCheck")}
              </Badge>
            )}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {tl(`procedureCategory.${p.category}`)}
            {p.steps.length ? ` · ${t("stepsCount", { done: doneSteps, total: p.steps.length })}` : ""}
            {appliesIf ? ` · ${appliesIf}` : ""}
          </p>
        </button>
        <Select value={p.status} onValueChange={(s) => update({ status: s as ProcedureStatus })}>
          <SelectTrigger size="sm" className="w-36 shrink-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PROCEDURE_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {tl(`procedureStatus.${s}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="ghost" size="icon-sm" onClick={() => setExpanded((v) => !v)} aria-label={expanded ? t("collapse") : t("expand")}>
          <ChevronDown className={cn("transition-transform", expanded && "rotate-180")} />
        </Button>
      </div>

      {expanded && (
        <div className="space-y-4 border-t border-separator px-4 py-4">
          {p.summary && <p className="copy-sm text-foreground">{p.summary}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {p.officialUrl && (
              <Button size="xs" variant="outline" asChild>
                <a href={p.officialUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink /> {t("officialPage")}
                </a>
              </Button>
            )}
            {p.sources.map((s) => (
              <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" className="text-xs text-muted-foreground underline hover:text-foreground">
                {s.label}
              </a>
            ))}
            <span className="text-xs text-faint">
              {source}
              {p.checkedAt ? `, ${t("checkedOn", { date: formatISODate(p.checkedAt, "medium", dateLocale) })}` : ""}
            </span>
          </div>

          {p.steps.length > 0 && (
            <ul className="space-y-2">
              {p.steps.map((s) => (
                <li key={s.id} className="group/step flex items-start gap-2.5">
                  <Checkbox className="mt-0.5" checked={s.done} onCheckedChange={(v) => run(() => updateStepAction(s.id, { done: !!v }))} aria-label={s.title} />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className={cn("text-sm text-foreground", s.done && "text-muted-foreground line-through")}>
                      {s.title}
                      {s.officialUrl && (
                        <a href={s.officialUrl} target="_blank" rel="noopener noreferrer" className="ml-1.5 inline-flex align-middle text-muted-foreground hover:text-foreground" aria-label={t("officialLink")}>
                          <ExternalLink className="size-3.5" />
                        </a>
                      )}
                    </p>
                    {s.detail && <p className="text-xs text-muted-foreground">{s.detail}</p>}
                    {s.requiredDocuments.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {s.requiredDocuments.map((d) => (
                          <span key={d} className="rounded-md bg-muted-background px-1.5 py-0.5 text-[11px] text-muted-foreground">
                            {d}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <button type="button" onClick={() => run(() => deleteStepAction(s.id))} className="rounded p-0.5 text-faint opacity-0 hover:text-foreground group-hover/step:opacity-100" aria-label={t("removeStep", { title: s.title })}>
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <input
            value={step}
            onChange={(e) => setStep(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && step.trim()) {
                run(() => addStepAction(p.id, { title: step.trim() }), { onSuccess: () => setStep("") });
              }
            }}
            placeholder={t("addStepPlaceholder")}
            className="h-8 w-full rounded-lg border border-dashed border-border bg-transparent px-2 text-sm outline-none placeholder:text-faint focus:border-solid focus:border-border-form-active"
            aria-label={t("addStep")}
          />
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (p.notes ?? "") && update({ notes: notes.trim() || null }, t("noteSaved"))} rows={2} placeholder={t("notesPlaceholder")} className="text-sm" />
          <div className="flex flex-wrap items-center gap-2">
            {p.toCheck && (
              <Button size="xs" variant="outline" onClick={() => update({ verified: true }, t("markedChecked"))}>
                <BadgeCheck /> {t("iChecked")}
              </Button>
            )}
            <div className="ml-auto flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{t("due")}</span>
              <Input type="date" value={p.dueDate ?? ""} onChange={(e) => update({ dueDate: e.target.value || null })} className="h-7 w-36 text-xs" aria-label={t("due")} />
              <Button
                size="icon-xs"
                variant="ghost"
                onClick={async () => {
                  if (await confirm({ title: t("removeTitle"), description: p.title, confirmLabel: tc("remove"), destructive: true })) run(() => deleteProcedureAction(p.id), { success: t("removed") });
                }}
                aria-label={t("removeAria")}
              >
                <Trash2 />
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function NewProcedureForm({ moveId, onDone }: { moveId: string; onDone: () => void }) {
  const t = useTranslations("moves.procedures");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<ProcedureCategory>("OTHER");
  const [dueDate, setDueDate] = useState("");
  const [officialUrl, setOfficialUrl] = useState("");
  const submit = () =>
    run(() => addProcedureAction(moveId, { title: title.trim(), category, dueDate: dueDate || null, officialUrl: officialUrl.trim() || null }), { success: t("addedOne"), onSuccess: onDone });
  return (
    <div className="surface grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]">
      <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("titlePlaceholder")} aria-label={t("titleAria")} />
      <Select value={category} onValueChange={(c) => setCategory(c as ProcedureCategory)}>
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PROCEDURE_CATEGORIES.map((c) => (
            <SelectItem key={c} value={c}>
              {tl(`procedureCategory.${c}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} aria-label={t("due")} />
      <Input value={officialUrl} onChange={(e) => setOfficialUrl(e.target.value)} placeholder={t("officialUrlPlaceholder")} className="sm:col-span-2" aria-label={t("officialLink")} />
      <Button onClick={submit} disabled={!title.trim() || pending}>
        {tc("add")}
      </Button>
    </div>
  );
}
