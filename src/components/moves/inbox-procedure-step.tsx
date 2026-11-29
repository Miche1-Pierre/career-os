"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Skeleton } from "@/components/ui/skeleton";
import { useAppData } from "@/components/app/app-data";
import { useAction } from "@/hooks/use-action";
import { applyInboxToStepAction, inboxProcedureProposalAction, matchInboxProcedureAction } from "@/app/actions/moves";
import { ValidateBar, type DestinationContext } from "@/components/inbox/destinations";
import type { InboxProcedureProposal } from "@/server/services/procedure-inbox";
import { listOf } from "./procedure-stepper";

type Change = "DONE" | "WAITING" | "KEEP";

function baseName(fileName: string) {
  return fileName.replace(/\.[a-z0-9]{1,8}$/i, "").replace(/[_-]+/g, " ").trim() || fileName;
}

const changeFor = (effect: string | null | undefined, status?: string): Change => (effect === "COMPLETES" ? "DONE" : effect === "WAITING" ? "WAITING" : !effect && status === "WAITING" ? "DONE" : "KEEP");

/**
 * « Démarche » destination of À trier: an e-mail, a letter or a document received for an administrative procedure.
 * Proposes the step it is about (the analysis, or words and sites in common, or the person's choice), then on
 * « Valider » moves the step along, files the document in the library, links it to the step and keeps a note.
 */
