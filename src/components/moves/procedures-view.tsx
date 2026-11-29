"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { BadgeCheck, Building2, ChevronDown, ExternalLink, FileText, HeartPulse, Landmark, MoreHorizontal, Plus, Receipt, ShieldCheck, Sparkles, Stamp, TramFront, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DueBadge } from "@/components/app/badges";
import { EmptyState } from "@/components/app/empty-state";
import { SectionHeader } from "@/components/app/sparkle";
import { useConfirm } from "@/components/app/confirm";
import { useAppData } from "@/components/app/app-data";
import { useAction } from "@/hooks/use-action";
import { addProcedureAction, addStepAction, addTemplateProceduresAction, deleteProcedureAction, researchProceduresAction, updateProcedureAction } from "@/app/actions/moves";
import { isResolved, moveProceduresOverview, PROCEDURE_CATEGORIES, PROCEDURE_STATUSES, procedureProgress, type ProcedureCategory, type ProcedureStatus } from "@/lib/procedures";
import { formatISODate } from "@/lib/dates";
import type { ProcedureView } from "@/server/services/procedures";
import { cn } from "@/lib/utils";
import { listOf, ProcedureSteps, ProgressSegments, StatusChip, type LibraryDocument } from "./procedure-stepper";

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

interface Focus {
  procedureId: string;
  stepId: string | null;
  nonce: number;
}

/**
 * « Démarches » tab of a move: where the whole move stands, then one card per procedure with its steps (stepper),
 * the documents each step needs, what it brings, and the official links. Templates and Claude research add them.
 */
