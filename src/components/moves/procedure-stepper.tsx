"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, Check, ExternalLink, FileCheck2, FileText, FileWarning, Hourglass, Minus, MoreHorizontal, Paperclip, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { DateInput, FormField } from "@/components/app/fields";
import { useConfirm } from "@/components/app/confirm";
import { useAppData } from "@/components/app/app-data";
import { useAction } from "@/hooks/use-action";
import { attachStepFileAction, deleteStepAction, moveStepAction, updateStepAction } from "@/app/actions/moves";
import {
  expectedAnswerDate,
  isResolved,
  PROCEDURE_STATUSES,
  requiredDocumentsState,
  STEP_OUTCOME_KINDS,
  stepStatusOf,
  waitingDays,
  waitingTooLong,
  type ProcedureStatus,
  type StepOutcomeKind,
} from "@/lib/procedures";
import { formatISODate } from "@/lib/dates";
import { normalizeText } from "@/lib/text";
import type { ProcedureStep } from "@/server/db/schema";
import { cn } from "@/lib/utils";

/** A document of the library, as the steps show it. */
export interface LibraryDocument {
  id: string;
  name: string;
}

/** "A et B" / "A and B", in the interface language. */
export function listOf(items: string[], locale: string) {
  try {
    return new Intl.ListFormat(locale, { type: "conjunction" }).format(items);
  } catch {
    return items.join(", ");
  }
}

const SEGMENT: Record<ProcedureStatus, string> = {
  DONE: "bg-emerald-500 dark:bg-emerald-400",
  NOT_NEEDED: "bg-faint/40",
  WAITING: "bg-info-400",
  IN_PROGRESS: "bg-highlight-400",
  TODO: "bg-border",
};

/** One segment per step, colored by where it stands. */
export function ProgressSegments({ steps, label, className }: { steps: { status: ProcedureStatus }[]; label: string; className?: string }) {
  return (
    <div className={cn("flex h-1.5 w-full gap-0.5", className)} role="img" aria-label={label}>
      {steps.map((s, i) => (
        <span key={i} className={cn("h-full min-w-1 flex-1 rounded-full", SEGMENT[s.status])} />
      ))}
    </div>
  );
}

const CHIP_VARIANT: Record<ProcedureStatus, "success" | "info" | "highlight" | "default" | "outline"> = {
  DONE: "success",
  WAITING: "info",
  IN_PROGRESS: "highlight",
  TODO: "outline",
  NOT_NEEDED: "default",
};

/** Status chip of a step (`kind="step"`) or of a whole procedure (`kind="state"`). */
export function StatusChip({ status, kind }: { status: ProcedureStatus; kind: "step" | "state" }) {
  const t = useTranslations("moves.procedures");
  return (
    <Badge size="sm" variant={CHIP_VARIANT[status]}>
      {status === "WAITING" && <Hourglass />}
      {status === "DONE" && <Check />}
      {kind === "step" ? t(`stepStatus.${status}`) : t(`state.${status}`)}
    </Badge>
  );
}

export function StepDot({ status, index, current }: { status: ProcedureStatus; index: number; current: boolean }) {
  return (
    <span
      className={cn(
        "relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums",
        status === "DONE" && "border-transparent bg-emerald-500 text-white dark:bg-emerald-500",
        status === "NOT_NEEDED" && "border-dashed border-border bg-background text-faint",
        status === "WAITING" && "border-transparent bg-info-100 text-info-700",
        status === "IN_PROGRESS" && "border-highlight-500 bg-highlight-50 text-highlight-700",
        status === "TODO" && "border-border bg-background text-muted-foreground",
        current && (status === "WAITING" ? "ring-4 ring-info-50" : "ring-4 ring-highlight-50"),
      )}
      aria-hidden
    >
      {status === "DONE" ? <Check className="size-3.5" strokeWidth={3} /> : status === "NOT_NEEDED" ? <Minus className="size-3.5" /> : status === "WAITING" ? <Hourglass className="size-3.5" /> : index + 1}
    </span>
  );
}

