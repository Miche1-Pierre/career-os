"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  AlertTriangle,
  CircleHelp,
  Copy,
  ExternalLink,
  Globe,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquareText,
  MoreHorizontal,
  Pencil,
  Phone,
  Sparkles,
  Star,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DateInput, TimeInput } from "@/components/app/fields";
import { useConfirm } from "@/components/app/confirm";
import { useAppData } from "@/components/app/app-data";
import { useAction } from "@/hooks/use-action";
import { deleteListingAction, draftListingMessageAction, setListingStatusAction, updateListingAction } from "@/app/actions/moves";
import { firstPhone, LISTING_STATUSES, whatsappLink, type CommuteMode, type ListingStatus } from "@/lib/relocation";
import { formatISODate } from "@/lib/dates";
import { LOCALE_LABEL } from "@/i18n/locales";
import type { ListingView, MoveView } from "@/server/services/moves";
import { cn } from "@/lib/utils";
import { useChat } from "@/components/chat/chat-dock";
import { FIT_COLOR, savingsTone } from "./format";
import { useMoney } from "./use-money";
import { useIssueText } from "./issue-text";
import { Approx } from "@/components/app/approx";
import { CommutePanel, CommuteStrip } from "./commute";
import { ListingMiniMap } from "./listing-mini-map";
import { ListingBookingSection } from "./listing-booking";

/** Copies a text with a toast ("Copié" / "Copie impossible"). */
function useCopy() {
  const t = useTranslations("moves.sheet");
  const tc = useTranslations("common");
  return useCallback(
    (text: string) => {
      navigator.clipboard.writeText(text).then(
        () => toast.success(tc("copied")),
        () => toast.error(t("copyFailed")),
      );
    },
    [t, tc],
  );
}

