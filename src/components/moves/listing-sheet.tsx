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
  Pencil,
  Phone,
  Sparkles,
  Star,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DateInput, TimeInput } from "@/components/app/fields";
import { useConfirm } from "@/components/app/confirm";
import { useAppData } from "@/components/app/app-data";
import { useAction } from "@/hooks/use-action";
import { deleteListingAction, draftListingMessageAction, setListingStatusAction, updateListingAction } from "@/app/actions/moves";
import { firstPhone, LISTING_STATUSES, whatsappLink, type ListingStatus } from "@/lib/relocation";
import { LOCALE_LABEL } from "@/i18n/locales";
import type { ListingView } from "@/server/services/moves";
import { cn } from "@/lib/utils";
import { useChat } from "@/components/chat/chat-dock";
import { mapsDirections, savingsTone } from "./format";
import { useMoney } from "./use-money";
import { useIssueText, type IssueContext } from "./issue-text";
import { Approx } from "@/components/app/approx";

function Row({ label, children, muted }: { label: string; children: React.ReactNode; muted?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className={cn("text-right text-sm", muted && "text-muted-foreground")}>{children}</span>
    </div>
  );
}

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

export function ListingSheet({
  listing,
  open,
  onOpenChange,
  currency,
  workAddress,
  issueContext,
  onEdit,
}: {
  listing: ListingView | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currency: string;
  workAddress: string | null;
  /** The move's dates and housing budget, to word the fit issues. */
  issueContext: IssueContext;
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
  const issueText = useIssueText(issueContext);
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
  const c = l.contacts ?? {};
  const phone = firstPhone(c.whatsapp) ?? firstPhone(c.phone);
  const blocking = l.issues.filter((i) => i.level === "ko");
  const warnings = l.issues.filter((i) => i.level === "warn");
  const unknowns = l.issues.filter((i) => i.level === "unknown");
  const directions = mapsDirections(workAddress, l.address);
  const ask = <span className="text-muted-foreground italic">{t("sheet.ask")}</span>;
  const km = (n: number) => n.toLocaleString(dateLocale);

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

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          <SheetHeader className="space-y-2 border-b border-separator pb-4">
            <div className="flex flex-wrap items-center gap-2 pr-8">
              <Select value={l.status} onValueChange={(v) => setStatus(v as ListingStatus)}>
                <SelectTrigger size="sm" className="w-auto">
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
              <Button
                variant={l.pick === "YES" ? "secondary" : "ghost"}
                size="sm"
                onClick={() => run(() => updateListingAction(l.id, { pick: l.pick === "YES" ? null : "YES" }))}
                aria-pressed={l.pick === "YES"}
              >
                <Star className={cn(l.pick === "YES" && "fill-current text-warning-500")} /> {t("sheet.topPick")}
              </Button>
              <Button variant={l.familyApproved ? "secondary" : "ghost"} size="sm" onClick={() => run(() => updateListingAction(l.id, { familyApproved: !l.familyApproved }))} aria-pressed={l.familyApproved}>
                {l.familyApproved ? t("sheet.familyApproved") : t("sheet.familyPending")}
              </Button>
            </div>
            <SheetTitle className="heading-lg text-left">{l.title}</SheetTitle>
            <SheetDescription className="text-left">
              {[l.type ? tl(`housingType.${l.type}`) : null, l.district ?? l.address].filter(Boolean).join(" · ") || t("sheet.fallbackDescription")}
            </SheetDescription>
            <div className="flex flex-wrap gap-2">
              {l.url && (
                <Button variant="outline" size="sm" asChild>
                  <a href={l.url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink /> {t("sheet.openListing")}
                  </a>
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => chat.mention({ type: "listing", id: l.id, label: l.title, href: `/moves/${l.moveId}?tab=housing&listing=${l.id}` })}
              >
                <Sparkles /> {t("askClaude")}
              </Button>
              <Button variant="outline" size="sm" onClick={() => onEdit(l)}>
                <Pencil /> {tc("edit")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  if (await confirm({ title: t("sheet.deleteTitle"), description: t("sheet.deleteDescription"), destructive: true, confirmLabel: tc("delete") }))
                    run(() => deleteListingAction(l.id), { success: t("sheet.deleted"), onSuccess: () => onOpenChange(false) });
                }}
              >
                <Trash2 /> {tc("delete")}
              </Button>
            </div>
          </SheetHeader>

          <div className="space-y-6 px-4 pb-8">
            {(blocking.length > 0 || warnings.length > 0) && (
              <div className="space-y-1.5 rounded-xl bg-warning-50 p-3">
                {[...blocking, ...warnings].map((i) => (
                  <p key={i.key + i.label} className="flex items-start gap-2 text-sm text-warning-700">
                    {i.level === "ko" ? <XCircle className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
                    {issueText.label(i, l)}
                  </p>
                ))}
              </div>
            )}

            <section>
              <h3 className="heading-sm text-foreground">{t("sheet.costPerMonth")}</h3>
              <div className="divide-y divide-separator">
                <Row label={t("sheet.rent")}>{l.rent !== null ? money(l.rent, currency) : ask}</Row>
                <Row label={t("sheet.charges")}>{l.charges !== null ? money(l.charges, currency) : l.allInclusive ? t("sheet.included") : ask}</Row>
                {(l.chargesInclude ?? []).length > 0 && (
                  <Row label={t("sheet.chargesInclude")} muted>
                    {l.chargesInclude.join(", ")}
                  </Row>
                )}
                <Row label={t("sheet.total")}>
                  <span className="heading-sm">{l.total !== null ? money(l.total, currency) : "–"}</span>
                  <Approx amount={l.total} currency={currency} className="ml-2" />
                </Row>
                {l.budget && (
                  <Row label={t("sheet.savings")}>
                    <span className={cn("heading-sm", savingsTone(l.budget.savings))}>{signedMoney(l.budget.savings, currency)}</span>
                    <Approx amount={l.budget.savings} currency={currency} signed className="ml-2" />
                  </Row>
                )}
                <Row label={t("sheet.deposit")}>{l.deposit !== null ? money(l.deposit, currency) : (l.depositText ?? ask)}</Row>
                {(l.fees ?? []).map((f) => (
                  <Row key={f.label} label={f.label}>
                    {money(f.amount, currency)}
                  </Row>
                ))}
              </div>
            </section>

            <section>
              <h3 className="heading-sm text-foreground">{t("sheet.conditions")}</h3>
              <div className="divide-y divide-separator">
                <Row label={t("sheet.available")}>{l.availableFrom ?? l.availableText ?? ask}</Row>
                <Row label={t("sheet.minLease")}>{l.minLeaseMonths !== null ? t("sheet.months", { count: l.minLeaseMonths }) : (l.leaseText ?? ask)}</Row>
                {l.leaseText && l.minLeaseMonths !== null && (
                  <Row label="" muted>
                    {l.leaseText}
                  </Row>
                )}
                <Row label={t("sheet.furnished")}>{l.furnished === "UNKNOWN" ? ask : t(`furnished.${l.furnished}`)}</Row>
                <Row label={t("sheet.room")}>
                  {[l.roomSizeM2 ? t("sheet.roomSize", { size: l.roomSizeM2 }) : null, l.privateBathroom === null ? null : l.privateBathroom ? t("sheet.privateBathroom") : t("sheet.sharedBathroom")].filter(Boolean).join(" · ") || ask}
                </Row>
                <Row label={t("sheet.housemates")}>{l.housemates ?? ask}</Row>
                {l.housemateProfile && (
                  <Row label={t("sheet.housemateProfile")} muted>
                    {l.housemateProfile}
                  </Row>
                )}
              </div>
            </section>

            <section>
              <h3 className="heading-sm text-foreground">{t("sheet.location")}</h3>
              <div className="divide-y divide-separator">
                <Row label={t("sheet.address")}>{l.address ?? ask}</Row>
                <Row label={t("sheet.commute")}>
                  {l.commuteKm !== null ? (
                    <>
                      {l.distanceEstimated && l.lat === null ? "≈ " : ""}
                      {t("sheet.walk", { km: km(l.commuteKm), minutes: l.walkMin ?? 0 })}
                    </>
                  ) : (
                    <span className="text-muted-foreground">{t("sheet.addAddress")}</span>
                  )}
                </Row>
                {l.trips.map((trip) => (
                  <Row key={trip.placeId} label={trip.label}>
                    {t("sheet.walk", { km: km(trip.km), minutes: trip.walkMin })}
                  </Row>
                ))}
              </div>
              {directions && (
                <Button variant="link" size="sm" asChild className="mt-1">
                  <a href={directions} target="_blank" rel="noopener noreferrer">
                    <MapPin /> {t("sheet.directions")}
                  </a>
                </Button>
              )}
            </section>

            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="heading-sm text-foreground">{t("sheet.contact")}</h3>
                {c.manager && <span className="text-xs text-muted-foreground">{c.manager}</span>}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="highlight" size="sm" onClick={() => setMessageOpen(true)}>
                  <MessageSquareText /> {t("sheet.prepareMessage")}
                </Button>
                {c.app && (
                  <Button variant="outline" size="sm" asChild>
                    <a href={/^https?:/.test(c.app) ? c.app.split(" ")[0] : `https://www.google.com/search?q=${encodeURIComponent(c.app)}`} target="_blank" rel="noopener noreferrer">
                      <Globe /> {t("sheet.siteApp")}
                    </a>
                  </Button>
                )}
                {c.email && (
                  <Button variant="outline" size="sm" onClick={() => copy(c.email!)}>
                    <Mail /> {c.email}
                  </Button>
                )}
                {phone && (
                  <Button variant="outline" size="sm" onClick={() => copy(phone)}>
                    <Phone /> {phone}
                  </Button>
                )}
              </div>
              {unknowns.length > 0 && (
                <p className="flex items-start gap-2 text-xs text-muted-foreground">
                  <CircleHelp className="mt-0.5 size-3.5 shrink-0" />
                  {t("sheet.toAsk", { items: unknowns.map((u) => issueText.ask(u)).join(", ") })}
                </p>
              )}
              {l.status === "SHORTLISTED" || l.status === "NEW" ? (
                <Button variant="ghost" size="sm" onClick={() => run(() => setListingStatusAction(l.id, "CONTACTED"), { success: t("sheet.markedContacted") })}>
                  {t("sheet.messageSent")}
                </Button>
              ) : null}
            </section>

            <section className="space-y-2">
              <h3 className="heading-sm text-foreground">{t("sheet.visit")}</h3>
              <div className="grid grid-cols-[1fr_120px] gap-2">
                <DateInput value={l.visitDate} onChange={(v) => run(() => updateListingAction(l.id, { visitDate: v }), { success: v ? t("sheet.visitPlanned") : t("sheet.visitRemoved") })} />
                <TimeInput value={l.visitTime} onChange={(v) => run(() => updateListingAction(l.id, { visitTime: v }))} />
              </div>
            </section>

            <section className="space-y-2">
              <h3 className="heading-sm text-foreground">{t("sheet.notes")}</h3>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                onBlur={() => notes !== (l.notes ?? "") && run(() => updateListingAction(l.id, { notes: notes || null }), { success: t("sheet.notesSaved") })}
                rows={3}
                placeholder={t("sheet.notesPlaceholder")}
              />
              {l.history.length > 0 && (
                <ol className="space-y-1 border-l border-separator pl-3">
                  {[...l.history].reverse().slice(0, 12).map((h, i) => (
                    <li key={i} className="text-xs text-muted-foreground">
                      <span className="tabular-nums">{h.at.slice(0, 10)}</span> · {h.text}
                    </li>
                  ))}
                </ol>
              )}
            </section>

            {l.sources.length > 1 && (
              <section className="space-y-1">
                <h3 className="heading-sm text-foreground">{t("sheet.seenOn")}</h3>
                {l.sources.map((s) => (
                  <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" className="block text-sm text-highlight-600 hover:underline">
                    {s.name}
                  </a>
                ))}
              </section>
            )}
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
