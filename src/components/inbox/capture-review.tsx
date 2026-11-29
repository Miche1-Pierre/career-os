"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import {
  Archive,
  ArrowLeft,
  Bot,
  Briefcase,
  Building2,
  CheckCircle2,
  ChevronDown,
  FileText,
  History,
  Home,
  Lightbulb,
  Loader2,
  NotebookPen,
  RefreshCw,
  Sparkles,
  Stamp,
  Trash2,
  TriangleAlert,
  UserPlus,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { PageContainer } from "@/components/app/page-header";
import { EntityCombobox, type ComboOption } from "@/components/app/entity-combobox";
import { DateInput, FormField, TimeInput } from "@/components/app/fields";
import { useAppData } from "@/components/app/app-data";
import { useConfirm } from "@/components/app/confirm";
import { useAction } from "@/hooks/use-action";
import { analyzeInboxAction, applyInboxActionsAction, archiveInboxAction, deleteInboxAction } from "@/app/actions/inbox";
import { OpportunityForm } from "@/components/opportunities/opportunity-form";
import { InboxKindBadge, InboxStatusBadge } from "./inbox-bits";
import { PipelineSteps } from "./pipeline-steps";
import { AttachToApplication, DestinationPicker, type DestinationContext, type DestinationKey, type InboxDestination, type MoveOption } from "./destinations";
import { HousingDestination } from "./housing-destination";
import { InboxProcedureStep } from "@/components/moves/inbox-procedure-step";
import { ContactsDestination, OrganizationDestination } from "./people-destinations";
import { CAPTURE_SOURCES, CONFIDENCES, INBOX_KINDS, INTERVIEW_KINDS, STAGE_CATEGORY_META, type InboxKind, type InterviewKind } from "@/lib/constants";
import { coerceISODate, formatRelativeInstant, instantToZonedParts } from "@/lib/dates";
import { emptyOpportunityInput } from "@/lib/opportunity-input";
import type { OpportunityDraft } from "@/lib/capture-mapping";
import type { StoredCaptureResult } from "@/lib/capture-schema";
import type { InboxItem } from "@/server/db/schema";
import { cn } from "@/lib/utils";

// Stored values are checked before being looked up: an older or unexpected value is shown as is.
const isOneOf = (list: readonly string[], value: unknown) => typeof value === "string" && list.includes(value);

/** What the capture is, from the analysis when there is one, else from what the import itself recognized. */
const kindOf = (ctx: DestinationContext) => ctx.result?.kind ?? ctx.item.kind;

/**
 * Where an inbox item can be filed (« Où ranger ça ? »), in display order. To add a place: a key in DESTINATION_KEYS
 * (destinations.tsx), an entry here, and its texts under `inbox.destinations.<key>`.
 */
const INBOX_DESTINATIONS: InboxDestination[] = [
  {
    key: "application",
    icon: Briefcase,
    suggested: (ctx) => ["JOB_POSTING", "PROGRAM"].includes(kindOf(ctx)),
    render: (ctx) => <ApplicationDestination {...ctx} />,
  },
  {
    key: "timeline",
    icon: History,
    suggested: (ctx) => ["EMAIL", "MESSAGE", "NOTE"].includes(kindOf(ctx)) && !ctx.result?.procedureStep?.procedureId,
    render: (ctx) => {
      const { item, result, opportunities } = ctx;
      if (result?.communication && (result.kind === "EMAIL" || result.kind === "MESSAGE"))
        return <CommunicationReview item={item} result={result} opportunities={opportunities} onCreateOpportunity={result.opportunity ? () => ctx.select("application") : undefined} />;
      if (result?.note && result.kind === "NOTE") return <NoteReview item={item} result={result} opportunities={opportunities} />;
      return <AttachToApplication {...ctx} />;
    },
  },
  { key: "housing", icon: Home, suggested: (ctx) => kindOf(ctx) === "HOUSING", render: (ctx) => <HousingDestination {...ctx} /> },
  // A step of an administrative procedure (letter, approval, card…): see components/moves/inbox-procedure-step.tsx.
  { key: "procedure", icon: Stamp, suggested: (ctx) => !!ctx.result?.procedureStep?.procedureId, hidden: (ctx) => !ctx.moves.length, render: (ctx) => <InboxProcedureStep item={ctx.item} moves={ctx.moves} /> },
  { key: "contact", icon: Users, suggested: (ctx) => kindOf(ctx) === "CONTACT", render: (ctx) => <ContactsDestination {...ctx} /> },
  { key: "organization", icon: Building2, suggested: (ctx) => kindOf(ctx) === "ORGANIZATION", render: (ctx) => <OrganizationDestination {...ctx} /> },
];

