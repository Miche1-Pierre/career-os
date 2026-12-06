"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  ArrowDown,
  ArrowUp,
  Check,
  CircleDot,
  CreditCard,
  DoorOpen,
  ExternalLink,
  FileText,
  KeyRound,
  ListChecks,
  MoreHorizontal,
  PenLine,
  Pencil,
  Phone,
  Plus,
  Quote,
  Repeat,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
import { useChat } from "@/components/chat/chat-dock";
import { useAction } from "@/hooks/use-action";
import {
  addBookingStepAction,
  clearListingBookingAction,
  moveBookingStepAction,
  removeBookingStepAction,
  updateBookingStepAction,
} from "@/app/actions/moves";
import {
  BOOKING_PAYEES,
  BOOKING_STATUSES,
  BOOKING_STEP_KINDS,
  bookingProgress,
  normalizeBooking,
  type BookingPayee,
  type BookingStatus,
  type BookingStep,
  type BookingStepKind,
  type ListingBooking,
} from "@/lib/booking";
import { isResolved } from "@/lib/procedures";
import { formatISODate } from "@/lib/dates";
import type { ListingView, MoveView } from "@/server/services/moves";
import { cn } from "@/lib/utils";
import { ProgressSegments, StepDot } from "./procedure-stepper";
import { useMoney } from "./use-money";

const KIND_ICON: Record<BookingStepKind, React.ComponentType<{ className?: string }>> = {
  REQUEST: Send,
  PAYMENT: CreditCard,
  DEPOSIT: ShieldCheck,
  CALL: Phone,
  DOCUMENTS: FileText,
  SIGNATURE: PenLine,
  MOVE_IN: KeyRound,
  RENT: Repeat,
  MOVE_OUT: DoorOpen,
  OTHER: CircleDot,
};

const STATUS_VARIANT: Record<BookingStatus, "success" | "info" | "highlight" | "default" | "outline"> = {
  DONE: "success",
  WAITING: "info",
  IN_PROGRESS: "highlight",
  TODO: "outline",
  NOT_NEEDED: "default",
};

const daysSince = (from: string, to: string) => Math.max(0, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000));

/**
 * « Réservation » in the listing sheet: how this home is booked, step by step (request, first payment, deposit,
 * call, move-in, rent…), with what is paid, to whom and when, the total to pay before moving in and the
 * cancellation terms. Prepared by the assistant from the listing page, or written by hand; each step is ticked here.
 */
