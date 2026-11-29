"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CalendarClock, CheckCircle2, Clock, ExternalLink, MapPin, Plus, Trash2, Users, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormField, DateInput, TimeInput, NumberInput } from "@/components/app/fields";
import { MarkdownEditor, Markdown } from "@/components/app/markdown";
import { useAppData } from "@/components/app/app-data";
import { useConfirm } from "@/components/app/confirm";
import { useAction } from "@/hooks/use-action";
import { createInterviewAction, deleteInterviewAction, updateInterviewAction } from "@/app/actions/opportunities";
import { INTERVIEW_KINDS, INTERVIEW_OUTCOMES, INTERVIEW_STATUSES, type InterviewKind, type InterviewOutcome, type InterviewStatus } from "@/lib/constants";
import { formatInstant, instantToZonedParts, zonedTimeToInstant } from "@/lib/dates";
import type { InterviewQuestion } from "@/lib/schemas";
import type { OpportunityDetail } from "@/server/services/opportunities";
import { cn } from "@/lib/utils";
import type { CalendarLinkEvent } from "@/lib/calendar-links";
import { AddToCalendarMenu } from "@/components/calendar/add-to-calendar-menu";

type InterviewRow = OpportunityDetail["interviews"][number];

// "Entretien RH" → "entretien RH", "HR interview" stays "HR interview" (an acronym keeps its capitals).
const lowerFirst = (s: string) => (/^\p{Lu}{2}/u.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
type Translate = ReturnType<typeof useTranslations<"applications.interviews">>;
const kindTitle = (t: Translate, kind: string | null | undefined) => t(`kindTitle.${(INTERVIEW_KINDS as readonly string[]).includes(kind ?? "") ? (kind as InterviewKind) : "OTHER"}`);

/** A scheduled interview as an event to add to the user's own calendar (Google Agenda, Outlook, Apple…). */
function interviewLinkEvent(t: Translate, opp: OpportunityDetail, iv: InterviewRow): CalendarLinkEvent {
  const start = new Date(iv.scheduledAt!);
  const end = new Date(start.getTime() + (iv.durationMinutes ?? 60) * 60_000);
  // Unknown during the server render: the menu's links are only built in the browser, when it opens.
  const appLink = typeof window === "undefined" ? null : `${window.location.origin}/applications/${opp.id}?tab=interviews`;
  return {
    title: `${iv.title || kindTitle(t, iv.kind)} · ${opp.organization?.name ?? opp.title}`,
    allDay: false,
    date: start.toISOString().slice(0, 10),
    start,
    end,
    location: iv.location || iv.meetingUrl || null,
    details: [opp.title, iv.meetingUrl, appLink ? t("calendarDetails", { url: appLink }) : null].filter(Boolean).join("\n"),
  };
}

export function DetailInterviews({ opp }: { opp: OpportunityDetail }) {
  const t = useTranslations("applications.interviews");
  const tl = useTranslations("labels");
  const { timezone, dateLocale } = useAppData();
  const [editing, setEditing] = useState<InterviewRow | "new" | null>(null);
  const upcoming = opp.interviews.filter((i) => i.status !== "COMPLETED" && i.status !== "CANCELLED");
  const past = opp.interviews.filter((i) => i.status === "COMPLETED" || i.status === "CANCELLED");
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{opp.interviews.length ? t("count", { count: opp.interviews.length }) : t("none")}</p>
        <Button size="sm" onClick={() => setEditing("new")}>
          <Plus /> {t("add")}
        </Button>
      </div>
      {[...upcoming, ...past].map((iv) => (
        <div
          key={iv.id}
          role="button"
          tabIndex={0}
          onClick={() => setEditing(iv)}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
            e.preventDefault();
            setEditing(iv);
          }}
          className="block w-full cursor-pointer surface p-4 text-left transition-colors outline-none hover:bg-muted-background focus-visible:ring-2 focus-visible:ring-highlight-400"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-medium">{iv.title || kindTitle(t, iv.kind)}</span>
                <span className={cn("rounded-lg px-1.5 text-xs font-medium", iv.status === "COMPLETED" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" : iv.status === "CANCELLED" ? "bg-muted text-muted-foreground line-through" : "bg-info-50 text-info-800")}>
                  {tl(`interviewStatus.${iv.status}`)}
                </span>
                {iv.status === "COMPLETED" && iv.outcome !== "PENDING" && <span className="text-xs text-muted-foreground">{t(`outcome.${iv.outcome}`)}</span>}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <CalendarClock className="size-3.5" />
                  {iv.scheduledAt ? formatInstant(iv.scheduledAt, { timeZone: timezone, locale: dateLocale, style: "weekday" }) : t("toSchedule")}
                </span>
                {iv.durationMinutes && (
                  <span className="flex items-center gap-1">
                    <Clock className="size-3.5" />
                    {t("minutes", { count: iv.durationMinutes })}
                  </span>
                )}
                {iv.location && (
                  <span className="flex items-center gap-1">
                    <MapPin className="size-3.5" />
                    {iv.location}
                  </span>
                )}
                {iv.participants.length > 0 && (
                  <span className="flex items-center gap-1">
                    <Users className="size-3.5" />
                    {iv.participants.map((p) => p.name).join(", ")}
                  </span>
                )}
              </div>
            </div>
            {iv.status === "SCHEDULED" && (iv.meetingUrl || iv.scheduledAt) && (
              <div className="flex items-center gap-1">
                {iv.meetingUrl && (
                  <Button size="sm" variant="outline" asChild onClick={(e) => e.stopPropagation()}>
                    <a href={iv.meetingUrl} target="_blank" rel="noopener noreferrer">
                      <Video /> {t("join")}
                    </a>
                  </Button>
                )}
                {iv.scheduledAt && <AddToCalendarMenu uid={`interview:${iv.id}@career-os`} event={interviewLinkEvent(t, opp, iv)} />}
              </div>
            )}
          </div>
          {(iv.preparation || iv.questions.length > 0) && (
            <p className="mt-2 text-xs text-muted-foreground">{t(iv.preparation ? "prepWithNotes" : "prep", { count: iv.questions.length })}</p>
          )}
        </div>
      ))}
      {editing && <InterviewDialog opp={opp} interview={editing === "new" ? null : editing} onClose={() => setEditing(null)} timezone={timezone} />}
    </div>
  );
}