interface Props {
  item: InboxItem;
  result: StoredCaptureResult | null;
  draft: OpportunityDraft | null;
  organizations: ComboOption[];
  opportunities: ComboOption[];
  moves: MoveOption[];
  /** Where the item was filed, once it is (« Rangé »). */
  filed: { type: string; href: string } | null;
}

export function CaptureReview({ item, result, draft, organizations, opportunities, moves, filed }: Props) {
  const router = useRouter();
  const t = useTranslations("inbox");
  const locale = useLocale();
  const { ai } = useAppData();
  const confirm = useConfirm();
  const { run, pending } = useAction();
  const busy = item.status === "QUEUED" || item.status === "PROCESSING";
  const [destination, setDestination] = useState<DestinationKey | null>(null);

  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => router.refresh(), 2000);
    return () => clearInterval(timer);
  }, [busy, router]);

  const base = { item, result, draft, organizations, opportunities, moves };
  const ctx: DestinationContext = { ...base, select: setDestination };
  // Until the person picks a place, the one the analysis points to is used.
  const selected = destination ?? INBOX_DESTINATIONS.find((d) => d.suggested(ctx))?.key ?? null;
  const current = INBOX_DESTINATIONS.find((d) => d.key === selected);
  const sortable = !busy && item.status !== "CONVERTED";

  return (
    <PageContainer wide className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <Link href="/inbox" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3" /> {t("review.back")}
          </Link>
          <h1 className="truncate heading-2xl text-foreground">{item.title || t("untitled")}</h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <InboxKindBadge kind={item.kind} />
            <InboxStatusBadge status={item.status} />
            <span>
              {t("review.captured", { when: formatRelativeInstant(item.createdAt, new Date(), locale), source: isOneOf(CAPTURE_SOURCES, item.sourceType) ? t(`review.source.${item.sourceType}`) : String(item.sourceType).toLowerCase() })}
              {item.fileName ? ` · ${item.fileName}` : ""}
            </span>
            {item.sourceUrl && (
              <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" className="max-w-80 truncate text-primary hover:underline">
                {item.sourceUrl}
              </a>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          {ai.available && !busy && item.status !== "CONVERTED" && !(item.status === "NEW" && !result) && (
            <Button variant="outline" size="sm" onClick={() => run(() => analyzeInboxAction(item.id), { success: t("analysisStarted") })} disabled={pending}>
              <RefreshCw /> {result ? t("review.reanalyze") : t("analyze")}
            </Button>
          )}
          {item.status !== "ARCHIVED" && (
            <Button variant="outline" size="sm" onClick={() => run(() => archiveInboxAction(item.id), { success: t("archived"), onSuccess: () => router.push("/inbox") })}>
              <Archive /> {t("archive")}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("delete")}
            onClick={async () => {
              if (await confirm({ title: t("review.deleteConfirm.title"), description: t("review.deleteConfirm.description"), destructive: true, confirmLabel: t("delete") })) run(() => deleteInboxAction(item.id), { success: t("deleted"), onSuccess: () => router.push("/inbox") });
            }}
          >
            <Trash2 />
          </Button>
        </div>
      </div>

      <div className="space-y-1.5">
        <PipelineSteps status={item.status} analyzed={!!result} />
        <p className="copy-sm text-muted-foreground">{t(`pipeline.hint.${pipelineHint(item.status, !!result, ai.available)}`)}</p>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0 space-y-5">
          {busy && (
            <div className="flex items-center gap-3 rounded-xl border border-transparent bg-highlight-50 p-4 text-sm">
              <Loader2 className="size-5 animate-spin text-highlight-500" />
              <div>
                <p className="font-medium">{t("review.busy.title")}</p>
                <p className="text-xs text-muted-foreground">{t("review.busy.description")}</p>
              </div>
            </div>
          )}
          {item.status === "FAILED" && (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertTitle>{t("review.failed")}</AlertTitle>
              <AlertDescription>
                <p>{t("review.failedHint")}</p>
                {item.error && (
                  <details className="mt-1 text-xs">
                    <summary className="cursor-pointer">{t("review.failedDetail")}</summary>
                    <p className="mt-1 break-words">{item.error}</p>
                  </details>
                )}
              </AlertDescription>
            </Alert>
          )}
          {item.status === "CONVERTED" && (
            <Alert>
              <CheckCircle2 />
              <AlertTitle>{t("review.converted.title")}</AlertTitle>
              <AlertDescription>
                {filed ? (
                  <Link href={filed.href} className="text-primary underline underline-offset-2">
                    {t(`review.converted.open.${isOneOf(FILED_TYPES, filed.type) ? (filed.type as (typeof FILED_TYPES)[number]) : "other"}`)}
                  </Link>
                ) : (
                  t("review.converted.done")
                )}
              </AlertDescription>
            </Alert>
          )}

          {item.status === "NEW" && !result && ai.available && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-separator bg-muted-background p-4">
              <div className="min-w-0">
                <p className="label-sm text-foreground">{t("manual.notAnalyzed")}</p>
                <p className="copy-xs text-muted-foreground">{t("manual.aiOn")}</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => run(() => analyzeInboxAction(item.id), { success: t("analysisStarted") })} disabled={pending}>
                <Sparkles /> {t("manual.analyzeWithAi")}
              </Button>
            </div>
          )}

          {result && item.status !== "CONVERTED" && <AnalysisSummary result={result} meta={item.resultMeta} showWarnings={selected !== "application"} />}

          {sortable && (
            <>
              <DestinationPicker destinations={INBOX_DESTINATIONS} ctx={ctx} value={selected} onChange={setDestination} />
              {current && <div key={current.key}>{current.render(ctx)}</div>}
            </>
          )}
        </div>
        <RawCapture item={item} />
      </div>
    </PageContainer>
  );
}