export function ListingBookingSection({ listing, move, className }: { listing: ListingView; move: MoveView; className?: string }) {
  const t = useTranslations("moves.booking");
  const tc = useTranslations("common");
  const { today, dateLocale } = useAppData();
  const { money } = useMoney();
  const { run } = useAction();
  const confirm = useConfirm();
  const chat = useChat();
  const [dialog, setDialog] = useState<{ step: BookingStep | null } | null>(null);
  const booking = normalizeBooking(listing.booking);
  const progress = bookingProgress(booking, today, move.currency);
  const currency = move.currency;
  const date = (iso: string) => formatISODate(iso, "medium", dateLocale);

  const ask = (prompt: string) => {
    chat.mention({ type: "listing", id: listing.id, label: listing.title, href: `/moves/${listing.moveId}?tab=housing&listing=${listing.id}` });
    chat.prefill(prompt);
  };

  const heading = (aside?: React.ReactNode) => (
    <div className="flex items-baseline justify-between gap-3">
      <h3 className="heading-sm text-foreground">{t("title")}</h3>
      {aside && <div className="copy-xs text-muted-foreground">{aside}</div>}
    </div>
  );

  if (!booking || !progress) {
    return (
      <section className={cn("space-y-2", className)}>
        {heading()}
        <div className="surface space-y-3 p-4">
          <div className="flex items-start gap-3">
            <ListChecks className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 space-y-1">
              <p className="label-sm text-foreground">{t("emptyTitle")}</p>
              <p className="copy-sm text-muted-foreground">{t("emptyText")}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 pl-8">
            <Button variant="outline" size="sm" onClick={() => ask(t("preparePrompt"))}>
              <Sparkles /> {t("prepare")}
            </Button>
            <Button variant="add" size="sm" onClick={() => setDialog({ step: null })}>
              <Plus /> {t("addStep")}
            </Button>
          </div>
        </div>
        <StepDialog listing={listing} booking={null} state={dialog} onClose={() => setDialog(null)} currency={currency} />
      </section>
    );
  }

  const free = progress.freeCancellationDays;
  const paidLine =
    progress.upfront === 0
      ? t("noAmounts")
      : progress.paid === 0
        ? t("nothingPaidYet")
        : progress.leftToPay === 0
          ? t("allPaid")
          : `${t("paidSoFar", { amount: money(progress.paid, currency) })}, ${t("leftToPay", { amount: money(progress.leftToPay, currency) })}`;

  return (
    <section className={cn("space-y-3", className)}>
      {heading([t("progress", { done: progress.done, total: progress.total }), booking.channel ? t("via", { channel: booking.channel }) : null].filter(Boolean).join(" · "))}

      <div className="surface grid gap-3 p-3 sm:grid-cols-2">
        <div className="min-w-0">
          <div className="label-xs text-muted-foreground">{t("beforeMoveIn")}</div>
          <div className="heading-lg text-foreground tabular-nums">{progress.upfront > 0 ? money(progress.upfront, currency) : "–"}</div>
          <div className="copy-xs text-muted-foreground">{paidLine}</div>
          {progress.refundable > 0 && <div className="copy-xs text-muted-foreground">{t("refundable", { amount: money(progress.refundable, currency) })}</div>}
        </div>
        {(booking.cancellation || booking.freeCancellationUntil) && (
          <div className="min-w-0 space-y-1">
            <div className="label-xs text-muted-foreground">{t("cancellation")}</div>
            {free !== null && (
              <Badge size="sm" variant={free <= 2 ? "destructive" : "info"}>
                {free === 0 ? t("freeLastDay") : t("freeDaysLeft", { days: free })}
              </Badge>
            )}
            {free !== null && booking.freeCancellationUntil && free > 0 && <div className="copy-xs text-foreground">{t("freeUntil", { date: date(booking.freeCancellationUntil) })}</div>}
            {progress.cancellationPassed && booking.freeCancellationUntil && <div className="copy-xs text-muted-foreground">{t("freePassed", { date: date(booking.freeCancellationUntil) })}</div>}
            {booking.cancellation && <p className="copy-xs text-muted-foreground">{booking.cancellation}</p>}
          </div>
        )}
      </div>

      <ProgressSegments steps={booking.steps} label={t("progress", { done: progress.done, total: progress.total })} />

      <ol>
        {booking.steps.map((s, i) => (
          <BookingStepItem
            key={s.id}
            listing={listing}
            booking={booking}
            step={s}
            index={i}
            current={i === progress.currentIndex}
            currency={currency}
            onEdit={() => setDialog({ step: s })}
          />
        ))}
      </ol>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="add" size="sm" onClick={() => setDialog({ step: null })}>
          <Plus /> {t("addStep")}
        </Button>
        <Button variant="ghost-secondary" size="sm" onClick={() => ask(t("refreshPrompt"))}>
          <Sparkles /> {t("refresh")}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost-secondary" size="icon-sm" aria-label={t("moreActions")}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {booking.url && (
              <DropdownMenuItem asChild>
                <a href={booking.url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink /> {t("openPage")}
                </a>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              variant="destructive"
              onClick={async () => {
                if (await confirm({ title: t("clearTitle"), description: t("clearDescription"), confirmLabel: tc("delete"), destructive: true }))
                  run(() => clearListingBookingAction(listing.id), { success: t("cleared") });
              }}
            >
              <Trash2 /> {t("clear")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <p className="copy-xs text-muted-foreground">
        {t("noPayment")}
        {booking.checkedAt ? ` ${t("checkedOn", { date: date(booking.checkedAt) })}.` : ""}
      </p>
      <StepDialog listing={listing} booking={booking} state={dialog} onClose={() => setDialog(null)} currency={currency} />
    </section>
  );
}

function BookingStepItem({
  listing,
  booking,
  step,
  index,
  current,
  currency,
  onEdit,
}: {
  listing: ListingView;
  booking: ListingBooking;
  step: BookingStep;
  index: number;
  current: boolean;
  currency: string;
  onEdit: () => void;
}) {
  const t = useTranslations("moves.booking");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const { today, dateLocale } = useAppData();
  const { money } = useMoney();
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [open, setOpen] = useState(current);
  const [notes, setNotes] = useState(step.notes ?? "");
  const [notesFor, setNotesFor] = useState(step.notes);
  if (notesFor !== step.notes) {
    setNotesFor(step.notes);
    setNotes(step.notes ?? "");
  }
  const resolved = isResolved(step.status);
  const total = booking.steps.length;
  const Icon = KIND_ICON[step.kind];
  const date = (iso: string) => formatISODate(iso, "medium", dateLocale);
  const payee = step.payee ? (step.payee === "PLATFORM" && booking.channel ? t("payeeChannel", { channel: booking.channel }) : t(`payee.${step.payee}`)) : null;
  const amount = step.amount !== null ? money(step.amount, step.currency ?? currency) : null;

  const setStatus = (next: BookingStatus) =>
    run(() => updateBookingStepAction(listing.id, step.id, { status: next }), {
      success: (d) =>
        d.listingStatus !== listing.status && d.listingStatus === "APPLIED"
          ? t("appliedToast", { status: tl("listingStatus.APPLIED") })
          : next === "DONE"
            ? d.next
              ? t("nextToast", { title: d.next })
              : t("allDoneToast")
            : next === "WAITING"
              ? t("sentToast")
              : t("updated"),
    });

  return (
    <li className="relative flex gap-3 pb-5 last:pb-0">
      {index < total - 1 && <span aria-hidden className={cn("absolute top-8 bottom-1 left-[13.5px] w-px", resolved ? "bg-emerald-300 dark:bg-emerald-800" : "bg-border")} />}
      <StepDot status={step.status} index={index} current={current} />
      <div className={cn("min-w-0 flex-1 pt-0.5", pending && "opacity-60")}>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={t("toggle", { title: step.title })} className="flex items-start gap-1.5 text-left">
              <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <span className={cn("text-sm font-medium text-foreground hover:underline", step.status === "NOT_NEEDED" && "text-muted-foreground line-through", step.status === "DONE" && "text-muted-foreground")}>
                {step.title}
              </span>
            </button>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              <Badge size="sm" variant={STATUS_VARIANT[step.status]}>
                {step.status === "DONE" && <Check />}
                {t(`status.${step.status}`)}
              </Badge>
              {amount && (
                <span className="copy-xs text-foreground">
                  <span className="font-medium tabular-nums">{step.kind === "RENT" ? t("perMonth", { amount }) : amount}</span>
                  {payee && <span className="text-muted-foreground">{` ${payee}`}</span>}
                </span>
              )}
              {step.kind === "DEPOSIT" && step.amount !== null && <Badge size="sm" variant="success">{t("refundableChip")}</Badge>}
              {step.dueDate && !resolved && <DueBadge date={step.dueDate} showDate />}
              {step.dueDate && resolved && <span className="copy-xs text-muted-foreground">{date(step.dueDate)}</span>}
              {!step.dueDate && step.dueText && !resolved && <span className="copy-xs text-muted-foreground">{step.dueText}</span>}
              {step.status === "WAITING" && step.waitingSince && (
                <span className="copy-xs text-info-700">
                  {daysSince(step.waitingSince, today) > 0 ? t("waitingFor", { days: daysSince(step.waitingSince, today) }) : t("waitingToday")}
                </span>
              )}
              {step.status === "DONE" && step.doneAt && <span className="copy-xs text-muted-foreground">{t("doneOn", { date: date(step.doneAt) })}</span>}
            </div>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost-secondary" size="icon-xs" aria-label={t("more")}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{t("setStatus")}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuRadioGroup value={step.status} onValueChange={(v) => setStatus(v as BookingStatus)}>
                    {BOOKING_STATUSES.map((s) => (
                      <DropdownMenuRadioItem key={s} value={s}>
                        {t(`status.${s}`)}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuItem onClick={onEdit}>
                <Pencil /> {t("edit")}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={index === 0} onClick={() => run(() => moveBookingStepAction(listing.id, step.id, -1))}>
                <ArrowUp /> {t("moveUp")}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={index === total - 1} onClick={() => run(() => moveBookingStepAction(listing.id, step.id, 1))}>
                <ArrowDown /> {t("moveDown")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={async () => {
                  if (await confirm({ title: t("removeTitle"), description: step.title, confirmLabel: tc("delete"), destructive: true }))
                    run(() => removeBookingStepAction(listing.id, step.id), { success: t("removed") });
                }}
              >
                <Trash2 /> {t("remove")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {!resolved && (current || open) && (
          <div className="mt-2 flex flex-wrap gap-2">
            {step.kind === "REQUEST" && step.status !== "WAITING" && (
              <Button variant="outline" size="xs" onClick={() => setStatus("WAITING")}>
                <Send /> {t("markSent")}
              </Button>
            )}
            <Button variant="outline" size="xs" onClick={() => setStatus("DONE")}>
              <Check /> {t("markDone")}
            </Button>
          </div>
        )}

        {open && (
          <div className="mt-3 space-y-2">
            {step.detail && <p className="copy-sm text-muted-foreground">{step.detail}</p>}
            {step.quote && (
              <p className="flex items-start gap-1.5 copy-xs text-muted-foreground italic">
                <Quote className="mt-0.5 size-3 shrink-0" />
                {t("quote", { quote: step.quote })}
              </p>
            )}
            {step.url && (
              <Button variant="link" size="xs" asChild>
                <a href={step.url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink /> {t("openPage")}
                </a>
              </Button>
            )}
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => notes !== (step.notes ?? "") && run(() => updateBookingStepAction(listing.id, step.id, { notes: notes || null }), { success: t("notesSaved") })}
              rows={2}
              placeholder={t("notesPlaceholder")}
              className="min-h-14"
            />
          </div>
        )}
      </div>
    </li>
  );
}

interface StepDraft {
  title: string;
  kind: BookingStepKind;
  detail: string;
  amount: string;
  payee: BookingPayee | "NONE";
  dueDate: string | null;
  dueText: string;
}

const draftOf = (step: BookingStep | null): StepDraft => ({
  title: step?.title ?? "",
  kind: step?.kind ?? "PAYMENT",
  detail: step?.detail ?? "",
  amount: step?.amount !== null && step?.amount !== undefined ? String(step.amount) : "",
  payee: step?.payee ?? "NONE",
  dueDate: step?.dueDate ?? null,
  dueText: step?.dueText ?? "",
});

/** Adds a step by hand, or changes one: what it is, what to do, how much, to whom, when. */
function StepDialog({ listing, booking, state, onClose, currency }: { listing: ListingView; booking: ListingBooking | null; state: { step: BookingStep | null } | null; onClose: () => void; currency: string }) {
  const t = useTranslations("moves.booking");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const [draft, setDraft] = useState<StepDraft>(() => draftOf(state?.step ?? null));
  const [draftFor, setDraftFor] = useState(state);
  if (draftFor !== state) {
    setDraftFor(state);
    setDraft(draftOf(state?.step ?? null));
  }
  const editing = state?.step ?? null;
  const set = <K extends keyof StepDraft>(key: K, value: StepDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const amount = draft.amount.trim() === "" ? null : Math.max(0, Math.round(Number(draft.amount.replace(",", "."))));
  const valid = draft.title.trim().length > 0 && (amount === null || Number.isFinite(amount));
  const save = () => {
    const values = {
      title: draft.title.trim(),
      kind: draft.kind,
      detail: draft.detail.trim() || null,
      amount,
      payee: draft.payee === "NONE" ? null : draft.payee,
      dueDate: draft.dueDate,
      dueText: draft.dueText.trim() || null,
    };
    if (editing) run(() => updateBookingStepAction(listing.id, editing.id, values), { success: t("updated"), onSuccess: onClose });
    else run(() => addBookingStepAction(listing.id, values), { success: t("added"), onSuccess: onClose });
  };
  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? t("form.editTitle") : t("form.addTitle")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <FormField label={t("form.name")} htmlFor="booking-step-title" required>
            <Input id="booking-step-title" value={draft.title} onChange={(e) => set("title", e.target.value)} placeholder={t("form.namePlaceholder")} autoFocus />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={t("form.kind")}>
              <Select value={draft.kind} onValueChange={(v) => set("kind", v as BookingStepKind)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BOOKING_STEP_KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {t(`kind.${k}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label={t("form.payee")}>
              <Select value={draft.payee} onValueChange={(v) => set("payee", v as StepDraft["payee"])}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">{t("form.payeeNone")}</SelectItem>
                  {BOOKING_PAYEES.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p === "PLATFORM" && booking?.channel ? t("payeeChannel", { channel: booking.channel }) : t(`payee.${p}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={`${t("form.amount")} (${currency})`} htmlFor="booking-step-amount" hint={t("form.amountHint")}>
              <Input id="booking-step-amount" inputMode="decimal" value={draft.amount} onChange={(e) => set("amount", e.target.value.replace(/[^\d.,]/g, ""))} />
            </FormField>
            <FormField label={t("form.dueDate")}>
              <DateInput value={draft.dueDate} onChange={(v) => set("dueDate", v)} />
            </FormField>
          </div>
          <FormField label={t("form.dueText")} htmlFor="booking-step-when">
            <Input id="booking-step-when" value={draft.dueText} onChange={(e) => set("dueText", e.target.value)} placeholder={t("form.dueTextPlaceholder")} />
          </FormField>
          <FormField label={t("form.detail")} htmlFor="booking-step-detail">
            <Textarea id="booking-step-detail" value={draft.detail} onChange={(e) => set("detail", e.target.value)} rows={3} />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button variant="highlight" disabled={!valid || pending} onClick={save}>
            {t("form.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