function InterviewDialog({ opp, interview, onClose, timezone }: { opp: OpportunityDetail; interview: InterviewRow | null; onClose: () => void; timezone: string }) {
  const t = useTranslations("applications.interviews");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const parts = interview?.scheduledAt ? instantToZonedParts(new Date(interview.scheduledAt), timezone) : null;
  const [kind, setKind] = useState<InterviewKind>(interview?.kind ?? "HR");
  const [title, setTitle] = useState(interview?.title ?? "");
  const [date, setDate] = useState<string | null>(parts?.date ?? null);
  const [time, setTime] = useState<string | null>(parts?.time ?? "10:00");
  const [duration, setDuration] = useState<number | null>(interview?.durationMinutes ?? 45);
  const [location, setLocation] = useState(interview?.location ?? "");
  const [meetingUrl, setMeetingUrl] = useState(interview?.meetingUrl ?? "");
  const [participants, setParticipants] = useState(interview?.participants.map((p) => (p.role ? `${p.name} (${p.role})` : p.name)).join("\n") ?? "");
  const [status, setStatus] = useState<InterviewStatus>(interview?.status ?? "SCHEDULED");
  const [outcome, setOutcome] = useState<InterviewOutcome>(interview?.outcome ?? "PENDING");
  const [preparation, setPreparation] = useState(interview?.preparation ?? "");
  const [questions, setQuestions] = useState<InterviewQuestion[]>(interview?.questions ?? []);
  const [notes, setNotes] = useState(interview?.notes ?? "");
  const [feedback, setFeedback] = useState(interview?.feedback ?? "");

  const payload = () => ({
    kind,
    title: title || null,
    scheduledAt: date ? zonedTimeToInstant(date, time ?? "09:00", timezone).toISOString() : null,
    durationMinutes: duration,
    location: location || null,
    meetingUrl: meetingUrl || null,
    participants: participants
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const m = /^(.*?)\s*\((.*)\)$/.exec(l);
        return m ? { name: m[1], role: m[2] } : { name: l };
      }),
    status: date && status === "TO_SCHEDULE" ? "SCHEDULED" : !date && status === "SCHEDULED" ? "TO_SCHEDULE" : status,
    outcome,
    preparation: preparation || null,
    questions: questions.filter((q) => q.question.trim()),
    notes: notes || null,
    feedback: feedback || null,
  });

  const save = () =>
    run(() => (interview ? updateInterviewAction(interview.id, payload()) : createInterviewAction({ opportunityId: opp.id, ...payload() })), {
      success: interview ? t("updated") : t("created"),
      onSuccess: onClose,
    });

  const addQuestion = (kindQ: "EXPECTED" | "TO_ASK") => setQuestions((qs) => [...qs, { id: crypto.randomUUID(), kind: kindQ, question: "", answer: null }]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{interview ? t("dialogTitle") : t("newTitle")}</DialogTitle>
          <DialogDescription>
            {opp.title}
            {opp.organization ? ` — ${opp.organization.name}` : ""}
          </DialogDescription>
        </DialogHeader>
        <Tabs defaultValue={interview?.status === "COMPLETED" ? "debrief" : "details"}>
          <TabsList>
            <TabsTrigger value="details">{t("tabs.details")}</TabsTrigger>
            <TabsTrigger value="prep">{t("tabs.prep")}</TabsTrigger>
            <TabsTrigger value="debrief">{t("tabs.debrief")}</TabsTrigger>
          </TabsList>
          <TabsContent value="details" className="space-y-4 pt-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={t("fields.type")}>
                <Select value={kind} onValueChange={(v) => setKind(v as InterviewKind)}>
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
              </FormField>
              <FormField label={t("fields.titleOptional")}>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kindTitle(t, kind)} />
              </FormField>
              <FormField label={t("fields.date")} hint={t("fields.timezoneHint", { timezone })}>
                <div className="flex gap-2">
                  <DateInput value={date} onChange={setDate} />
                  <TimeInput value={time} onChange={setTime} className="w-28" />
                </div>
              </FormField>
              <FormField label={t("fields.duration")}>
                <NumberInput value={duration} onChange={setDuration} step={15} />
              </FormField>
              <FormField label={t("fields.meetingUrl")}>
                <Input value={meetingUrl} onChange={(e) => setMeetingUrl(e.target.value)} placeholder="https://meet.google.com/…" />
              </FormField>
              <FormField label={t("fields.location")}>
                <Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder={t("fields.locationPlaceholder")} />
              </FormField>
              <FormField label={t("fields.participants")} hint={t("fields.participantsHint")} className="sm:col-span-2">
                <Textarea value={participants} onChange={(e) => setParticipants(e.target.value)} rows={2} />
              </FormField>
              <FormField label={t("fields.status")}>
                <Select value={status} onValueChange={(v) => setStatus(v as InterviewStatus)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {INTERVIEW_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {tl(`interviewStatus.${s}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            </div>
          </TabsContent>
          <TabsContent value="prep" className="space-y-4 pt-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs text-muted-foreground">{t("prepTab.expected")}</Label>
                <Button size="xs" variant="outline" onClick={() => addQuestion("EXPECTED")}>
                  <Plus /> {t("prepTab.question")}
                </Button>
              </div>
              {questions
                .map((q, index) => ({ q, index }))
                .filter(({ q }) => q.kind === "EXPECTED")
                .map(({ q, index }) => (
                  <div key={q.id} className="space-y-1.5 rounded-lg border p-2">
                    <div className="flex gap-2">
                      <Input value={q.question} onChange={(e) => setQuestions((qs) => qs.map((x, i) => (i === index ? { ...x, question: e.target.value } : x)))} placeholder={t("prepTab.question")} />
                      <Button variant="ghost" size="icon" onClick={() => setQuestions((qs) => qs.filter((_, i) => i !== index))} aria-label={tc("remove")}>
                        <Trash2 />
                      </Button>
                    </div>
                    <Textarea value={q.answer ?? ""} onChange={(e) => setQuestions((qs) => qs.map((x, i) => (i === index ? { ...x, answer: e.target.value } : x)))} rows={2} placeholder={t("prepTab.answerPlaceholder")} />
                  </div>
                ))}
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs text-muted-foreground">{t("prepTab.toAsk")}</Label>
                <Button size="xs" variant="outline" onClick={() => addQuestion("TO_ASK")}>
                  <Plus /> {t("prepTab.question")}
                </Button>
              </div>
              {questions
                .map((q, index) => ({ q, index }))
                .filter(({ q }) => q.kind === "TO_ASK")
                .map(({ q, index }) => (
                  <div key={q.id} className="flex gap-2">
                    <Input value={q.question} onChange={(e) => setQuestions((qs) => qs.map((x, i) => (i === index ? { ...x, question: e.target.value } : x)))} placeholder={t("prepTab.toAskPlaceholder")} />
                    <Button variant="ghost" size="icon" onClick={() => setQuestions((qs) => qs.filter((_, i) => i !== index))} aria-label={tc("remove")}>
                      <Trash2 />
                    </Button>
                  </div>
                ))}
            </div>
            <FormField label={t("prepTab.notes")}>
              <MarkdownEditor value={preparation} onChange={setPreparation} minRows={8} placeholder={t("prepTab.notesTemplate")} />
            </FormField>
            <p className="text-xs text-muted-foreground">{t("prepTab.tip", { interview: lowerFirst(kindTitle(t, kind)), organization: opp.organization?.name ?? "…" })}</p>
          </TabsContent>
          <TabsContent value="debrief" className="space-y-4 pt-3">
            <FormField label={t("debrief.notes")}>
              <MarkdownEditor value={notes} onChange={setNotes} minRows={5} />
            </FormField>
            <FormField label={t("debrief.feedback")}>
              <Textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} rows={3} />
            </FormField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={t("debrief.outcome")}>
                <Select value={outcome} onValueChange={(v) => setOutcome(v as InterviewOutcome)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {INTERVIEW_OUTCOMES.map((o) => (
                      <SelectItem key={o} value={o}>
                        {t(`outcome.${o}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <div className="flex items-end">
                {status !== "COMPLETED" && (
                  <Button variant="outline" className="w-full" onClick={() => setStatus("COMPLETED")}>
                    <CheckCircle2 /> {t("debrief.markDone")}
                  </Button>
                )}
              </div>
            </div>
            {interview?.preparation && (
              <details className="rounded-lg border p-3 text-sm">
                <summary className="cursor-pointer text-xs text-muted-foreground">{t("debrief.prepReadonly")}</summary>
                <Markdown className="mt-2">{interview.preparation}</Markdown>
              </details>
            )}
          </TabsContent>
        </Tabs>
        <DialogFooter className="sm:justify-between">
          {interview ? (
            <Button
              variant="ghost"
              className="text-destructive"
              onClick={async () => {
                if (await confirm({ title: t("deleteTitle"), destructive: true, confirmLabel: tc("delete") })) run(() => deleteInterviewAction(interview.id), { success: t("deleted"), onSuccess: onClose });
              }}
            >
              <Trash2 /> {tc("delete")}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            {interview?.meetingUrl && (
              <Button variant="outline" asChild>
                <a href={interview.meetingUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink /> {t("join")}
                </a>
              </Button>
            )}
            <Button onClick={save} disabled={pending}>
              {tc("save")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
