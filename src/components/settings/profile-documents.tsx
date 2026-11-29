"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Award, Eye, ExternalLink, FileImage, FileText, GraduationCap, Plus, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DateInput, FormField } from "@/components/app/fields";
import { DocumentDropImport } from "@/components/documents/document-drop-import";
import type { DocumentKind } from "@/lib/constants";
import { DATE_LOCALE, type Locale } from "@/i18n/locales";
import type { Certification } from "@/lib/schemas";
import type { DocumentCard } from "@/server/services/documents";

/** Kinds shown in « Mes documents » (CV, diplomas, certificates), in this order. */
export const PROFILE_DOCUMENT_KINDS: readonly DocumentKind[] = ["CV", "DIPLOMA", "TRANSCRIPT", "CERTIFICATE", "LANGUAGE_CERT"];
const CERTIFICATE_KINDS: readonly DocumentKind[] = ["CERTIFICATE", "LANGUAGE_CERT", "DIPLOMA"];

const IMAGE_EXT = /\.(png|jpe?g|webp|gif)$/i;
const PREVIEW_EXT = /\.(pdf|png|jpe?g|webp|gif|txt|md|csv)$/i;

const fileUrl = (versionId: string) => `/api/files/versions/${versionId}?source=current`;

/** « mai 2024 », "May 2024" for a month-only date (the date pickers show days only). */
function monthText(value: string, locale: Locale) {
  const [y, m] = value.split("-").map(Number);
  return new Intl.DateTimeFormat(DATE_LOCALE[locale], { month: "long", year: "numeric" }).format(new Date(y, (m || 1) - 1, 1));
}
const isMonth = (value: string | null): value is string => !!value && value.length === 7;

/** « expirée » / « expire bientôt » from the expiry date (a month counts until its last day). */
function expiryState(expiresOn: string | null, today = new Date().toISOString().slice(0, 10)): "expired" | "soon" | null {
  if (!expiresOn) return null;
  const end = expiresOn.length === 7 ? `${expiresOn}-31` : expiresOn;
  if (end < today) return "expired";
  const soon = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);
  return end <= soon ? "soon" : null;
}

const EMPTY_CERT: Certification = { name: "", issuer: "", credentialId: "", issuedOn: null, expiresOn: null, documentId: null };

