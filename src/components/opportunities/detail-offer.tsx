"use client";

import { Approx } from "@/components/app/approx";
import { useState } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, CircleHelp, ClipboardCopy, FileSignature, FileText, Minus, Plane, Quote, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { DateInput, FormField, NumberInput, TagInput } from "@/components/app/fields";
import { SectionHeader } from "@/components/app/sparkle";
import { useAction } from "@/hooks/use-action";
import { analyzeContractAction, updateOfferAction } from "@/app/actions/opportunities";
import { createMoveFromOpportunityAction } from "@/app/actions/moves";
import { CONTRACT_TYPES, type ContractType } from "@/lib/constants";
import { CONTRACT_TERM_KEYS, reviewChecklist, reviewProgress, type Offer, type ReviewKey, type ReviewStatus } from "@/lib/offer";
import { formatISODate } from "@/lib/dates";
import { useAppData } from "@/components/app/app-data";
import type { OpportunityDetail } from "@/server/services/opportunities";
import { cn } from "@/lib/utils";

const PERIODS = ["MONTH", "YEAR", "DAY", "HOUR"] as const;
const isTermKey = (value: string): value is (typeof CONTRACT_TERM_KEYS)[number] => (CONTRACT_TERM_KEYS as readonly string[]).includes(value);

const STATUS_STYLE: Record<ReviewStatus, { icon: React.ComponentType<{ className?: string }>; chip: string }> = {
  TODO: { icon: CircleHelp, chip: "bg-muted-background text-muted-foreground" },
  OK: { icon: Check, chip: "bg-success-50 text-success-700" },
  WARN: { icon: AlertTriangle, chip: "bg-warning-50 text-warning-700" },
  MISSING: { icon: X, chip: "bg-destructive/10 text-destructive" },
  NA: { icon: Minus, chip: "bg-muted-background text-faint" },
};

type Editable = Omit<Offer, "contractAnalysis" | "reviewChecklist">;