function Section({ title, aside, className, children }: { title: string; aside?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section className={cn("space-y-2", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="heading-sm text-foreground">{title}</h3>
        {aside && <div className="copy-xs text-muted-foreground">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

/** One line of the price breakdown: label on the left, amount on the right. */
function CostLine({ label, hint, strong, children }: { label: string; hint?: string | null; strong?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4 px-3 py-2", strong && "bg-muted-background")}>
      <div className="min-w-0">
        <div className={cn(strong ? "label-sm text-foreground" : "copy-sm text-muted-foreground")}>{label}</div>
        {hint && <div className="copy-xs text-muted-foreground">{hint}</div>}
      </div>
      <div className={cn("shrink-0 text-right tabular-nums", strong ? "heading-base text-foreground" : "copy-sm text-foreground")}>{children}</div>
    </div>
  );
}

/** A fact of the listing in the « Logement » grid; unknown values say what to ask. */
function Fact({ label, children, sub }: { label: string; children: React.ReactNode; sub?: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="label-xs text-muted-foreground">{label}</dt>
      <dd className="copy-sm text-foreground">{children}</dd>
      {sub && <dd className="copy-xs text-muted-foreground">{sub}</dd>}
    </div>
  );
}

/** A key figure in the sheet's header. */
function KeyFigure({ label, children, sub }: { label: string; children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl bg-muted-background px-3 py-2">
      <div className="label-xs truncate text-muted-foreground">{label}</div>
      <div className="heading-base truncate text-foreground tabular-nums">{children}</div>
      {sub && <div className="copy-xs truncate text-muted-foreground">{sub}</div>}
    </div>
  );
}

/**
 * Detail of a housing listing, in a wide sheet rising from the bottom of the screen: the key figures and the main
 * actions stay at the top, then the price breakdown, how it is booked (step by step), where it is (small map) and
 * how long it takes to get to work, the home itself, the contact, the visit and the notes. Every value can be changed from here or with « Modifier ».
 */
export function ListingSheet({
  listing,
  move,
  open,
  onOpenChange,
  routing,
  commuteMode,
  onEdit,
}: {
  listing: ListingView | null;
  move: MoveView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Routes to work are being computed in the background. */
  routing: boolean;
  /** The way to work chosen in the housing list, shown first. */
  commuteMode: CommuteMode;
  onEdit: (l: ListingView) => void;
}) {
  const t = useTranslations("moves");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const { run } = useAction();
  const confirm = useConfirm();
  const chat = useChat();
  const copy = useCopy();
  const { dateLocale } = useAppData();
  const { money, signedMoney } = useMoney();
  const issueText = useIssueText({ arrivalDate: move.arrivalDate, departureDate: move.departureDate, housingTarget: move.budgetPlan.housingTarget ?? null });
  const [notes, setNotes] = useState("");
  const [notesFor, setNotesFor] = useState<string | null>(null);
  const [messageOpen, setMessageOpen] = useState(false);
  const notesKey = listing ? `${listing.id}:${listing.notes ?? ""}` : null;
  if (notesKey !== notesFor) {
    setNotesFor(notesKey);
    setNotes(listing?.notes ?? "");
  }
  if (!listing) return null;
  const l = listing;
  const currency = move.currency;
  const c = l.contacts ?? {};
  const phone = firstPhone(c.whatsapp) ?? firstPhone(c.phone);
  const problems = l.issues.filter((i) => i.level === "ko" || i.level === "warn");
  const unknowns = l.issues.filter((i) => i.level === "unknown");
  const ask = <span className="text-muted-foreground italic">{t("sheet.ask")}</span>;
  const km = (n: number) => n.toLocaleString(dateLocale);
  const date = (iso: string) => formatISODate(iso, "medium", dateLocale);
  const work = move.workLat !== null && move.workLng !== null ? { lat: move.workLat, lng: move.workLng, address: move.workAddress } : null;
  const point = l.lat !== null && l.lng !== null ? { lat: l.lat, lng: l.lng } : null;
  const room = [l.roomSizeM2 ? t("sheet.roomSize", { size: l.roomSizeM2 }) : null, l.privateBathroom === null ? null : l.privateBathroom ? t("sheet.privateBathroom") : t("sheet.sharedBathroom")].filter(Boolean).join(" · ");

  const setStatus = async (status: ListingStatus) => {
    let reason: string | null = null;
    if (status === "EXCLUDED" && !l.excludedReason) {
      reason = window.prompt(t("sheet.excludePrompt"));
      if (!reason) return;
    }
    if (
      (status === "CHOSEN" || status === "DECLINED") &&
      !(await confirm({
        title: status === "CHOSEN" ? t("sheet.chooseTitle") : t("sheet.declineTitle"),
        description: status === "CHOSEN" ? t("sheet.chooseDescription") : t("sheet.declineDescription"),
        confirmLabel: tc("confirm"),
      }))
    )
      return;
    run(() => setListingStatusAction(l.id, status, reason), { success: tl(`listingStatus.${status}`) });
  };
  const remove = async () => {
    if (await confirm({ title: t("sheet.deleteTitle"), description: t("sheet.deleteDescription"), destructive: true, confirmLabel: tc("delete") }))
      run(() => deleteListingAction(l.id), { success: t("sheet.deleted"), onSuccess: () => onOpenChange(false) });
  };

  const costHint = l.allInclusive ? t("housing.allInclusive") : l.rent !== null && l.charges !== null ? t("sheet.rentPlusCharges", { rent: money(l.rent, currency), charges: money(l.charges, currency) }) : null;

  const description = [l.type ? tl(`housingType.${l.type}`) : null, l.district ?? l.address, c.manager].filter(Boolean).join(" · ") || t("sheet.fallbackDescription");
  const statusRow = (
    <div className="flex flex-wrap items-center gap-2 sm:pr-10">
      <Select value={l.status} onValueChange={(v) => setStatus(v as ListingStatus)}>
        <SelectTrigger size="sm" className="w-auto" aria-label={t("sheet.status")}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {LISTING_STATUSES.map((s) => (
            <SelectItem key={s} value={s}>
              {tl(`listingStatus.${s}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button variant={l.pick === "YES" ? "secondary" : "ghost"} size="sm" onClick={() => run(() => updateListingAction(l.id, { pick: l.pick === "YES" ? null : "YES" }))} aria-pressed={l.pick === "YES"}>
        <Star className={cn(l.pick === "YES" && "fill-current text-warning-500")} /> {t("sheet.topPick")}
      </Button>
      <Button variant={l.familyApproved ? "secondary" : "ghost"} size="sm" onClick={() => run(() => updateListingAction(l.id, { familyApproved: !l.familyApproved }))} aria-pressed={l.familyApproved}>
        {l.familyApproved ? t("sheet.familyApproved") : t("sheet.familyPending")}
      </Button>
    </div>
  );
  const figures = (
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      <KeyFigure label={t("sheet.totalPerMonth")} sub={costHint}>
        {l.total !== null ? money(l.total, currency) : <span className="text-muted-foreground">{t("sheet.ask")}</span>}
      </KeyFigure>
      <KeyFigure label={t("sheet.savings")} sub={l.budget ? <Approx amount={l.budget.savings} currency={currency} signed /> : t("sheet.savingsUnknown")}>
        {l.budget ? <span className={savingsTone(l.budget.savings)}>{signedMoney(l.budget.savings, currency)}</span> : "–"}
      </KeyFigure>
      <KeyFigure label={t("housing.colCommute")} sub={l.commutes ? null : work ? t("sheet.addAddress") : t("commute.needWork")}>
        {l.commutes ? <CommuteStrip commutes={l.commutes} mode={commuteMode} routing={routing} className="heading-sm" /> : "–"}
      </KeyFigure>
      <KeyFigure label={t("sheet.available")} sub={l.minLeaseMonths !== null ? t("sheet.minLeaseShort", { count: l.minLeaseMonths }) : l.leaseText}>
        {l.availableFrom ? date(l.availableFrom) : (l.availableText ?? <span className="text-muted-foreground">{t("sheet.ask")}</span>)}
      </KeyFigure>
    </div>
  );

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="bottom" className="mx-auto h-[92dvh]! w-full max-w-6xl gap-0 overflow-hidden rounded-t-2xl border-x p-0 sm:h-[86vh]!">
          {/* Header: stays in place while the body scrolls. Phones keep only the title and the actions there. */}
          <header className="shrink-0 space-y-3 border-b border-separator px-4 pt-4 pb-3 sm:px-6">
            <div className="hidden sm:block">{statusRow}</div>
            <div className="space-y-0.5 pr-10 sm:pr-0">
              <SheetTitle className="line-clamp-2 heading-lg text-left sm:heading-xl">{l.title}</SheetTitle>
              <SheetDescription className="sr-only text-left sm:not-sr-only">{description}</SheetDescription>
            </div>
            <div className="hidden sm:block">{figures}</div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="highlight" size="sm" onClick={() => setMessageOpen(true)}>
                <MessageSquareText /> {t("sheet.prepareMessage")}
              </Button>
              {l.url && (
                <Button variant="outline" size="sm" asChild>
                  <a href={l.url} target="_blank" rel="noopener noreferrer" aria-label={t("sheet.openListing")}>
                    <ExternalLink /> <span className="hidden sm:inline">{t("sheet.openListing")}</span>
                  </a>
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => onEdit(l)} aria-label={tc("edit")}>
                <Pencil /> <span className="hidden sm:inline">{tc("edit")}</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                aria-label={t("askClaude")}
                onClick={() => chat.mention({ type: "listing", id: l.id, label: l.title, href: `/moves/${l.moveId}?tab=housing&listing=${l.id}` })}
              >
                <Sparkles /> <span className="hidden sm:inline">{t("askClaude")}</span>
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost-secondary" size="icon-sm" aria-label={t("sheet.moreActions")}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem variant="destructive" onClick={remove}>
                    <Trash2 /> {tc("delete")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="space-y-6 px-4 pt-5 pb-10 sm:px-6">
              {/* Phones: status and key figures scroll with the rest, so the body keeps most of the height. */}
              <div className="space-y-3 sm:hidden">
                {statusRow}
                <p className="copy-sm text-muted-foreground">{description}</p>
                {figures}
              </div>

              {problems.length > 0 && (
                <div className="space-y-1.5 rounded-xl bg-warning-50 p-3">
                  {problems.map((i) => (
                    <p key={i.key + i.label} className="flex items-start gap-2 text-sm text-warning-700">
                      {i.level === "ko" ? <XCircle className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
                      {issueText.label(i, l)}
                    </p>
                  ))}
                </div>
              )}

              {/* Phones: one column, place and commute right after the price. Wide screens: two columns. */}
              <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-start lg:gap-8">
                <div className="contents lg:block lg:space-y-6">
                  <Section title={t("sheet.costPerMonth")} className="order-1">
                    <div className="surface-list">
                      <CostLine label={t("sheet.rent")}>{l.rent !== null ? money(l.rent, currency) : ask}</CostLine>
                      <CostLine label={t("sheet.charges")} hint={(l.chargesInclude ?? []).length ? t("sheet.chargesCover", { items: l.chargesInclude.join(", ") }) : null}>
                        {l.charges !== null ? money(l.charges, currency) : l.allInclusive ? t("sheet.included") : ask}
                      </CostLine>
                      <CostLine label={t("sheet.total")} strong>
                        {l.total !== null ? money(l.total, currency) : "–"}
                        <Approx amount={l.total} currency={currency} className="ml-2" />
                      </CostLine>
                    </div>
                    <div className="surface-list">
                      <CostLine label={t("sheet.deposit")} hint={l.deposit !== null ? l.depositText : null}>
                        {l.deposit !== null ? money(l.deposit, currency) : (l.depositText ?? ask)}
                      </CostLine>
                      {(l.fees ?? []).map((f) => (
                        <CostLine key={f.label} label={f.label}>
                          {money(f.amount, currency)}
                        </CostLine>
                      ))}
                      {l.budget && (
                        <CostLine label={t("sheet.savingsEachMonth")} hint={l.budget.transport > 0 ? t("sheet.savingsWithPass", { amount: money(l.budget.transport, currency) }) : t("sheet.savingsNoPass")}>
                          <span className={cn("font-medium", savingsTone(l.budget.savings))}>{signedMoney(l.budget.savings, currency)}</span>
                          <Approx amount={l.budget.savings} currency={currency} signed className="ml-2" />
                        </CostLine>
                      )}
                    </div>
                  </Section>

                  <ListingBookingSection listing={l} move={move} className="order-2" />

                  <Section title={t("sheet.home")} className="order-4">
                    <dl className="surface grid grid-cols-2 gap-x-4 gap-y-3 p-4">
                      <Fact label={t("sheet.available")} sub={l.availableFrom && l.availableText ? l.availableText : null}>
                        {l.availableFrom ? date(l.availableFrom) : (l.availableText ?? ask)}
                      </Fact>
                      <Fact label={t("sheet.minLease")} sub={l.minLeaseMonths !== null ? l.leaseText : null}>
                        {l.minLeaseMonths !== null ? t("sheet.months", { count: l.minLeaseMonths }) : (l.leaseText ?? ask)}
                      </Fact>
                      <Fact label={t("sheet.furnished")}>{l.furnished === "UNKNOWN" ? ask : t(`furnished.${l.furnished}`)}</Fact>
                      <Fact label={t("sheet.room")}>{room || ask}</Fact>
                      <Fact label={t("sheet.housemates")}>{l.housemates ?? ask}</Fact>
                      <Fact label={t("sheet.housemateProfile")}>{l.housemateProfile ?? <span className="text-muted-foreground">–</span>}</Fact>
                    </dl>
                  </Section>

                  <Section title={t("sheet.contact")} aside={c.manager} className="order-5">
                    <div className="flex flex-wrap gap-2">
                      {c.app && (
                        <Button variant="outline" size="sm" asChild>
                          <a href={/^https?:/.test(c.app) ? c.app.split(" ")[0] : `https://www.google.com/search?q=${encodeURIComponent(c.app)}`} target="_blank" rel="noopener noreferrer">
                            <Globe /> {t("sheet.siteApp")}
                          </a>
                        </Button>
                      )}
                      {c.email && (
                        <Button variant="outline" size="sm" onClick={() => copy(c.email!)} className="max-w-full">
                          <Mail /> <span className="truncate">{c.email}</span>
                        </Button>
                      )}
                      {phone && (
                        <Button variant="outline" size="sm" onClick={() => copy(phone)}>
                          <Phone /> {phone}
                        </Button>
                      )}
                      {!c.app && !c.email && !phone && <p className="copy-sm text-muted-foreground">{t("sheet.noContact")}</p>}
                    </div>
                    {unknowns.length > 0 && (
                      <p className="flex items-start gap-2 copy-xs text-muted-foreground">
                        <CircleHelp className="mt-0.5 size-3.5 shrink-0" />
                        {t("sheet.toAsk", { items: unknowns.map((u) => issueText.ask(u)).join(", ") })}
                      </p>
                    )}
                    {(l.status === "SHORTLISTED" || l.status === "NEW") && (
                      <Button variant="ghost" size="sm" onClick={() => run(() => setListingStatusAction(l.id, "CONTACTED"), { success: t("sheet.markedContacted") })}>
                        {t("sheet.messageSent")}
                      </Button>
                    )}
                  </Section>

                  <Section title={t("sheet.visit")} aside={l.visitDate ? t("sheet.inCalendar") : null} className="order-6">
                    <div className="grid max-w-md grid-cols-[1fr_120px] gap-2">
                      <DateInput value={l.visitDate} onChange={(v) => run(() => updateListingAction(l.id, { visitDate: v }), { success: v ? t("sheet.visitPlanned") : t("sheet.visitRemoved") })} />
                      <TimeInput value={l.visitTime} onChange={(v) => run(() => updateListingAction(l.id, { visitTime: v }))} />
                    </div>
                  </Section>

                  <Section title={t("sheet.notes")} className="order-7">
                    <Textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      onBlur={() => notes !== (l.notes ?? "") && run(() => updateListingAction(l.id, { notes: notes || null }), { success: t("sheet.notesSaved") })}
                      rows={4}
                      placeholder={t("sheet.notesPlaceholder")}
                    />
                    {l.history.length > 0 && (
                      <ol className="space-y-1 border-l border-separator pl-3">
                        {[...l.history].reverse().slice(0, 12).map((h, i) => (
                          <li key={i} className="copy-xs text-muted-foreground">
                            <span className="tabular-nums">{h.at.slice(0, 10)}</span> · {h.text}
                          </li>
                        ))}
                      </ol>
                    )}
                  </Section>
                </div>

                <aside className="order-3 space-y-6">
                  <Section title={t("sheet.location")}>
                    <ListingMiniMap point={point} color={FIT_COLOR[l.fit]} title={l.title} work={work} places={move.places ?? []} className="h-56 w-full sm:h-64" />
                    <p className="flex items-start gap-1.5 copy-sm text-foreground">
                      <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                      <span>
                        {l.address ?? <span className="text-muted-foreground">{t("sheet.addAddress")}</span>}
                        {l.district && l.address && !l.address.includes(l.district) && <span className="text-muted-foreground">{` · ${l.district}`}</span>}
                      </span>
                    </p>
                  </Section>

                  <Section title={t("commute.title")} aside={l.commuteKm !== null ? t("sheet.asTheCrowFlies", { km: km(l.commuteKm) }) : null}>
                    <CommutePanel
                      commutes={l.commutes}
                      plan={move.budgetPlan}
                      currency={currency}
                      workAddress={move.workAddress}
                      address={l.address}
                      routing={routing}
                      routingEnabled={move.routing.enabled}
                    />
                  </Section>

                  {l.trips.length > 0 && (
                    <Section title={t("sheet.places")} aside={t("sheet.placesHint")}>
                      <ul className="surface-list">
                        {l.trips.map((trip) => (
                          <li key={trip.placeId} className="flex items-baseline justify-between gap-3 px-3 py-2">
                            <span className="copy-sm truncate text-foreground">{trip.label}</span>
                            <span className="copy-sm shrink-0 text-muted-foreground tabular-nums">{t("sheet.walk", { km: km(trip.km), minutes: trip.walkMin })}</span>
                          </li>
                        ))}
                      </ul>
                    </Section>
                  )}

                  {l.sources.length > 1 && (
                    <Section title={t("sheet.seenOn")}>
                      <div className="flex flex-wrap gap-1.5">
                        {l.sources.map((s) => (
                          <Badge key={s.url} variant="link" asChild>
                            <a href={s.url} target="_blank" rel="noopener noreferrer">
                              {s.name}
                            </a>
                          </Badge>
                        ))}
                      </div>
                    </Section>
                  )}
                </aside>
              </div>
            </div>
          </div>
        </SheetContent>
      </Sheet>
      <MessageDialog open={messageOpen} onOpenChange={setMessageOpen} listing={l} phone={phone} />
    </>
  );
}

function MessageDialog({ open, onOpenChange, listing, phone }: { open: boolean; onOpenChange: (o: boolean) => void; listing: ListingView; phone: string | null }) {
  const t = useTranslations("moves.message");
  const tc = useTranslations("common");
  const locale = useLocale();
  const copy = useCopy();
  const { run, pending } = useAction();
  // The draft starts in the interface language; the other one is a tab away.
  const [lang, setLang] = useState<"fr" | "en">(locale);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  useEffect(() => {
    if (!open) return;
    run(() => draftListingMessageAction(listing.id, lang), {
      onSuccess: (d) => {
        setSubject(d.subject);
        setBody(d.body);
      },
    });
  }, [open, lang, listing.id, run]);
  const email = listing.contacts?.email;
  const wa = phone ? whatsappLink(phone, body) : null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <Tabs value={lang} onValueChange={(v) => setLang(v as "fr" | "en")}>
          <TabsList>
            <TabsTrigger value="fr" lang="fr">
              {LOCALE_LABEL.fr}
            </TabsTrigger>
            <TabsTrigger value="en" lang="en">
              {LOCALE_LABEL.en}
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <Input value={subject} onChange={(e) => setSubject(e.target.value)} aria-label={t("subject")} />
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={14} className={cn(pending && "opacity-60")} />
        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => copy(`${subject}\n\n${body}`)}>
              <Copy /> {tc("copy")}
            </Button>
            {email && (
              <Button variant="outline" size="sm" asChild>
                <a href={`mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>
                  <Mail /> {t("openMail")}
                </a>
              </Button>
            )}
            {wa && (
              <Button variant="outline" size="sm" asChild>
                <a href={wa} target="_blank" rel="noopener noreferrer">
                  <MessageCircle /> {t("openWhatsapp")}
                </a>
              </Button>
            )}
          </div>
          <Badge variant="outline">{t("nothingSent")}</Badge>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