/** Vertical stepper of a procedure: each step with its status, timing, documents, what it brings, and its actions. */
export function ProcedureSteps({ steps, documents, focusStepId, focusNonce }: { steps: ProcedureStep[]; documents: LibraryDocument[]; focusStepId?: string | null; focusNonce?: number }) {
  const currentIndex = steps.findIndex((s) => !isResolved(stepStatusOf(s)));
  const [open, setOpen] = useState<Set<string>>(() => new Set([focusStepId ?? steps[currentIndex]?.id].filter((x): x is string => !!x)));
  // A step to show (from Today, or « Voir »): opened, then scrolled to.
  const focusKey = focusStepId ? `${focusStepId}:${focusNonce ?? 0}` : null;
  const [seenFocus, setSeenFocus] = useState(focusKey);
  if (focusKey !== seenFocus) {
    setSeenFocus(focusKey);
    if (focusStepId && !open.has(focusStepId)) setOpen(new Set(open).add(focusStepId));
  }
  useEffect(() => {
    if (!focusStepId) return;
    const timer = setTimeout(() => document.getElementById(`step-${focusStepId}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
    return () => clearTimeout(timer);
  }, [focusStepId, focusNonce]);
  const toggle = (id: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <ol className="space-y-0">
      {steps.map((s, i) => (
        <StepItem
          key={s.id}
          step={s}
          index={i}
          total={steps.length}
          current={i === currentIndex}
          nextTitle={steps.slice(i + 1).find((x) => !isResolved(stepStatusOf(x)))?.title ?? null}
          open={open.has(s.id)}
          onToggle={() => toggle(s.id)}
          documents={documents}
        />
      ))}
    </ol>
  );
}

function StepItem({
  step,
  index,
  total,
  current,
  nextTitle,
  open,
  onToggle,
  documents,
}: {
  step: ProcedureStep;
  index: number;
  total: number;
  current: boolean;
  nextTitle: string | null;
  open: boolean;
  onToggle: () => void;
  documents: LibraryDocument[];
}) {
  const t = useTranslations("moves.procedures");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { today, dateLocale } = useAppData();
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [notes, setNotes] = useState(step.notes ?? "");
  const [editing, setEditing] = useState(false);
  const status = stepStatusOf(step);
  const resolved = isResolved(status);
  const days = waitingDays(step, today);
  const late = waitingTooLong(step, today);
  const answerBy = expectedAnswerDate(step);
  const byId = new Map(documents.map((d) => [d.id, d]));
  const required = requiredDocumentsState(step).map((d) => ({ ...d, document: d.documentId ? (byId.get(d.documentId) ?? null) : null }));
  const missing = required.filter((d) => !d.document).length;
  const received = step.receivedDocumentIds.map((id) => byId.get(id)).filter((d): d is LibraryDocument => !!d);
  const outcomes = step.outcomeKinds.filter((k) => STEP_OUTCOME_KINDS.includes(k));

  const setStatus = (next: ProcedureStatus) =>
    run(() => updateStepAction(step.id, { status: next }), {
      success: next === "DONE" ? (nextTitle ? t("step.nextToast", { title: nextTitle }) : t("step.markedDone")) : next === "WAITING" ? t("step.markedWaiting") : t("step.updated"),
    });
  const linkRequired = (label: string, documentId: string) =>
    run(() => updateStepAction(step.id, { documentLinks: [...step.documentLinks.filter((l) => normalizeText(l.label) !== normalizeText(label)), { label, documentId }] }), { success: t("picker.linked") });
  const unlinkRequired = (label: string) => run(() => updateStepAction(step.id, { documentLinks: step.documentLinks.filter((l) => normalizeText(l.label) !== normalizeText(label)) }), { success: t("picker.unlinked") });
  const addReceived = (documentId: string) => run(() => updateStepAction(step.id, { receivedDocumentIds: [...new Set([...step.receivedDocumentIds, documentId])] }), { success: t("picker.linked") });
  const removeReceived = (documentId: string) => run(() => updateStepAction(step.id, { receivedDocumentIds: step.receivedDocumentIds.filter((id) => id !== documentId) }), { success: t("picker.unlinked") });
  const upload = (file: File, role: "required" | "received", label?: string) => {
    const form = new FormData();
    form.set("file", file);
    form.set("role", role);
    if (label) form.set("label", label);
    return run(() => attachStepFileAction(step.id, form), { success: (d) => (d.duplicate ? t("picker.alreadyThere") : t("picker.added")) });
  };

  const timing: React.ReactNode[] = [];
  if (step.dueDate && !resolved) timing.push(<DueBadge key="due" date={step.dueDate} />);
  if (status === "WAITING" && days !== null) {
    timing.push(
      <span key="wait" className={cn("text-xs", late ? "font-medium text-warning-700" : "text-info-800")}>
        {days === 0 ? t("step.waitingToday") : t("step.waitingFor", { days })}
        {answerBy ? `, ${t("step.answerBy", { date: formatISODate(answerBy, "medium", dateLocale) })}` : ""}
      </span>,
    );
  } else if (step.expectedDays && !resolved) {
    timing.push(
      <span key="exp" className="text-xs text-muted-foreground">
        {step.expectedDays % 7 === 0 && step.expectedDays >= 14 ? t("step.expectedWeeks", { weeks: step.expectedDays / 7 }) : t("step.expectedDays", { days: step.expectedDays })}
      </span>,
    );
  }

  return (
    <li id={`step-${step.id}`} className="relative flex scroll-mt-24 gap-3 pb-5 last:pb-0">
      {index < total - 1 && <span aria-hidden className={cn("absolute top-8 bottom-1 left-[13.5px] w-px", resolved ? "bg-emerald-300 dark:bg-emerald-800" : "bg-border")} />}
      <StepDot status={status} index={index} current={current} />
      <div className={cn("min-w-0 flex-1 pt-0.5", pending && "opacity-60")}>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <button type="button" onClick={onToggle} aria-expanded={open} aria-label={t("step.toggle", { title: step.title })} className="text-left">
              <span className={cn("text-sm font-medium text-foreground hover:underline", status === "NOT_NEEDED" && "text-muted-foreground line-through", status === "DONE" && "text-muted-foreground")}>{step.title}</span>
            </button>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              <StatusChip status={status} kind="step" />
              {timing}
              {!open && missing > 0 && !resolved && (
                <span className="inline-flex items-center gap-1 text-xs text-warning-700">
                  <FileWarning className="size-3.5" />
                  {required.length === 1 ? required[0].label : `${missing}/${required.length}`}
                </span>
              )}
              {!open && outcomes.length > 0 && !resolved && <span className="text-xs text-muted-foreground">→ {listOf(outcomes.map((k) => t(`outcomeChip.${k}`)), locale)}</span>}
            </div>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost-secondary" size="icon-xs" aria-label={t("step.more")}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{t("step.setStatus")}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuRadioGroup value={status} onValueChange={(v) => setStatus(v as ProcedureStatus)}>
                    {PROCEDURE_STATUSES.map((s) => (
                      <DropdownMenuRadioItem key={s} value={s}>
                        {t(`stepStatus.${s}`)}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuItem onClick={() => setEditing(true)}>
                <Pencil /> {t("step.edit")}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={index === 0} onClick={() => run(() => moveStepAction(step.id, -1))}>
                <ArrowUp /> {t("step.moveUp")}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={index === total - 1} onClick={() => run(() => moveStepAction(step.id, 1))}>
                <ArrowDown /> {t("step.moveDown")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={async () => {
                  if (await confirm({ title: t("step.removeTitle"), description: step.title, confirmLabel: tc("delete"), destructive: true })) run(() => deleteStepAction(step.id), { success: t("step.removed") });
                }}
              >
                <Trash2 /> {t("step.remove")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {open && (
          <div className="mt-3 space-y-3">
            {step.detail && <p className="copy-sm text-muted-foreground">{step.detail}</p>}
            {late && <p className="text-xs font-medium text-warning-700">{t("step.tooLong")}</p>}

            {required.length > 0 && (
              <div className="space-y-1.5">
                <p className="label-xs text-muted-foreground">{t("step.documents")}</p>
                <ul className="space-y-1">
                  {required.map((d) => (
                    <li key={d.label} className="flex flex-wrap items-center gap-2 text-sm">
                      {d.document ? (
                        <>
                          <FileCheck2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <span className="text-foreground">{d.label}</span>
                          <Link href={`/documents/${d.document.id}`} className="inline-flex min-w-0 items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-700 hover:underline dark:bg-emerald-950 dark:text-emerald-300" aria-label={t("picker.open", { name: d.document.name })}>
                            <FileText className="size-3 shrink-0" />
                            <span className="truncate">{d.document.name}</span>
                          </Link>
                          <button type="button" onClick={() => unlinkRequired(d.label)} className="rounded p-0.5 text-faint hover:text-foreground" aria-label={t("step.unlink", { name: d.document.name })}>
                            <X className="size-3.5" />
                          </button>
                        </>
                      ) : (
                        <>
                          <FileWarning className={cn("size-4 shrink-0", resolved ? "text-faint" : "text-warning-500")} />
                          <span className="text-foreground">{d.label}</span>
                          {!resolved && <span className="rounded-md bg-warning-50 px-1.5 py-0.5 text-[11px] font-medium text-warning-700">{t("step.missing")}</span>}
                          <DocumentPicker documents={documents} onPick={(id) => linkRequired(d.label, id)} onUpload={(f) => upload(f, "required", d.label)}>
                            <Button size="xs" variant="ghost">
                              <Plus /> {t("step.addDocument")}
                            </Button>
                          </DocumentPicker>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(outcomes.length > 0 || step.outcome) && (
              <div className="space-y-1 rounded-xl border border-separator bg-muted-background px-3 py-2.5">
                <p className="label-xs text-muted-foreground">{t("step.next")}</p>
                {outcomes.length > 0 && <p className="text-sm text-foreground">{t("step.receives", { items: listOf(outcomes.map((k) => t(`outcomeKind.${k}`)), locale) })}</p>}
                {step.outcome && <p className="text-xs text-muted-foreground">{step.outcome}</p>}
              </div>
            )}

            <div className="space-y-1.5">
              {received.length > 0 && <p className="label-xs text-muted-foreground">{t("step.received")}</p>}
              <div className="flex flex-wrap items-center gap-1.5">
                {received.map((d) => (
                  <span key={d.id} className="inline-flex max-w-full items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                    <Link href={`/documents/${d.id}`} className="inline-flex min-w-0 items-center gap-1 hover:underline" aria-label={t("picker.open", { name: d.name })}>
                      <Paperclip className="size-3 shrink-0" />
                      <span className="truncate">{d.name}</span>
                    </Link>
                    <button type="button" onClick={() => removeReceived(d.id)} className="rounded text-emerald-700/60 hover:text-emerald-800 dark:text-emerald-300/60" aria-label={t("step.unlink", { name: d.name })}>
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
                {(status === "WAITING" || status === "IN_PROGRESS" || received.length > 0 || outcomes.length > 0) && (
                  <DocumentPicker documents={documents} onPick={addReceived} onUpload={(f) => upload(f, "received")}>
                    <Button size="xs" variant="outline">
                      <Paperclip /> {t("step.attachReceived")}
                    </Button>
                  </DocumentPicker>
                )}
                {step.officialUrl && (
                  <Button size="xs" variant="outline" asChild>
                    <a href={step.officialUrl} target="_blank" rel="noopener noreferrer">
                      <ExternalLink /> {t("step.officialPage")}
                    </a>
                  </Button>
                )}
              </div>
            </div>

            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => notes !== (step.notes ?? "") && run(() => updateStepAction(step.id, { notes: notes.trim() || null }), { success: t("step.noteSaved") })}
              rows={notes ? 2 : 1}
              placeholder={t("step.notesPlaceholder")}
              className="min-h-9 text-sm"
            />

            <div className="flex flex-wrap items-center gap-2">
              {(status === "TODO" || status === "IN_PROGRESS") && (
                <>
                  <Button size="sm" onClick={() => setStatus("DONE")} disabled={pending}>
                    <Check /> {t("step.done")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setStatus("WAITING")} disabled={pending}>
                    <Hourglass /> {t("step.sent")}
                  </Button>
                </>
              )}
              {status === "WAITING" && (
                <Button size="sm" onClick={() => setStatus("DONE")} disabled={pending}>
                  <Check /> {t("step.gotAnswer")}
                </Button>
              )}
              {resolved && (
                <Button size="sm" variant="ghost" onClick={() => setStatus("TODO")} disabled={pending}>
                  {t("step.reopen")}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
      {editing && <StepEditorDialog step={step} open={editing} onOpenChange={setEditing} />}
    </li>
  );
}

/** Pick a document of the library, or add a file from the computer. */
function DocumentPicker({ documents, onPick, onUpload, children }: { documents: LibraryDocument[]; onPick: (id: string) => void; onUpload: (file: File) => void; children: React.ReactNode }) {
  const t = useTranslations("moves.procedures");
  const [open, setOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>{children}</PopoverTrigger>
        <PopoverContent className="w-72 p-0" align="start">
          <Command>
            {documents.length > 6 && <CommandInput placeholder={t("picker.search")} />}
            <CommandList>
              {documents.length > 0 && <CommandEmpty>{t("picker.empty")}</CommandEmpty>}
              {documents.length > 0 && (
                <CommandGroup heading={t("picker.library")}>
                  {documents.map((d) => (
                    <CommandItem
                      key={d.id}
                      value={`${d.name} ${d.id}`}
                      onSelect={() => {
                        onPick(d.id);
                        setOpen(false);
                      }}
                    >
                      <FileText /> <span className="truncate">{d.name}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
            <div className={cn("p-1", documents.length > 0 && "border-t border-separator")}>
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={() => {
                  setOpen(false);
                  fileRef.current?.click();
                }}
              >
                <Upload /> {t("picker.upload")}
              </Button>
            </div>
          </Command>
        </PopoverContent>
      </Popover>
      <input
        ref={fileRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onUpload(file);
          e.target.value = "";
        }}
      />
    </>
  );
}

/** Everything about a step: title, detail, timing, documents to provide, what it brings. */
function StepEditorDialog({ step, open, onOpenChange }: { step: ProcedureStep; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("moves.procedures");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const [title, setTitle] = useState(step.title);
  const [detail, setDetail] = useState(step.detail ?? "");
  const [dueDate, setDueDate] = useState<string | null>(step.dueDate);
  const [expected, setExpected] = useState(step.expectedDays ? String(step.expectedDays) : "");
  const [officialUrl, setOfficialUrl] = useState(step.officialUrl ?? "");
  const [docs, setDocs] = useState(step.requiredDocuments.join("\n"));
  const [kinds, setKinds] = useState<StepOutcomeKind[]>(step.outcomeKinds);
  const [outcome, setOutcome] = useState(step.outcome ?? "");
  const days = Number.parseInt(expected, 10);
  const save = () =>
    run(
      () =>
        updateStepAction(step.id, {
          title: title.trim(),
          detail: detail.trim() || null,
          dueDate,
          expectedDays: Number.isFinite(days) && days >= 1 && days <= 730 ? days : null,
          officialUrl: officialUrl.trim() || null,
          requiredDocuments: [...new Set(docs.split("\n").map((d) => d.trim()).filter(Boolean))].slice(0, 15),
          outcome: outcome.trim() || null,
          outcomeKinds: kinds,
        }),
      { success: t("editor.saved"), onSuccess: () => onOpenChange(false) },
    );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("editor.title")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={t("editor.name")} htmlFor={`st-title-${step.id}`} className="sm:col-span-2" required>
            <Input id={`st-title-${step.id}`} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
          </FormField>
          <FormField label={t("editor.detail")} htmlFor={`st-detail-${step.id}`} className="sm:col-span-2">
            <Textarea id={`st-detail-${step.id}`} value={detail} onChange={(e) => setDetail(e.target.value)} rows={3} />
          </FormField>
          <FormField label={t("editor.due")} htmlFor={`st-due-${step.id}`}>
            <DateInput id={`st-due-${step.id}`} value={dueDate} onChange={setDueDate} />
          </FormField>
          <FormField label={t("editor.expectedDays")} htmlFor={`st-days-${step.id}`} hint={t("editor.expectedHint")}>
            <Input id={`st-days-${step.id}`} type="number" inputMode="numeric" min={1} max={730} value={expected} onChange={(e) => setExpected(e.target.value)} />
          </FormField>
          <FormField label={t("editor.officialUrl")} htmlFor={`st-url-${step.id}`} className="sm:col-span-2">
            <Input id={`st-url-${step.id}`} value={officialUrl} onChange={(e) => setOfficialUrl(e.target.value)} placeholder="https://" />
          </FormField>
          <FormField label={t("editor.documents")} htmlFor={`st-docs-${step.id}`} hint={t("editor.documentsHint")} className="sm:col-span-2">
            <Textarea id={`st-docs-${step.id}`} value={docs} onChange={(e) => setDocs(e.target.value)} rows={3} />
          </FormField>
          <FormField label={t("editor.receives")} className="sm:col-span-2">
            <div className="flex flex-wrap gap-1.5">
              {STEP_OUTCOME_KINDS.map((k) => {
                const on = kinds.includes(k);
                return (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setKinds((list) => (on ? list.filter((x) => x !== k) : [...list, k]))}
                    className={cn("rounded-lg border px-2 py-1 text-xs transition-colors", on ? "border-transparent bg-highlight-50 text-highlight-700" : "border-border text-muted-foreground hover:bg-hover")}
                  >
                    {t(`outcomeChip.${k}`)}
                  </button>
                );
              })}
            </div>
          </FormField>
          <FormField label={t("editor.outcome")} htmlFor={`st-outcome-${step.id}`} className="sm:col-span-2">
            <Input id={`st-outcome-${step.id}`} value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder={t("editor.outcomePlaceholder")} />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tc("cancel")}
          </Button>
          <Button onClick={save} disabled={!title.trim() || pending}>
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