const FILED_TYPES = ["opportunity", "listing", "contact", "organization", "procedure_step"] as const;

function pipelineHint(status: InboxItem["status"], analyzed: boolean, aiAvailable: boolean) {
  if (status === "CONVERTED") return "filed";
  if (status === "QUEUED" || status === "PROCESSING") return "running";
  if (status === "FAILED") return "failed";
  if (analyzed) return "ready";
  return aiAvailable ? "notAnalyzed" : "manual";
}

/** A new application: from the analysis when there is one, else an empty form prefilled with the capture. */
function ApplicationDestination({ item, result, draft, organizations }: DestinationContext) {
  const fromAnalysis = !!draft;
  const initial = draft?.input ?? { ...emptyOpportunityInput(result?.kind === "PROGRAM" || item.kind === "PROGRAM" ? "FORMATION" : "JOB"), title: item.title ?? "", description: item.rawText, url: item.sourceUrl, captureId: item.id };
  return (
    <OpportunityForm
      mode="review"
      captureId={item.id}
      initial={initial}
      provenance={fromAnalysis ? draft.provenance : {}}
      detectedContacts={fromAnalysis ? draft.contacts : []}
      questionsToClarify={fromAnalysis ? draft.questionsToClarify : []}
      warnings={fromAnalysis ? (result?.warnings ?? []) : []}
      organizations={organizations}
      onCancelHref="/inbox"
    />
  );
}