/** Offer tab: terms of the offer, contract review checklist, AI contract analysis and link to the installation. */
export function DetailOffer({ opp, move }: { opp: OpportunityDetail; move: { id: string; title: string } | null }) {
  const router = useRouter();
  const t = useTranslations("applications.offer");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const ta = useTranslations("applications");
  const { dateLocale } = useAppData();
  const { run, pending } = useAction();
  const offer = opp.offer ?? {};
  const { contractAnalysis: analysis, reviewChecklist: storedChecklist, ...terms } = offer;
  const [v, setV] = useState<Editable>(terms);
  const dirty = JSON.stringify(v) !== JSON.stringify(terms);
  const set = <K extends keyof Editable>(key: K, value: Editable[K]) => setV((cur) => ({ ...cur, [key]: value }));

  const candidates = opp.documents
    .map((d) => ({ versionId: d.version.id, name: d.document.name, kind: d.document.kind, fileName: d.version.fileName }))
    .sort((a, b) => Number(b.kind === "CONTRACT" || /contrat|convention|contract/i.test(`${b.name} ${b.fileName ?? ""}`)) - Number(a.kind === "CONTRACT" || /contrat|convention|contract/i.test(`${a.name} ${a.fileName ?? ""}`)));
  const [docId, setDocId] = useState<string | null>(offer.contractDocumentVersionId ?? candidates[0]?.versionId ?? null);
  const [analyzing, setAnalyzing] = useState(false);
  const checklist = reviewChecklist(storedChecklist);
  const progress = reviewProgress(storedChecklist);
  const accepted = opp.stage.category === "WON" || opp.stage.category === "OFFER";

  const save = () => run(() => updateOfferAction(opp.id, v), { success: t("saved") });
  const setReview = (key: ReviewKey, status: ReviewStatus, note?: string | null) =>
    run(() => updateOfferAction(opp.id, { reviewChecklist: [{ key, status, note: note ?? checklist.find((c) => c.key === key)?.note ?? null, source: "USER" }] }));
  const analyze = () => {
    setAnalyzing(true);
    run(() => analyzeContractAction(opp.id, docId), {
      success: (d) => (d.filled.length ? t("analyzedFilled", { count: d.filled.length }) : t("analyzed")),
      onSuccess: () => setAnalyzing(false),
      onError: () => setAnalyzing(false),
    });
  };

  return (
    <div className="space-y-8">
      {/* Terms */}
      <section className="space-y-3">
        <SectionHeader title={t("termsTitle")} icon={FileSignature} />
        <div className="@container surface space-y-4 px-4 py-4">
          <div className="grid gap-3 @lg:grid-cols-2 @3xl:grid-cols-4">
            <FormField label={t("fields.contractType")}>
              <Select value={v.contractType ?? ""} onValueChange={(value) => set("contractType", (value || null) as ContractType | null)}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="—" />
                </SelectTrigger>
                <SelectContent>
                  {CONTRACT_TYPES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {tl(`contract.${c}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label={t("fields.exactLabel")} className="@3xl:col-span-3">
              <Input value={v.contractLabel ?? ""} onChange={(e) => set("contractLabel", e.target.value || null)} placeholder={t("fields.exactLabelPlaceholder")} />
            </FormField>
            <FormField label={t("fields.net")}>
              <NumberInput value={v.salaryNet} onChange={(n) => set("salaryNet", n)} />
              <Approx amount={v.salaryNet} currency={v.currency ?? "EUR"} className="block pt-1" />
            </FormField>
            <FormField label={t("fields.gross")}>
              <NumberInput value={v.salaryGross} onChange={(n) => set("salaryGross", n)} />
              <Approx amount={v.salaryGross} currency={v.currency ?? "EUR"} className="block pt-1" />
            </FormField>
            <FormField label={t("fields.period")}>
              <Select value={v.period ?? ""} onValueChange={(p) => set("period", (p || null) as Editable["period"])}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="—" />
                </SelectTrigger>
                <SelectContent>
                  {PERIODS.map((key) => (
                    <SelectItem key={key} value={key}>
                      {t(`period.${key}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label={t("fields.currency")}>
              <Input value={v.currency ?? ""} maxLength={3} onChange={(e) => set("currency", e.target.value.toUpperCase() || null)} placeholder="EUR" />
            </FormField>
            <FormField label={t("fields.start")}>
              <DateInput value={v.startDate} onChange={(d) => set("startDate", d)} />
            </FormField>
            <FormField label={t("fields.end")}>
              <DateInput value={v.endDate} onChange={(d) => set("endDate", d)} />
            </FormField>
            <FormField label={t("fields.hours")}>
              <NumberInput value={v.hoursPerWeek} onChange={(n) => set("hoursPerWeek", n)} step={0.5} />
            </FormField>
            <FormField label={t("fields.mealVouchers")}>
              <NumberInput value={v.mealVoucherPerDay} onChange={(n) => set("mealVoucherPerDay", n)} step={0.5} />
            </FormField>
            <FormField label={t("fields.workplace")} className="@lg:col-span-2">
              <Input value={v.workAddress ?? ""} onChange={(e) => set("workAddress", e.target.value || null)} placeholder={t("fields.workplacePlaceholder")} />
            </FormField>
            <FormField label={t("fields.remote")} className="@lg:col-span-2">
              <Input value={v.remote ?? ""} onChange={(e) => set("remote", e.target.value || null)} />
            </FormField>
            <FormField label={t("fields.trial")}>
              <Input value={v.trialPeriod ?? ""} onChange={(e) => set("trialPeriod", e.target.value || null)} />
            </FormField>
            <FormField label={t("fields.notice")}>
              <Input value={v.noticePeriod ?? ""} onChange={(e) => set("noticePeriod", e.target.value || null)} />
            </FormField>
            <FormField label={t("fields.leave")} className="@lg:col-span-2">
              <Input value={v.paidLeave ?? ""} onChange={(e) => set("paidLeave", e.target.value || null)} />
            </FormField>
            <FormField label={t("fields.benefits")} className="@lg:col-span-2 @3xl:col-span-4">
              <TagInput value={v.benefits ?? []} onChange={(list) => set("benefits", list)} placeholder={t("fields.benefitsPlaceholder")} />
            </FormField>
            <FormField label={t("fields.replyBy")}>
              <DateInput value={v.decisionDeadline} onChange={(d) => set("decisionDeadline", d)} />
            </FormField>
            <FormField label={t("fields.signedOn")}>
              <DateInput value={v.signedAt} onChange={(d) => set("signedAt", d)} />
            </FormField>
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-separator pt-3">
            {dirty && <span className="mr-auto text-xs text-muted-foreground">{ta("unsaved")}</span>}
            <Button onClick={save} disabled={!dirty || pending}>
              {tc("save")}
            </Button>
          </div>
        </div>
      </section>

      {/* Contract */}
      <section className="space-y-3">
        <SectionHeader title={t("contractTitle")} icon={FileText} />
        <div className="surface flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center">
          {candidates.length ? (
            <>
              <Select value={docId ?? ""} onValueChange={setDocId}>
                <SelectTrigger className="w-full sm:max-w-md">
                  <SelectValue placeholder={t("chooseDocument")} />
                </SelectTrigger>
                <SelectContent>
                  {candidates.map((c) => (
                    <SelectItem key={c.versionId} value={c.versionId}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="highlight" onClick={analyze} disabled={!docId || analyzing} className="sm:ml-auto">
                {analyzing ? <Spinner /> : <Sparkles />} {analysis ? t("rerun") : t("analyze")}
              </Button>
            </>
          ) : (
            <p className="copy-sm text-muted-foreground">
              {t.rich("attachHint", {
                link: (chunks) => (
                  <Link href={`/applications/${opp.id}?tab=documents`} className="text-foreground underline">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          )}
        </div>
        {analyzing && <p className="copy-sm text-muted-foreground">{t("analyzing")}</p>}
      </section>

      {/* Review checklist */}
      <section className="space-y-3">
        <SectionHeader
          title={t("reviewTitle")}
          description={progress.warnings ? t("progressWarnings", { done: progress.done, total: progress.total, warnings: progress.warnings }) : t("progress", { done: progress.done, total: progress.total })}
        />
        <ul className="overflow-hidden rounded-2xl border border-border bg-background">
          {checklist.map((item) => (
            <ReviewRow key={item.key} item={item} onStatus={(status) => setReview(item.key, status)} onNote={(note) => setReview(item.key, item.status, note)} />
          ))}
        </ul>
      </section>

      {/* Analysis */}
      {analysis && (
        <section className="space-y-4">
          <SectionHeader title={t("analysisTitle")} icon={Sparkles} />
          <div className="surface space-y-1 px-4 py-4">
            <p className="copy-sm whitespace-pre-line text-foreground">{analysis.summary}</p>
            <p className="pt-1 text-xs text-faint">
              {analysis.documentName ? `${analysis.documentName} · ` : ""}
              {formatISODate(analysis.generatedAt.slice(0, 10), "medium", dateLocale)}
              {analysis.model ? ` · ${analysis.model}` : ""} · {t("notLegal")}
            </p>
            {analysis.unverifiedTerms.length > 0 && <p className="text-xs text-warning-700">{t("unverified", { terms: analysis.unverifiedTerms.map((key) => (isTermKey(key) ? t(`term.${key}`) : key)).join(", ") })}</p>}
          </div>

          {analysis.unfavorable.length > 0 && (
            <Block title={t("unfavorable")}>
              {analysis.unfavorable.map((u, i) => (
                <li key={i} className="space-y-1 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge size="sm" variant={u.severity === "HIGH" ? "destructive" : u.severity === "MEDIUM" ? "default" : "outline"}>
                      {u.severity === "HIGH" ? t("severity.HIGH") : u.severity === "MEDIUM" ? t("severity.MEDIUM") : t("severity.LOW")}
                    </Badge>
                    <span className="text-sm font-medium text-foreground">{u.title}</span>
                    {u.article && <span className="text-xs text-muted-foreground">{u.article}</span>}
                  </div>
                  <p className="copy-sm text-muted-foreground">{u.detail}</p>
                  {u.evidence && <Citation text={u.evidence} verified={u.verified} />}
                </li>
              ))}
            </Block>
          )}
          {analysis.missing.length > 0 && (
            <Block title={t("missing")}>
              {analysis.missing.map((m, i) => (
                <li key={i} className="px-4 py-3">
                  <p className="text-sm font-medium text-foreground">{m.topic}</p>
                  <p className="copy-sm text-muted-foreground">{m.detail}</p>
                </li>
              ))}
            </Block>
          )}
          {analysis.inconsistencies.length > 0 && (
            <Block title={t("inconsistencies")}>
              {analysis.inconsistencies.map((x, i) => (
                <li key={i} className="px-4 py-3 copy-sm text-foreground">
                  {x.detail}
                  {x.articles.length > 0 && <span className="text-xs text-muted-foreground"> · {x.articles.join(", ")}</span>}
                </li>
              ))}
            </Block>
          )}
          {analysis.questions.length > 0 && (
            <Block title={t("questions")}>
              {analysis.questions.map((q, i) => (
                <li key={i} className="px-4 py-2.5 copy-sm text-foreground">
                  {q}
                </li>
              ))}
            </Block>
          )}
          {analysis.emailDraft && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="label-sm text-foreground">{t("emailDraft")}</h3>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() =>
                    navigator.clipboard.writeText(analysis.emailDraft).then(
                      () => toast.success(t("draftCopied")),
                      () => toast.error(t("copyFailed")),
                    )
                  }
                >
                  <ClipboardCopy /> {tc("copy")}
                </Button>
              </div>
              <pre className="surface overflow-x-auto px-4 py-3 font-sans text-sm whitespace-pre-wrap text-foreground">{analysis.emailDraft}</pre>
            </div>
          )}
          {analysis.legalNotes.length > 0 && (
            <Block title={t("legal")}>
              {analysis.legalNotes.map((n, i) => (
                <li key={i} className="space-y-0.5 px-4 py-3">
                  <p className="text-sm font-medium text-foreground">{n.topic}</p>
                  <p className="copy-sm text-muted-foreground">{t("legalContract", { text: n.contract })}</p>
                  <p className="copy-sm text-muted-foreground">{n.source ? t("legalReferenceSource", { text: n.reference, source: n.source }) : t("legalReference", { text: n.reference })}</p>
                </li>
              ))}
            </Block>
          )}
          {analysis.caveats.length > 0 && (
            <ul className="space-y-1 text-xs text-muted-foreground">
              {analysis.caveats.map((c, i) => (
                <li key={i}>· {c}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Installation */}
      {accepted && (
        <section className="space-y-3">
          <SectionHeader title={t("moveTitle")} icon={Plane} />
          <div className="surface flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center">
            <p className="copy-sm text-muted-foreground sm:flex-1">
              {move
                ? t.rich("moveLinked", {
                    title: move.title,
                    link: (chunks) => (
                      <Link href={`/moves/${move.id}`} className="font-medium text-foreground underline">
                        {chunks}
                      </Link>
                    ),
                  })
                : t("moveCreateHint")}
            </p>
            <Button variant="outline" disabled={pending} onClick={() => run(() => createMoveFromOpportunityAction(opp.id), { success: move ? t("moveUpdated") : t("moveCreated"), onSuccess: (d) => !move && router.push(`/moves/${d.id}`) })}>
              <Plane /> {move ? t("updateFromOffer") : t("createMove")}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

function ReviewRow({ item, onStatus, onNote }: { item: ReturnType<typeof reviewChecklist>[number]; onStatus: (s: ReviewStatus) => void; onNote: (note: string | null) => void }) {
  const t = useTranslations("applications.offer");
  const tl = useTranslations("labels");
  const [note, setNote] = useState(item.note ?? "");
  const style = STATUS_STYLE[item.status];
  const label = t(`review.${item.key}.label`);
  const Icon = style.icon;
  return (
    <li className="flex flex-col gap-2 border-b border-separator px-4 py-3 last:border-0 md:flex-row md:items-start">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs", style.chip)}>
            <Icon className="size-3" /> {tl(`reviewStatus.${item.status}`)}
          </span>
          <span className="text-sm font-medium text-foreground">{label}</span>
          {item.article && <span className="text-xs text-muted-foreground">{item.article}</span>}
          {item.source === "AI" && item.status !== "TODO" && (
            <Badge size="sm" variant="info">
              {t("aiBadge")}
            </Badge>
          )}
        </div>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => note !== (item.note ?? "") && onNote(note.trim() || null)}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          placeholder={t(`review.${item.key}.hint`)}
          className="w-full bg-transparent text-xs text-muted-foreground outline-none placeholder:text-faint focus:text-foreground"
          aria-label={t("noteLabel", { label })}
        />
      </div>
      <div className="flex shrink-0 gap-1">
        {(["OK", "WARN", "MISSING", "NA"] as const).map((s) => {
          const S = STATUS_STYLE[s].icon;
          return (
            <Button key={s} size="icon-xs" variant={item.status === s ? "secondary" : "ghost"} onClick={() => onStatus(item.status === s ? "TODO" : s)} aria-label={tl(`reviewStatus.${s}`)} title={tl(`reviewStatus.${s}`)}>
              <S />
            </Button>
          );
        })}
      </div>
    </li>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <h3 className="label-sm text-foreground">{title}</h3>
      <ul className="overflow-hidden rounded-2xl border border-border bg-background [&>li]:border-b [&>li]:border-separator [&>li:last-child]:border-0">{children}</ul>
    </div>
  );
}

function Citation({ text, verified }: { text: string; verified: boolean }) {
  const t = useTranslations("applications.offer");
  return (
    <p className="flex gap-1.5 text-xs text-muted-foreground italic">
      <Quote className="mt-0.5 size-3 shrink-0" />
      <span>
        {text}
        {!verified && <span className="ml-1 not-italic text-warning-700">{t("citationNotFound")}</span>}
      </span>
    </p>
  );
}