export function InboxProcedureStep({ item, moves }: Pick<DestinationContext, "item" | "moves">) {
  const t = useTranslations("inbox.destinations.procedure");
  const locale = useLocale();
  const router = useRouter();
  const { dateLocale } = useAppData();
  const { run, pending } = useAction();
  const [proposal, setProposal] = useState<InboxProcedureProposal | null>(null);
  const [asking, setAsking] = useState(false);
  const [stepId, setStepId] = useState<string | null>(null);
  const [change, setChange] = useState<Change>("KEEP");
  const [saveDocument, setSaveDocument] = useState(true);
  const [documentName, setDocumentName] = useState("");
  const [addNote, setAddNote] = useState(true);
  const [seenTop, setSeenTop] = useState<string | null>(null);

  const load = useCallback(() => inboxProcedureProposalAction(item.id).then((r) => (r.ok ? setProposal(r.data) : undefined)), [item.id]);
  useEffect(() => {
    void load();
  }, [load, item.status]);
  const ask = () => {
    setAsking(true);
    void matchInboxProcedureAction(item.id)
      .then(load)
      .finally(() => setAsking(false));
  };

  // Preselect the best guess (and what it seems to change) when it arrives.
  const top = proposal?.candidates[0] ?? null;
  if (top && top.stepId !== seenTop) {
    setSeenTop(top.stepId);
    setStepId(top.stepId);
    setChange(changeFor(top.effect));
    if (top.documentLabel) setDocumentName(top.documentLabel);
  }

  if (!proposal)
    return (
      <div className="space-y-3 surface p-4">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  if (!proposal.options.length) {
    const move = moves[0];
    return (
      <div className="space-y-2 surface p-4">
        <p className="text-sm text-foreground">{t("none")}</p>
        {move && (
          <Button size="sm" variant="outline" asChild>
            <Link href={`/moves/${move.id}?tab=procedures`}>{t("openMove", { move: move.title })}</Link>
          </Button>
        )}
      </div>
    );
  }

  const steps = proposal.options.flatMap((o) => o.steps);
  const selected = steps.find((s) => s.id === stepId) ?? null;
  const candidate = proposal.candidates.find((c) => c.stepId === stepId) ?? null;
  const topProcedure = top ? proposal.options.find((o) => o.procedureId === top.procedureId) : null;
  const file = proposal.file;
  const name = documentName || (file ? baseName(file.fileName) : "");
  const reasons = top
    ? [
        top.by === "ASSISTANT" ? t("byAssistant") : null,
        ...top.reasons.map((r) => (r === "KEYWORDS" ? (top.keywords.length ? t("reason.KEYWORDS", { words: listOf(top.keywords, locale) }) : null) : t(`reason.${r}`))),
      ].filter(Boolean)
    : [];
  const emailDate = item.extras?.email?.date ? new Date(item.extras.email.date) : null;
  const when = new Intl.DateTimeFormat(dateLocale, { day: "numeric", month: "long" }).format(emailDate && !Number.isNaN(emailDate.getTime()) ? emailDate : new Date(item.createdAt));
  const note = item.extras?.email?.subject
    ? t("noteEmail", { date: when, subject: item.extras.email.subject })
    : file
      ? t("noteFile", { date: when, name: file.fileName })
      : t("noteOther", { date: when, title: item.title ?? "" });

  const choose = (id: string) => {
    setStepId(id);
    setChange(changeFor(proposal.candidates.find((x) => x.stepId === id)?.effect, steps.find((x) => x.id === id)?.status));
  };
  const validate = () => {
    if (!selected) return;
    run(
      () =>
        applyInboxToStepAction(item.id, {
          stepId: selected.id,
          status: change === "KEEP" ? null : change,
          saveDocument: !!file && saveDocument,
          documentName: file && saveDocument ? name.trim() || null : null,
          note: addNote ? note : null,
        }),
      {
        success: (d) => (d.procedureDone ? t("appliedDone", { procedure: d.procedureTitle }) : d.next ? t("appliedNext", { title: d.next.title }) : t("applied")),
        onSuccess: (d) => router.push(d.url),
      },
    );
  };

  return (
    <div className="space-y-4 surface p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-sm font-medium text-foreground">{top && topProcedure ? t("found", { procedure: topProcedure.procedureTitle }) : t("question")}</p>
          {top && topProcedure && <p className="text-xs text-muted-foreground">{[t("move", { move: topProcedure.moveTitle }), ...reasons].join(" · ")}</p>}
          {top?.evidence && <p className="text-xs text-muted-foreground italic">« {top.evidence} »</p>}
          {!top && <p className="text-xs text-muted-foreground">{proposal.assistantChecked ? t("assistantNone") : t("noCandidate")}</p>}
        </div>
        {proposal.canAskAssistant && !asking && (
          <Button size="xs" variant="ghost" onClick={ask}>
            <Sparkles /> {t("askAssistant")}
          </Button>
        )}
      </div>
      {asking && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Spinner /> {t("asking")}
        </p>
      )}

      <div className="space-y-1.5">
        <p className="label-xs text-muted-foreground">{t("step")}</p>
        <Select value={stepId ?? ""} onValueChange={choose}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder={t("pick")} />
          </SelectTrigger>
          <SelectContent>
            {proposal.options.map((o) => (
              <SelectGroup key={o.procedureId}>
                <SelectLabel>{o.procedureTitle}</SelectLabel>
                {o.steps.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {t("stepOption", { position: s.position, title: s.title })}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
      </div>

      {selected && (
        <>
          {candidate?.effect && <p className="text-xs text-info-800">{t(`effect.${candidate.effect}`)}</p>}
          <div className="space-y-1.5">
            <p className="label-xs text-muted-foreground">{t("whatToDo")}</p>
            <RadioGroup value={change} onValueChange={(v) => setChange(v as Change)} className="gap-2.5">
              {(
                [
                  ["DONE", t("validateStep", { position: selected.position, title: selected.title })],
                  ...(selected.status !== "WAITING" ? ([["WAITING", t("markWaiting")]] as const) : []),
                  ["KEEP", t("keep")],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="flex cursor-pointer items-start gap-2 text-sm text-foreground">
                  <RadioGroupItem value={value} className="mt-0.5" />
                  <span className="min-w-0">{label}</span>
                </label>
              ))}
            </RadioGroup>
          </div>
          {file && (
            <div className="space-y-2">
              <label className="flex cursor-pointer items-start gap-2 text-sm text-foreground">
                <Checkbox className="mt-0.5" checked={saveDocument} onCheckedChange={(v) => setSaveDocument(!!v)} />
                <span>{t("saveDocument")}</span>
              </label>
              {saveDocument && <Input value={name} onChange={(e) => setDocumentName(e.target.value)} aria-label={t("documentName")} className="ml-6 w-[calc(100%-1.5rem)] max-w-md" />}
            </div>
          )}
          <label className="flex cursor-pointer items-start gap-2 text-sm text-foreground">
            <Checkbox className="mt-0.5" checked={addNote} onCheckedChange={(v) => setAddNote(!!v)} />
            <span className="min-w-0">
              {t("addNote")}
              {addNote && <span className="block truncate text-xs text-muted-foreground">{note}</span>}
            </span>
          </label>
        </>
      )}
      <ValidateBar onValidate={validate} pending={pending} disabled={!selected || (change === "KEEP" && !(file && saveDocument) && !addNote)} label={t("validate")} />
    </div>
  );
}