export function ProceduresView({
  moveId,
  country,
  procedures,
  templates,
  documents,
  initialStepId,
}: {
  moveId: string;
  country: string | null;
  procedures: ProcedureView[];
  templates: ProcedureTemplatesInfo;
  documents: LibraryDocument[];
  initialStepId?: string | null;
}) {
  const t = useTranslations("moves.procedures");
  const locale = useLocale();
  const { dateLocale } = useAppData();
  const { run, pending } = useAction();
  const [researching, setResearching] = useState(false);
  const [adding, setAdding] = useState(false);
  const [focus, setFocus] = useState<Focus | null>(() => {
    const p = initialStepId ? procedures.find((x) => x.steps.some((s) => s.id === initialStepId)) : null;
    return p ? { procedureId: p.id, stepId: initialStepId!, nonce: 0 } : null;
  });
  const { today } = useAppData();
  const open = procedures.filter((p) => !isResolved(procedureProgress(p, today).state));
  const closed = procedures.filter((p) => isResolved(procedureProgress(p, today).state));
  const toApply = templates.all.filter((tpl) => templates.suggested.includes(tpl.key) && !tpl.applied);
  const toCheck = procedures.filter((p) => p.toCheck).length;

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
        <>
          <MoveOverview procedures={procedures} onShow={(procedureId, stepId) => setFocus((f) => ({ procedureId, stepId, nonce: (f?.nonce ?? 0) + 1 }))} />
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="copy-sm text-muted-foreground">{toCheck ? t("toCheckCount", { count: toCheck }) : null}</p>
            {actions}
          </div>
        </>
      )}

      {researching && <p className="copy-sm text-muted-foreground">{t("researching")}</p>}
      {adding && <NewProcedureForm moveId={moveId} onDone={() => setAdding(false)} />}

      {open.length > 0 && (
        <section className="space-y-3">
          <SectionHeader title={t("toDo")} count={open.length} />
          {open.map((p, i) => (
            <ProcedureCard key={p.id} p={p} documents={documents} defaultOpen={i === 0 && !focus} focus={focus?.procedureId === p.id ? focus : null} />
          ))}
        </section>
      )}
      {closed.length > 0 && (
        <section className="space-y-3">
          <SectionHeader title={t("closed")} count={closed.length} />
          {closed.map((p) => (
            <ProcedureCard key={p.id} p={p} documents={documents} defaultOpen={false} focus={focus?.procedureId === p.id ? focus : null} />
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

/** « Où j'en suis » for the whole move: procedures under way, waiting for a reply, done, and the next step. */
function MoveOverview({ procedures, onShow }: { procedures: ProcedureView[]; onShow: (procedureId: string, stepId: string | null) => void }) {
  const t = useTranslations("moves.procedures");
  const { today } = useAppData();
  const o = moveProceduresOverview(procedures, today);
  const facts = [o.open ? t("overview.open", { count: o.open }) : null, o.waiting ? t("overview.waiting", { count: o.waiting }) : null, o.done ? t("overview.done", { count: o.done }) : null].filter(Boolean);
  const pct = o.steps.total ? Math.round((o.steps.resolved / o.steps.total) * 100) : 0;
  return (
    <div className="surface grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] md:items-center">
      <div className="min-w-0 space-y-2">
        <p className="heading-sm text-muted-foreground">{t("overview.title")}</p>
        <p className="heading-lg text-foreground">{o.open ? facts.join(" · ") : t("overview.allDone")}</p>
        {o.steps.total > 0 && (
          <div className="flex items-center gap-3">
            <div className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-border" role="img" aria-label={t("overview.steps", { done: o.steps.resolved, total: o.steps.total })}>
              <div className="h-full rounded-full bg-emerald-500 transition-[width] dark:bg-emerald-400" style={{ width: `${pct}%` }} />
            </div>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{t("overview.steps", { done: o.steps.resolved, total: o.steps.total })}</span>
          </div>
        )}
        {o.waitingTooLong > 0 && (
          <p className="flex items-center gap-1.5 text-xs font-medium text-warning-700">
            <TriangleAlert className="size-3.5 shrink-0" />
            {t("overview.tooLong", { count: o.waitingTooLong })}
          </p>
        )}
      </div>
      {o.open > 0 && (
        <div className="min-w-0 rounded-xl border border-separator bg-background p-3">
          <p className="label-xs text-muted-foreground">{t("overview.next")}</p>
          {o.next ? (
            <div className="mt-1 flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{o.next.step.title}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  <span className="truncate">{o.next.procedure.title}</span>
                  {o.next.dueDate && <DueBadge date={o.next.dueDate} />}
                </p>
              </div>
              <Button size="xs" variant="outline" onClick={() => onShow(o.next!.procedure.id, o.next!.step.id ?? null)}>
                {t("overview.see")}
              </Button>
            </div>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">{t("overview.noNext")}</p>
          )}
        </div>
      )}
    </div>
  );
}

function ProcedureCard({ p, documents, defaultOpen, focus }: { p: ProcedureView; documents: LibraryDocument[]; defaultOpen: boolean; focus: Focus | null }) {
  const t = useTranslations("moves.procedures");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const { today, dateLocale } = useAppData();
  const { run } = useAction();
  const confirm = useConfirm();
  const [expanded, setExpanded] = useState(defaultOpen || !!focus);
  const [notes, setNotes] = useState(p.notes ?? "");
  const [step, setStep] = useState("");
  // Shown from « Où j'en suis » or Today: opened (the step itself scrolls into view).
  const [seenFocus, setSeenFocus] = useState(focus?.nonce ?? null);
  if (focus && focus.nonce !== seenFocus) {
    setSeenFocus(focus.nonce);
    setExpanded(true);
  }
  useEffect(() => {
    if (focus && !focus.stepId) document.getElementById(`procedure-${p.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focus, p.id]);
  const Icon = CATEGORY_ICON[p.category];
  const progress = procedureProgress(p, today);
  const closed = isResolved(progress.state);
  const update = (patch: Record<string, unknown>, success?: string) => run(() => updateProcedureAction(p.id, patch), { success });
  // Conditions written as a full clause ("si…", "en cas de…", "if…") are shown as they are.
  const appliesIf = p.appliesIf ? (/^(si|en|tant|pour|lors|if|when|unless|for|while)\b/i.test(p.appliesIf) ? p.appliesIf : t("appliesIf", { condition: p.appliesIf })) : null;
  const source = p.source === "TEMPLATE" ? t("sourceTemplate", { key: p.templateKey ?? "" }) : p.source === "AI" ? t("sourceAi") : t("sourceManual");
  const where = progress.current
    ? `${t("card.stepOf", { position: progress.current.index + 1, total: progress.total, title: progress.current.step.title })}${progress.current.waitingDays !== null ? ` · ${(progress.current.waitingDays === 0 ? t("card.waitingToday") : t("card.waitingSince", { days: progress.current.waitingDays }))}` : ""}`
    : p.steps.length
      ? t("card.allStepsDone")
      : null;

  return (
    <div id={`procedure-${p.id}`} className={cn("scroll-mt-20 overflow-hidden rounded-2xl border border-border bg-background", closed && "opacity-75")}>
      <div className="flex items-start gap-3 px-4 py-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted-background text-muted-foreground">
          <Icon className="size-4" />
        </span>
        <button type="button" onClick={() => setExpanded((v) => !v)} className="min-w-0 flex-1 text-left" aria-expanded={expanded}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={cn("text-sm font-medium text-foreground", progress.state === "NOT_NEEDED" && "line-through")}>{p.title}</span>
            <StatusChip status={progress.state} kind="state" />
            {p.dueDate && !closed && <DueBadge date={p.dueDate} />}
            {p.toCheck && (
              <Badge size="sm" variant="destructive">
                {t("toCheck")}
              </Badge>
            )}
          </div>
          <p className={cn("mt-0.5 text-xs", progress.current?.waitingTooLong ? "text-warning-700" : "text-muted-foreground")}>
            {tl(`procedureCategory.${p.category}`)}
            {where ? ` · ${where}` : appliesIf ? ` · ${appliesIf}` : ""}
          </p>
          {p.steps.length > 1 && <ProgressSegments steps={p.steps} label={t("card.progressAria", { done: progress.resolved, total: progress.total })} className="mt-2 max-w-md" />}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost-secondary" size="icon-sm" aria-label={t("card.more")}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>{t("card.status")}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={p.status} onValueChange={(s) => update({ status: s as ProcedureStatus })}>
                  {PROCEDURE_STATUSES.map((s) => (
                    <DropdownMenuRadioItem key={s} value={s}>
                      {t(`state.${s}`)}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            {p.toCheck && (
              <DropdownMenuItem onClick={() => update({ verified: true }, t("markedChecked"))}>
                <BadgeCheck /> {t("iChecked")}
              </DropdownMenuItem>
            )}
            {p.status === "NOT_NEEDED" ? (
              <DropdownMenuItem onClick={() => update({ status: "TODO" })}>{t("card.reopen")}</DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => update({ status: "NOT_NEEDED" })}>{t("card.markNotNeeded")}</DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onClick={async () => {
                if (await confirm({ title: t("removeTitle"), description: p.title, confirmLabel: tc("remove"), destructive: true })) run(() => deleteProcedureAction(p.id), { success: t("removed") });
              }}
            >
              <Trash2 /> {t("removeAria")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="ghost" size="icon-sm" onClick={() => setExpanded((v) => !v)} aria-label={expanded ? t("collapse") : t("expand")}>
          <ChevronDown className={cn("transition-transform", expanded && "rotate-180")} />
        </Button>
      </div>

      {expanded && (
        <div className="space-y-5 border-t border-separator px-4 py-4">
          {(p.summary || appliesIf) && (
            <div className="space-y-1">
              {p.summary && <p className="copy-sm text-foreground">{p.summary}</p>}
              {appliesIf && where && <p className="text-xs text-muted-foreground">{appliesIf}</p>}
            </div>
          )}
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
            {p.toCheck && (
              <Button size="xs" variant="ghost" onClick={() => update({ verified: true }, t("markedChecked"))}>
                <BadgeCheck /> {t("iChecked")}
              </Button>
            )}
          </div>

          {p.steps.length > 0 ? <ProcedureSteps steps={p.steps} documents={documents} focusStepId={focus?.stepId ?? null} focusNonce={focus?.nonce} /> : <p className="copy-sm text-muted-foreground">{t("card.noSteps")}</p>}

          <input
            value={step}
            onChange={(e) => setStep(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && step.trim()) {
                run(() => addStepAction(p.id, { title: step.trim() }), { onSuccess: () => setStep("") });
              }
            }}
            placeholder={t("addStepPlaceholder")}
            className="h-9 w-full rounded-lg border border-dashed border-border bg-transparent px-3 text-sm outline-none placeholder:text-faint focus:border-solid focus:border-border-form-active"
            aria-label={t("addStep")}
          />
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (p.notes ?? "") && update({ notes: notes.trim() || null }, t("noteSaved"))} rows={2} placeholder={t("notesPlaceholder")} className="text-sm" />
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{t("due")}</span>
              <Input type="date" value={p.dueDate ?? ""} onChange={(e) => update({ dueDate: e.target.value || null })} className="h-8 w-40 text-xs" aria-label={t("due")} />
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
