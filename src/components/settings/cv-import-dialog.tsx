"use client";

import { useMemo, useRef, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertTriangle, FileText, FileUp, RotateCcw, Sparkles } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { importProfileFromCvAction } from "@/app/actions/profile-import";
import type { Profile } from "@/lib/schemas";
import {
  CV_MAX_BYTES,
  PROFILE_LIST_FIELDS,
  PROFILE_TEXT_FIELDS,
  applyCvChoices,
  countProfileChanges,
  initialCvChoices,
  sameItem,
  type CvChoices,
  type CvListChoice,
  type CvProposal,
} from "@/lib/cv-import";
import { cn } from "@/lib/utils";

const ACCEPT = ".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const TEXT_KEYS = PROFILE_TEXT_FIELDS;
const LIST_KEYS = PROFILE_LIST_FIELDS;

export function CvImportDialog({ open, onOpenChange, current, onApply, saving }: { open: boolean; onOpenChange: (open: boolean) => void; current: Profile; onApply: (next: Profile) => void; saving: boolean }) {
  const t = useTranslations("settings.cvImport");
  const tc = useTranslations("common");
  const tl = useTranslations("labels.profileField");
  const tw = useTranslations("server.lib.cvImport.warnings");
  const format = useFormatter();
  const formatSize = (bytes: number) =>
    bytes < 1024 * 1024 ? t("sizeKb", { size: Math.max(1, Math.round(bytes / 1024)) }) : t("sizeMb", { size: format.number(bytes / 1024 / 1024, { maximumFractionDigits: 1, minimumFractionDigits: 1 }) });
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<CvProposal | null>(null);
  const [choices, setChoices] = useState<CvChoices | null>(null);

  const pick = (f: File | null | undefined) => {
    setError(null);
    if (!f) return;
    const name = f.name.toLowerCase();
    if (!name.endsWith(".pdf") && !name.endsWith(".docx")) return void setError(t("badFormat"));
    if (f.size > CV_MAX_BYTES) return void setError(t("tooBig"));
    setFile(f);
  };

  const analyze = async () => {
    if (!file) return;
    setAnalyzing(true);
    setError(null);
    const form = new FormData();
    form.set("file", file);
    try {
      const result = await importProfileFromCvAction(form);
      if (!result.ok) setError(result.error);
      else {
        setProposal(result.data);
        setChoices(initialCvChoices(current, result.data));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t("failed"));
    } finally {
      setAnalyzing(false);
    }
  };

  const reset = () => {
    setProposal(null);
    setChoices(null);
    setFile(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const next = useMemo(() => (proposal && choices ? applyCvChoices(current, proposal, choices) : null), [current, proposal, choices]);
  const changes = next ? countProfileChanges(current, next) : 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o && analyzing) return;
        onOpenChange(o);
      }}
    >
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{proposal ? t("titleReview") : t("title")}</DialogTitle>
          <DialogDescription>{proposal ? t("descriptionReview") : t("description")}</DialogDescription>
        </DialogHeader>

        {!proposal && (
          <div className="space-y-3">
            <input ref={inputRef} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => pick(e.target.files?.[0])} />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                pick(e.dataTransfer.files?.[0]);
              }}
              disabled={analyzing}
              className={cn(
                "flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-primary-300 bg-muted-background px-4 py-8 dark:border-stone-700 text-center transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60",
                dragging && "border-highlight-400 bg-highlight-50",
              )}
            >
              {file ? <FileText className="size-6 text-muted-foreground" /> : <FileUp className="size-6 text-muted-foreground" />}
              {file ? (
                <span className="flex max-w-full min-w-0 flex-col items-center">
                  <span className="max-w-full truncate text-sm font-medium text-foreground" title={file.name}>
                    {file.name}
                  </span>
                  <span className="text-xs text-muted-foreground">{t("changeFile", { size: formatSize(file.size) })}</span>
                </span>
              ) : (
                <span className="text-sm text-muted-foreground">{t.rich("choose", { b: (c) => <span className="font-medium text-foreground">{c}</span> })}</span>
              )}
            </button>
            {analyzing && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Spinner className="size-4" /> {t("reading")}
              </p>
            )}
          </div>
        )}

        {error && (
          <Alert variant="destructive">
            <AlertTriangle />
            <AlertTitle>{t("impossible")}</AlertTitle>
            <AlertDescription className="break-words">{error}</AlertDescription>
          </Alert>
        )}

        {proposal && choices && (
          <div className="-mx-1 min-h-0 flex-1 space-y-3 overflow-y-auto px-1">
            {proposal.warnings.map((w) => (
              <Alert key={w}>
                <AlertTriangle />
                <AlertDescription>{tw(w)}</AlertDescription>
              </Alert>
            ))}
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <AlertTriangle className="size-3.5 shrink-0 text-warning-500" /> {t("unverifiedNote")}
            </p>
            <ul className="surface-list">
              <li aria-hidden className="hidden px-3 py-2 text-[11px] font-medium text-faint uppercase sm:grid sm:grid-cols-[180px_minmax(0,1fr)_minmax(0,1fr)] sm:gap-4">
                <span className="pl-6">{t("field")}</span>
                <span>{t("current")}</span>
                <span>{t("proposed")}</span>
              </li>
              {TEXT_KEYS.map((key) => (
                <ReviewRow
                  key={key}
                  label={tl(key)}
                  checked={choices.text[key]}
                  disabled={!proposal.proposed[key]}
                  onCheckedChange={(b) => setChoices({ ...choices, text: { ...choices.text, [key]: b } })}
                  current={current[key] ? <p className={cn("text-sm break-words", key === "summary" && "line-clamp-4")}>{current[key]}</p> : null}
                  proposed={
                    proposal.proposed[key] ? (
                      <p className={cn("text-sm break-words", key === "summary" && "line-clamp-6")}>
                        {proposal.unverified.text.includes(key) && <Unverified />}
                        {proposal.proposed[key]}
                      </p>
                    ) : null
                  }
                />
              ))}
              <ReviewRow
                label={tl("yearsOfExperience")}
                checked={choices.years}
                disabled={proposal.proposed.yearsOfExperience == null}
                onCheckedChange={(b) => setChoices({ ...choices, years: b })}
                current={current.yearsOfExperience != null ? <p className="text-sm tabular-nums">{current.yearsOfExperience}</p> : null}
                proposed={
                  proposal.proposed.yearsOfExperience != null ? (
                    <p className="text-sm tabular-nums">
                      {proposal.unverified.yearsOfExperience && <Unverified />}
                      {proposal.proposed.yearsOfExperience}
                    </p>
                  ) : null
                }
              />
              {LIST_KEYS.map((key) => {
                const c = choices.lists[key];
                const items = proposal.proposed[key];
                const flagged = proposal.unverified.items[key] ?? [];
                const setList = (patch: Partial<CvListChoice>) => setChoices({ ...choices, lists: { ...choices.lists, [key]: { ...c, ...patch } } });
                return (
                  <ReviewRow
                    key={key}
                    label={tl(key)}
                    checked={c.accept}
                    disabled={!items.length}
                    onCheckedChange={(b) => setList({ accept: b })}
                    current={current[key].length ? <Chips items={current[key]} /> : null}
                    proposed={
                      items.length ? (
                        <div className="space-y-2">
                          <div className="flex flex-wrap gap-1">
                            {items.map((item) => {
                              const on = c.included.includes(item);
                              const isNew = !current[key].some((x) => sameItem(x, item));
                              return (
                                <button
                                  key={item}
                                  type="button"
                                  aria-pressed={on}
                                  title={on ? t("exclude") : t("include")}
                                  onClick={() => setList({ included: on ? c.included.filter((x) => x !== item) : [...c.included, item], accept: on ? c.accept : true })}
                                  className={cn(
                                    "inline-flex max-w-full min-w-0 items-center gap-1 rounded-lg border px-1.5 py-0.5 text-xs transition-colors",
                                    on ? "border-transparent bg-highlight-50 text-highlight-700" : "border-dashed border-border text-muted-foreground line-through",
                                  )}
                                >
                                  {flagged.includes(item) && <AlertTriangle className="size-3 shrink-0 text-warning-500" aria-label={t("notFound")} />}
                                  <span className="truncate">{item}</span>
                                  {on && !isNew && <span className="shrink-0 text-[10px] text-muted-foreground">{t("alreadyThere")}</span>}
                                </button>
                              );
                            })}
                          </div>
                          {current[key].length > 0 && (
                            <ToggleGroup
                              type="single"
                              size="sm"
                              variant="outline"
                              spacing={0}
                              value={c.mode}
                              onValueChange={(m) => m && setList({ mode: m as CvListChoice["mode"] })}
                              aria-label={t("modeAria", { field: tl(key) })}
                            >
                              <ToggleGroupItem value="merge" className="whitespace-nowrap" title={t("mergeTitle")}>
                                {t("merge")}
                              </ToggleGroupItem>
                              <ToggleGroupItem value="replace" className="whitespace-nowrap">
                                {t("replace")}
                              </ToggleGroupItem>
                            </ToggleGroup>
                          )}
                        </div>
                      ) : null
                    }
                  />
                );
              })}
            </ul>
            <p className="text-xs text-muted-foreground">
              {proposal.meta.model
                ? t("analysisWithModel", { provider: proposal.meta.provider, model: proposal.meta.model, seconds: Math.max(1, Math.round(proposal.meta.durationMs / 1000)) })
                : t("analysis", { provider: proposal.meta.provider, seconds: Math.max(1, Math.round(proposal.meta.durationMs / 1000)) })}
            </p>
          </div>
        )}

        <DialogFooter className="gap-2">
          {proposal ? (
            <>
              <Button variant="ghost" onClick={reset} disabled={saving} className="sm:mr-auto">
                <RotateCcw /> {t("otherFile")}
              </Button>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
                {tc("cancel")}
              </Button>
              <Button variant="highlight" disabled={!next || changes === 0 || saving} onClick={() => next && onApply(next)}>
                {saving ? <Spinner /> : null}
                {changes ? t("saveFields", { count: changes }) : t("noChanges")}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={analyzing}>
                {tc("cancel")}
              </Button>
              <Button variant="highlight" onClick={analyze} disabled={!file || analyzing}>
                {analyzing ? <Spinner /> : <Sparkles />} {t("analyze")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Unverified() {
  const t = useTranslations("settings.cvImport");
  return <AlertTriangle className="mr-1 inline size-3.5 -translate-y-px text-warning-500" aria-label={t("notFound")} />;
}

function Chips({ items }: { items: string[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((item) => (
        <span key={item} className="inline-flex max-w-full min-w-0 rounded-lg bg-primary-100 px-1.5 py-0.5 text-xs text-primary-700 dark:bg-stone-800 dark:text-stone-300">
          <span className="truncate">{item}</span>
        </span>
      ))}
    </div>
  );
}

function ReviewRow({
  label,
  checked,
  disabled,
  onCheckedChange,
  current,
  proposed,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onCheckedChange: (checked: boolean) => void;
  current: React.ReactNode;
  proposed: React.ReactNode;
}) {
  const t = useTranslations("settings.cvImport");
  const id = `cv-${label.replace(/\W+/g, "-")}`;
  return (
    <li className={cn("grid gap-2 px-3 py-3 sm:grid-cols-[180px_minmax(0,1fr)_minmax(0,1fr)] sm:gap-4", disabled && "opacity-60")}>
      <div className="flex items-start gap-2">
        <Checkbox id={id} checked={checked && !disabled} disabled={disabled} onCheckedChange={(v) => onCheckedChange(v === true)} className="mt-0.5" />
        <label htmlFor={id} className="text-sm font-medium text-foreground">
          {label}
        </label>
      </div>
      <div className="min-w-0">
        <p className="mb-1 text-[11px] font-medium text-faint uppercase sm:hidden">{t("current")}</p>
        {current ?? <p className="text-sm text-faint">{t("empty")}</p>}
      </div>
      <div className="min-w-0">
        <p className="mb-1 text-[11px] font-medium text-faint uppercase sm:hidden">{t("proposed")}</p>
        {proposed ?? <p className="text-sm text-faint">{t("absent")}</p>}
      </div>
    </li>
  );
}
