"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, CheckCircle2, Sparkles, Stamp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { ListIcon } from "@/components/app/sparkle";
import { useAppData } from "@/components/app/app-data";
import { useAction } from "@/hooks/use-action";
import { applyInboxToStepAction, inboxProcedureProposalAction, matchInboxProcedureAction } from "@/app/actions/moves";
import type { InboxProcedureProposal } from "@/server/services/procedure-inbox";
import type { InboxItem } from "@/server/db/schema";
import { listOf } from "./procedure-stepper";

type Change = "DONE" | "WAITING" | "KEEP";

/** Rules are sure enough: no need to ask the assistant on its own. */
const SURE_SCORE = 12;

function baseName(fileName: string) {
  return fileName.replace(/\.[a-z0-9]{1,8}$/i, "").replace(/[_-]+/g, " ").trim() || fileName;
}

/**
 * « C'est pour une de tes démarches ? » in the review of an imported item (À trier): proposes the step of an
 * administrative procedure the e-mail or document is about, then validates it, files the document in the library
 * and links it to the step. Self-contained: it loads what it needs and renders nothing when no procedure is open.
 */
export function InboxProcedureStep({ item }: { item: InboxItem }) {
  const t = useTranslations("moves.inboxStep");
  const locale = useLocale();
  const { ai, dateLocale } = useAppData();
  const { run, pending } = useAction();
  const [proposal, setProposal] = useState<InboxProcedureProposal | null>(null);
  const [asking, setAsking] = useState(false);
  const [picking, setPicking] = useState(false);
  const [stepId, setStepId] = useState<string | null>(null);
  const [change, setChange] = useState<Change>("KEEP");
  const [saveDocument, setSaveDocument] = useState(true);
  const [documentName, setDocumentName] = useState("");
  const [addNote, setAddNote] = useState(true);
  const [seenTop, setSeenTop] = useState<string | null>(null);
  const asked = useRef(false);
  const busy = item.status === "QUEUED" || item.status === "PROCESSING";

  const load = useCallback(() => inboxProcedureProposalAction(item.id).then((r) => (r.ok ? (setProposal(r.data), r.data) : null)), [item.id]);
  const ask = useCallback(() => {
    setAsking(true);
    return matchInboxProcedureAction(item.id)
      .then(load)
      .finally(() => setAsking(false));
  }, [item.id, load]);
  // Loaded again when the item changes (analysis done, filed). The assistant reads it once, after the usual
  // analysis, when the rules are not sure.
  useEffect(() => {
    if (busy) return;
    void load().then((p) => {
      if (!p?.canAskAssistant || asked.current || !ai.available || (p.candidates[0] && p.candidates[0].score >= SURE_SCORE)) return;
      asked.current = true;
      void ask();
    });
  }, [load, ask, busy, ai.available, item.status, item.convertedId]);

  // Preselect the best guess (and what it seems to change) when it arrives.
  const top = proposal?.candidates[0] ?? null;
  const topId = top?.stepId ?? null;
  if (top && topId && topId !== seenTop) {
    setSeenTop(topId);
    setStepId(topId);
    setPicking(true);
    setChange(top.effect === "COMPLETES" ? "DONE" : top.effect === "WAITING" ? "WAITING" : "KEEP");
    if (top.documentLabel) setDocumentName(top.documentLabel);
  }

  if (!proposal) return null;
  if (proposal.applied) {
    const a = proposal.applied;
    return (
      <div className="surface flex flex-wrap items-center gap-3 p-4">
        <ListIcon icon={CheckCircle2} tone="success" />
        <p className="min-w-0 flex-1 text-sm text-foreground">{t("done", { procedure: a.procedureTitle, step: a.stepTitle })}</p>
        <Button size="sm" variant="outline" asChild>
          <Link href={`/moves/${a.moveId}?tab=procedures&step=${a.stepId}`}>
            {t("open")} <ArrowRight />
          </Link>
        </Button>
      </div>
    );
  }
  if (item.status === "CONVERTED" || !proposal.options.length || (!proposal.relevant && !proposal.candidates.length)) return null;

  const steps = proposal.options.flatMap((o) => o.steps.map((s) => ({ ...s, procedure: o })));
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
    const c = proposal.candidates.find((x) => x.stepId === id);
    const s = steps.find((x) => x.id === id);
    setChange(c ? (c.effect === "COMPLETES" ? "DONE" : c.effect === "WAITING" ? "WAITING" : "KEEP") : s?.status === "WAITING" ? "DONE" : "KEEP");
  };
  const apply = () => {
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
        onSuccess: () => void load(),
      },
    );
  };

  return (
    <div className="surface space-y-4 p-4">
      <div className="flex items-start gap-3">
        <ListIcon icon={Stamp} tone="info" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-sm font-medium text-foreground">{top && topProcedure ? t("found", { procedure: topProcedure.procedureTitle }) : t("question")}</p>
          {top && topProcedure && <p className="text-xs text-muted-foreground">{[t("move", { move: topProcedure.moveTitle }), ...reasons].join(" · ")}</p>}
          {top?.evidence && <p className="text-xs text-muted-foreground italic">« {top.evidence} »</p>}
          {!top && proposal.assistantChecked && <p className="text-xs text-muted-foreground">{t("assistantNone")}</p>}
          {!top && !proposal.assistantChecked && picking && <p className="text-xs text-muted-foreground">{t("noCandidate")}</p>}
        </div>
        {proposal.canAskAssistant && !asking && (
          <Button size="xs" variant="ghost" onClick={() => void ask()}>
            <Sparkles /> {t("askAssistant")}
          </Button>
        )}
      </div>
      {asking && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Spinner /> {t("asking")}
        </p>
      )}

      {!picking ? (
        <Button size="sm" variant="outline" onClick={() => setPicking(true)}>
          {t("yesChoose")}
        </Button>
      ) : (
        <div className="space-y-3">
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
                      ["DONE", t("validate", { position: selected.position, title: selected.title })],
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
              <Button onClick={apply} disabled={pending || (change === "KEEP" && !(file && saveDocument) && !addNote)}>
                {pending ? <Spinner /> : <CheckCircle2 />} {t("apply")}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