/** The certifications of the profile, each one with its organisme, number, dates and the certificate itself. */
export function CertificationsEditor({ value, onChange, documents }: { value: Certification[]; onChange: (next: Certification[]) => void; documents: DocumentCard[] }) {
  const t = useTranslations("settings.certifications");
  const to = useTranslations("settings");
  const locale = useLocale();
  const update = (i: number, patch: Partial<Certification>) => onChange(value.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const options = [...documents].sort((a, b) => Number(CERTIFICATE_KINDS.includes(b.kind)) - Number(CERTIFICATE_KINDS.includes(a.kind)));
  return (
    <div className="space-y-3">
      {value.length === 0 && <p className="copy-sm text-muted-foreground">{t("empty")}</p>}
      {value.map((c, i) => {
        const state = expiryState(c.expiresOn);
        const doc = c.documentId ? documents.find((d) => d.id === c.documentId) : null;
        return (
          <div key={i} className="space-y-3 rounded-xl border border-border p-3">
            <div className="flex items-start gap-2">
              <Award className="mt-2 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <div className="grid min-w-0 flex-1 gap-3 @lg:grid-cols-2">
                <FormField label={t("name")} htmlFor={`cert-${i}-name`}>
                  <Input id={`cert-${i}-name`} value={c.name} onChange={(e) => update(i, { name: e.target.value })} placeholder={t("namePlaceholder")} />
                </FormField>
                <FormField label={t("issuer")} htmlFor={`cert-${i}-issuer`}>
                  <Input id={`cert-${i}-issuer`} value={c.issuer} onChange={(e) => update(i, { issuer: e.target.value })} placeholder={t("issuerPlaceholder")} />
                </FormField>
                <FormField label={t("credential")} htmlFor={`cert-${i}-id`}>
                  <Input id={`cert-${i}-id`} value={c.credentialId} onChange={(e) => update(i, { credentialId: e.target.value })} placeholder={to("optional")} />
                </FormField>
                <FormField label={t("document")} htmlFor={`cert-${i}-doc`}>
                  <div className="flex items-center gap-1.5">
                    <Select value={c.documentId ?? "none"} onValueChange={(v) => update(i, { documentId: v === "none" ? null : v })}>
                      <SelectTrigger id={`cert-${i}-doc`} className="min-w-0 flex-1">
                        <SelectValue placeholder={t("none")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">{t("none")}</SelectItem>
                        {c.documentId && !doc && <SelectItem value={c.documentId}>{t("missing")}</SelectItem>}
                        {options.map((d) => (
                          <SelectItem key={d.id} value={d.id}>
                            {d.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {doc?.versionId && (
                      <Button variant="ghost" size="icon-sm" asChild>
                        <a href={fileUrl(doc.versionId)} target="_blank" rel="noopener noreferrer" aria-label={t("open", { name: doc.name })}>
                          <ExternalLink />
                        </a>
                      </Button>
                    )}
                  </div>
                </FormField>
                <FormField label={t("issued")} htmlFor={`cert-${i}-issued`}>
                  <DateInput id={`cert-${i}-issued`} value={c.issuedOn} onChange={(d) => update(i, { issuedOn: d })} />
                </FormField>
                <FormField
                  label={t("expires")}
                  htmlFor={`cert-${i}-expires`}
                  hint={state === "expired" ? <span className="text-warning-700">{t("expired")}</span> : state === "soon" ? <span className="text-warning-700">{t("soon")}</span> : t("noExpiry")}
                >
                  <DateInput id={`cert-${i}-expires`} value={c.expiresOn} onChange={(d) => update(i, { expiresOn: d })} />
                </FormField>
              </div>
              <Button variant="ghost" size="icon-sm" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label={c.name ? t("remove", { name: c.name }) : t("removeThis")}>
                <Trash2 />
              </Button>
            </div>
            {(isMonth(c.issuedOn) || isMonth(c.expiresOn)) && (
              <p className="pl-6 copy-xs text-muted-foreground">
                {isMonth(c.issuedOn) && t("issuedMonth", { month: monthText(c.issuedOn, locale) })} {isMonth(c.expiresOn) && t("validUntil", { month: monthText(c.expiresOn, locale) })}
              </p>
            )}
          </div>
        );
      })}
      <Button variant="outline" size="sm" onClick={() => onChange([...value, { ...EMPTY_CERT }])}>
        <Plus /> {t("add")}
      </Button>
    </div>
  );
}

/** Cards of the CVs, diplomas and certificates of the library, with a preview; files can be added right here. */
export function MyDocuments({ documents, maxUploadMb }: { documents: DocumentCard[]; maxUploadMb: number }) {
  const t = useTranslations("settings.myDocuments");
  const tc = useTranslations("common");
  const tk = useTranslations("labels.documentKind");
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [preview, setPreview] = useState<DocumentCard | null>(null);
  const cards = documents
    .filter((d) => PROFILE_DOCUMENT_KINDS.includes(d.kind))
    .sort((a, b) => PROFILE_DOCUMENT_KINDS.indexOf(a.kind) - PROFILE_DOCUMENT_KINDS.indexOf(b.kind));

  return (
    <>
      {cards.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl bg-muted-background px-4 py-8 text-center">
          <GraduationCap className="size-6 text-faint" aria-hidden />
          <p className="max-w-sm copy-sm text-muted-foreground">{t("empty")}</p>
          <Button variant="outline" onClick={() => setAdding(true)}>
            <Upload /> {t("add")}
          </Button>
        </div>
      ) : (
        <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Upload /> {t("add")}
          </Button>
          <Button variant="ghost" size="sm" asChild>
            <Link href="/documents">{t("all")}</Link>
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-3 @lg:grid-cols-3">
          {cards.map((d) => {
            const name = d.fileName ?? "";
            const image = d.versionId && IMAGE_EXT.test(name);
            const canPreview = d.versionId && PREVIEW_EXT.test(name);
            return (
              <div key={d.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-background">
                <button
                  type="button"
                  disabled={!canPreview}
                  onClick={() => setPreview(d)}
                  className="relative flex h-28 items-center justify-center bg-muted-background enabled:hover:bg-hover disabled:cursor-default"
                  aria-label={canPreview ? t("previewOf", { name: d.name }) : d.name}
                >
                  {image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- served by the app itself, any size
                    <img src={fileUrl(d.versionId!)} alt="" loading="lazy" className="size-full object-cover" />
                  ) : (
                    <span className="flex flex-col items-center gap-1 text-faint">
                      {IMAGE_EXT.test(name) ? <FileImage className="size-8" aria-hidden /> : <FileText className="size-8" aria-hidden />}
                      {/\.pdf$/i.test(name) && <span className="text-[10px] font-semibold tracking-wide">PDF</span>}
                    </span>
                  )}
                </button>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-2.5">
                  <p className="truncate label-sm text-foreground" title={d.name}>
                    {d.name}
                  </p>
                  <span className="w-fit rounded-full bg-highlight-50 px-2 py-0.5 text-xs text-highlight-700">{tk(d.kind)}</span>
                  <div className="mt-auto flex flex-wrap gap-1 pt-1">
                    {canPreview && (
                      <Button size="xs" variant="ghost" onClick={() => setPreview(d)}>
                        <Eye /> {t("preview")}
                      </Button>
                    )}
                    {d.versionId && (
                      <Button size="xs" variant="ghost" asChild>
                        <a href={canPreview ? fileUrl(d.versionId) : `/api/files/versions/${d.versionId}?download=1`} target={canPreview ? "_blank" : undefined} rel="noopener noreferrer">
                          <ExternalLink /> {tc("open")}
                        </a>
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        </>
      )}

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{t("dialogTitle")}</DialogTitle>
            <DialogDescription>{t("dialogDescription")}</DialogDescription>
          </DialogHeader>
          <DocumentDropImport maxUploadMb={maxUploadMb} onAdded={() => router.refresh()} />
        </DialogContent>
      </Dialog>

      <Dialog open={!!preview} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle className="truncate pr-8">{preview?.name}</DialogTitle>
            <DialogDescription>{preview ? tk(preview.kind) : ""}</DialogDescription>
          </DialogHeader>
          {preview?.versionId &&
            (IMAGE_EXT.test(preview.fileName ?? "") ? (
              // eslint-disable-next-line @next/next/no-img-element -- served by the app itself, any size
              <img src={fileUrl(preview.versionId)} alt={preview.name} className="max-h-[70vh] w-full rounded-lg object-contain" />
            ) : (
              <iframe title={t("previewOf", { name: preview.name })} src={fileUrl(preview.versionId)} className="h-[70vh] w-full rounded-lg border border-border" />
            ))}
        </DialogContent>
      </Dialog>
    </>
  );
}