function AnalysisSummary({ result, meta, showWarnings }: { result: StoredCaptureResult; meta: InboxItem["resultMeta"]; showWarnings: boolean }) {
  const t = useTranslations("inbox");
  const tl = useTranslations("labels");
  const unverified = result.fieldSources.filter((f) => !f.verified);
  const kind = isOneOf(INBOX_KINDS, result.kind) ? tl(`inboxKind.${result.kind as InboxKind}`) : String(result.kind).replace("_", " ");
  const confidence = isOneOf(CONFIDENCES, result.kindConfidence) ? t(`summary.confidence.${result.kindConfidence}`) : String(result.kindConfidence).toLowerCase();
  const tips = result.tips ?? [];
  const warnings = showWarnings ? result.warnings : [];
  return (
    <div className="space-y-3 surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-medium">
          <Sparkles className="size-4 text-highlight-500" /> {t("summary.detected", { kind: kind.toLowerCase() })}
          <span className="text-xs font-normal text-muted-foreground">{t("summary.confidenceLabel", { level: confidence })}</span>
        </p>
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Bot className="size-3" />
          {meta?.by === "CLAUDE" ? t("summary.byClaude") : t("summary.byAssistant")}
          {meta?.durationMs ? ` · ${t("summary.seconds", { count: Math.round(meta.durationMs / 1000) })}` : ""}
        </p>
      </div>
      {result.summary && <p className="text-sm text-muted-foreground">{result.summary}</p>}
      {tips.length > 0 && (
        <div className="space-y-1">
          <p className="flex items-center gap-1.5 label-xs text-foreground">
            <Lightbulb className="size-3.5 text-highlight-500" /> {t("summary.tips")}
          </p>
          <ul className="list-disc space-y-0.5 pl-5 copy-sm text-muted-foreground">
            {tips.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </div>
      )}
      {warnings.length > 0 && (
        <div className="space-y-1">
          <p className="flex items-center gap-1.5 label-xs text-foreground">
            <TriangleAlert className="size-3.5 text-info-600" /> {t("summary.warnings")}
          </p>
          <ul className="list-disc space-y-0.5 pl-5 copy-sm text-info-800">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {result.fieldSources.length > 0 && (
          <>
            {t("summary.fields", { count: result.fieldSources.length })} · {unverified.length ? <span className="text-info-800">{t("summary.unverified", { count: unverified.length })}</span> : t("summary.allVerified")}.{" "}
          </>
        )}
        {t("summary.nothingCreated")}
      </p>
    </div>
  );
}

function RawCapture({ item }: { item: InboxItem }) {
  const t = useTranslations("inbox");
  const format = useFormatter();
  const [open, setOpen] = useState(true);
  return (
    <aside className="h-fit surface xl:sticky xl:top-16">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between px-4 py-3 text-sm font-semibold">
        <span className="flex items-center gap-2">
          <FileText className="size-4 text-muted-foreground" /> {t("raw.title")}
        </span>
        <span className="flex items-center gap-2 text-xs font-normal text-muted-foreground">
          {t("raw.characters", { count: format.number(item.rawText.length) })}
          <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
        </span>
      </button>
      {open && (
        <div className="border-t">
          {!!(item.extras?.jsonLd?.length || item.extras?.warnings?.length) && (
            <div className="space-y-1 border-b border-separator px-4 py-2 text-xs">
              {item.extras?.jsonLd?.length ? <p className="text-emerald-700 dark:text-emerald-300">{t("raw.jsonLd")}</p> : null}
              {item.extras?.warnings?.map((w) => (
                <p key={w} className="text-info-800">
                  {w}
                </p>
              ))}
            </div>
          )}
          <pre className="max-h-[70vh] overflow-y-auto px-4 py-3 font-sans text-[13px] leading-relaxed whitespace-pre-wrap">{item.rawText}</pre>
        </div>
      )}
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Emails & messages → proposed actions
// ---------------------------------------------------------------------------

function ActionRow({ checked, onChange, title, children, disabled }: { checked: boolean; onChange: (v: boolean) => void; title: React.ReactNode; children?: React.ReactNode; disabled?: boolean }) {
  return (
    <div className={cn("rounded-lg border p-3", checked && !disabled ? "border-primary/40 bg-primary/5" : "", disabled && "opacity-50")}>
      <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
        <Checkbox checked={checked && !disabled} disabled={disabled} onCheckedChange={(v) => onChange(!!v)} />
        {title}
      </label>
      {checked && !disabled && children && <div className="mt-3 pl-6">{children}</div>}
    </div>
  );
}

function CommunicationReview({ item, result, opportunities, onCreateOpportunity }: { item: InboxItem; result: StoredCaptureResult; opportunities: ComboOption[]; onCreateOpportunity?: () => void }) {
  const router = useRouter();
  const t = useTranslations("inbox");
  const tl = useTranslations("labels");
  const { stages, timezone } = useAppData();
  const { run, pending } = useAction();
  const c = result.communication!;
  const [target, setTarget] = useState<{ id: string | null; name: string | null }>({ id: c.matchedOpportunityId, name: opportunities.find((o) => o.id === c.matchedOpportunityId)?.label ?? null });
  const sentAt = c.sentAt ? new Date(c.sentAt) : null;
  const [log, setLog] = useState({ enabled: true, title: c.subject ?? result.title ?? t("actions.defaultMessageTitle"), date: sentAt && !Number.isNaN(sentAt.getTime()) ? instantToZonedParts(sentAt, timezone).date : coerceISODate(c.sentAt) });
  const [contact, setContact] = useState({ enabled: !!(c.senderName || c.senderEmail), fullName: c.senderName ?? "", email: c.senderEmail ?? "", role: c.senderRole ?? "" });
  const [status, setStatus] = useState({ enabled: !!c.suggestedStatus, key: c.suggestedStatus ?? "" });
  const [interview, setInterview] = useState({
    enabled: !!c.interview,
    kind: (c.interview?.kind ?? "HR") as InterviewKind,
    date: c.interview?.date ?? null,
    time: c.interview?.time ?? null,
    duration: c.interview?.durationMinutes ?? null,
    meetingUrl: c.interview?.meetingUrl ?? "",
    location: c.interview?.location ?? "",
  });
  const [task, setTask] = useState({ enabled: !!(c.nextAction || c.deadline), title: c.deadline?.description || c.nextAction || "", dueDate: c.deadline?.date ?? null });
  const hasTarget = !!target.id;
  const allStageKeys = [...new Set(stages.map((s) => s.key))];

  const apply = () => {
    const actions: Record<string, unknown>[] = [];
    if (contact.enabled && (contact.fullName || contact.email)) actions.push({ type: "UPSERT_CONTACT", opportunityId: target.id, ref: { fullName: contact.fullName || null, email: contact.email || null, role: contact.role || null, opportunityRole: contact.role || null, relationship: "RECRUITER" } });
    if (log.enabled)
      actions.push({
        type: "LOG_EVENT",
        opportunityId: target.id,
        contactRef: contact.enabled && (contact.fullName || contact.email) ? { fullName: contact.fullName || null, email: contact.email || null } : null,
        eventType: c.channel === "EMAIL" ? "EMAIL" : "MESSAGE",
        title: log.title,
        body: item.rawText,
        occurredAt: log.date,
        direction: c.direction ?? "INBOUND",
        channel: c.channel === "LINKEDIN" ? "LINKEDIN" : c.channel === "PHONE" ? "PHONE" : c.channel === "EMAIL" ? "EMAIL" : null,
      });
    if (hasTarget && status.enabled && status.key) actions.push({ type: "SET_STATUS", opportunityId: target.id, status: status.key, date: log.date });
    if (hasTarget && interview.enabled)
      actions.push({ type: "ADD_INTERVIEW", opportunityId: target.id, kind: interview.kind, date: interview.date, time: interview.time, timezone: c.interview?.timezone ?? null, durationMinutes: interview.duration, meetingUrl: interview.meetingUrl || null, location: interview.location || null, participants: c.interview?.participants ?? [] });
    if (task.enabled && task.title) actions.push({ type: "ADD_TASK", opportunityId: target.id, title: task.title, dueDate: task.dueDate });
    run(() => applyInboxActionsAction(item.id, actions), {
      success: (outcomes) => t("actions.applied", { done: outcomes.filter((o) => o.ok).length, count: outcomes.length }),
      onSuccess: (outcomes) => {
        const failed = outcomes.filter((o) => !o.ok);
        if (!failed.length) router.push(target.id ? `/applications/${target.id}?tab=timeline` : "/inbox");
      },
    });
  };

  return (
    <div className="space-y-3 surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="heading-sm text-foreground">{t("actions.title")}</h2>
        {onCreateOpportunity && (
          <Button size="sm" variant="outline" onClick={onCreateOpportunity}>
            <Briefcase /> {t("actions.createOpportunity")}
          </Button>
        )}
      </div>
      {c.summary && <p className="text-sm text-muted-foreground">{c.summary}</p>}
      <FormField label={t("actions.target")} hint={c.matchedOpportunityId ? t("actions.targetMatched") : t("actions.targetNone")}>
        <EntityCombobox options={opportunities} value={target} onChange={setTarget} placeholder={t("actions.pickApplication")} allowCreate={false} />
      </FormField>
      <ActionRow checked={log.enabled} onChange={(v) => setLog((s) => ({ ...s, enabled: v }))} title={c.channel === "EMAIL" ? t("actions.logEmail") : t("actions.logMessage")}>
        <div className="grid gap-2 sm:grid-cols-[1fr_180px]">
          <Input value={log.title} onChange={(e) => setLog((s) => ({ ...s, title: e.target.value }))} />
          <DateInput value={log.date} onChange={(v) => setLog((s) => ({ ...s, date: v }))} />
        </div>
      </ActionRow>
      <ActionRow checked={contact.enabled} onChange={(v) => setContact((s) => ({ ...s, enabled: v }))} title={<span className="flex items-center gap-1.5"><UserPlus className="size-4" /> {t("actions.saveSender")}</span>}>
        <div className="grid gap-2 sm:grid-cols-3">
          <Input value={contact.fullName} onChange={(e) => setContact((s) => ({ ...s, fullName: e.target.value }))} placeholder={t("actions.contactName")} />
          <Input value={contact.email} onChange={(e) => setContact((s) => ({ ...s, email: e.target.value }))} placeholder={t("actions.contactEmail")} />
          <Input value={contact.role} onChange={(e) => setContact((s) => ({ ...s, role: e.target.value }))} placeholder={t("actions.contactRole")} />
        </div>
      </ActionRow>
      <ActionRow checked={status.enabled} onChange={(v) => setStatus((s) => ({ ...s, enabled: v }))} disabled={!hasTarget} title={t("actions.changeStatus")}>
        <Select value={status.key || undefined} onValueChange={(v) => setStatus((s) => ({ ...s, key: v }))}>
          <SelectTrigger className="w-full sm:w-72">
            <SelectValue placeholder={t("actions.newStatus")} />
          </SelectTrigger>
          <SelectContent>
            {allStageKeys.map((key) => {
              const st = stages.find((s) => s.key === key)!;
              return (
                <SelectItem key={key} value={key}>
                  <span className={cn("size-2 rounded-full", STAGE_CATEGORY_META[st.category].dot)} />
                  {st.label}
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
      </ActionRow>
      <ActionRow checked={interview.enabled} onChange={(v) => setInterview((s) => ({ ...s, enabled: v }))} disabled={!hasTarget} title={t("actions.createInterview")}>
        <div className="grid gap-2 sm:grid-cols-2">
          <Select value={interview.kind} onValueChange={(v) => setInterview((s) => ({ ...s, kind: v as InterviewKind }))}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {INTERVIEW_KINDS.map((k) => (
                <SelectItem key={k} value={k}>
                  {tl(`interviewKind.${k}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex gap-2">
            <DateInput value={interview.date} onChange={(v) => setInterview((s) => ({ ...s, date: v }))} />
            <TimeInput value={interview.time} onChange={(v) => setInterview((s) => ({ ...s, time: v }))} className="w-28" />
          </div>
          <Input value={interview.meetingUrl} onChange={(e) => setInterview((s) => ({ ...s, meetingUrl: e.target.value }))} placeholder={t("actions.meetingUrl")} />
          <Input value={interview.location} onChange={(e) => setInterview((s) => ({ ...s, location: e.target.value }))} placeholder={t("actions.location")} />
        </div>
        {c.interview?.timezone && c.interview.timezone !== timezone && <p className="mt-1 text-xs text-info-800">{t("actions.timezone", { from: c.interview.timezone, to: timezone })}</p>}
      </ActionRow>
      <ActionRow checked={task.enabled} onChange={(v) => setTask((s) => ({ ...s, enabled: v }))} title={t("actions.createTask")}>
        <div className="grid gap-2 sm:grid-cols-[1fr_180px]">
          <Input value={task.title} onChange={(e) => setTask((s) => ({ ...s, title: e.target.value }))} placeholder={t("actions.nextAction")} />
          <DateInput value={task.dueDate} onChange={(v) => setTask((s) => ({ ...s, dueDate: v }))} />
        </div>
      </ActionRow>
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="ghost" asChild>
          <Link href="/inbox">{t("actions.later")}</Link>
        </Button>
        <Button onClick={apply} disabled={pending}>
          {pending && <Loader2 className="animate-spin" />} {t("actions.applySelected")}
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Free notes → note + contacts + tasks
// ---------------------------------------------------------------------------

function NoteReview({ item, result, opportunities }: { item: InboxItem; result: StoredCaptureResult; opportunities: ComboOption[] }) {
  const router = useRouter();
  const t = useTranslations("inbox");
  const { run, pending } = useAction();
  const n = result.note!;
  const [target, setTarget] = useState<{ id: string | null; name: string | null }>({ id: n.matchedOpportunityId, name: opportunities.find((o) => o.id === n.matchedOpportunityId)?.label ?? null });
  const [logNote, setLogNote] = useState(true);
  const [contacts, setContacts] = useState(result.contacts.map((c) => ({ ...c, enabled: true })));
  const [tasks, setTasks] = useState(n.tasks.map((x) => ({ ...x, enabled: true })));
  const [followUp, setFollowUp] = useState({ enabled: !!n.followUpDate, date: n.followUpDate });

  const apply = () => {
    const body = [n.summary, n.facts.length ? n.facts.map((f) => `- ${f}`).join("\n") : null, "---", item.rawText].filter(Boolean).join("\n\n");
    const actions: Record<string, unknown>[] = [];
    for (const c of contacts.filter((x) => x.enabled)) actions.push({ type: "UPSERT_CONTACT", opportunityId: target.id, ref: { fullName: c.fullName, email: c.email, role: c.role, relationship: c.relationship, opportunityRole: c.role } });
    if (logNote) actions.push({ type: "LOG_EVENT", opportunityId: target.id, eventType: "NOTE", title: result.title ?? t("note.defaultTitle"), body, occurredAt: n.occurredAt });
    for (const task of tasks.filter((x) => x.enabled && x.title.trim())) actions.push({ type: "ADD_TASK", opportunityId: target.id, title: task.title, dueDate: task.dueDate });
    if (target.id && followUp.enabled && followUp.date) actions.push({ type: "SCHEDULE_FOLLOW_UP", opportunityId: target.id, date: followUp.date });
    run(() => applyInboxActionsAction(item.id, actions), {
      success: (o) => t("actions.applied", { done: o.filter((x) => x.ok).length, count: o.length }),
      onSuccess: () => router.push(target.id ? `/applications/${target.id}?tab=timeline` : "/inbox"),
    });
  };

  return (
    <div className="space-y-3 surface p-4">
      <h2 className="flex items-center gap-2 heading-sm text-foreground">
        <NotebookPen className="size-4" /> {t("note.title")}
      </h2>
      {n.summary && <p className="text-sm text-muted-foreground">{n.summary}</p>}
      {n.facts.length > 0 && (
        <ul className="list-disc pl-5 text-sm">
          {n.facts.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}
      <FormField label={t("actions.target")}>
        <EntityCombobox options={opportunities} value={target} onChange={setTarget} placeholder={t("note.pickApplicationOptional")} allowCreate={false} />
      </FormField>
      <ActionRow checked={logNote} onChange={setLogNote} title={t("note.logNote")} />
      {contacts.map((c, i) => (
        <ActionRow key={i} checked={c.enabled} onChange={(v) => setContacts((cs) => cs.map((x, j) => (j === i ? { ...x, enabled: v } : x)))} title={t("note.saveContact", { name: `${c.fullName}${c.role ? ` (${c.role})` : ""}${c.organizationName ? ` — ${c.organizationName}` : ""}` })} />
      ))}
      {tasks.map((task, i) => (
        <ActionRow key={i} checked={task.enabled} onChange={(v) => setTasks((ts) => ts.map((x, j) => (j === i ? { ...x, enabled: v } : x)))} title={t("actions.createTask")}>
          <div className="grid gap-2 sm:grid-cols-[1fr_180px]">
            <Input value={task.title} onChange={(e) => setTasks((ts) => ts.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
            <DateInput value={task.dueDate} onChange={(v) => setTasks((ts) => ts.map((x, j) => (j === i ? { ...x, dueDate: v } : x)))} />
          </div>
        </ActionRow>
      ))}
      {n.followUpDate && (
        <ActionRow checked={followUp.enabled} onChange={(v) => setFollowUp((s) => ({ ...s, enabled: v }))} disabled={!target.id} title={t("note.scheduleFollowUp")}>
          <DateInput value={followUp.date} onChange={(v) => setFollowUp((s) => ({ ...s, date: v }))} className="w-48" />
        </ActionRow>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <Button onClick={apply} disabled={pending}>
          {pending && <Loader2 className="animate-spin" />} {t("note.apply")}
        </Button>
      </div>
    </div>
  );
}
