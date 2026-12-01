"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { ExternalLink, Mail, PackageCheck, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormField } from "@/components/app/fields";
import { SectionHeader } from "@/components/app/sparkle";
import { useAction } from "@/hooks/use-action";
import { applyWithKitAction, updateKitAction } from "@/app/actions/opportunities";
import { KIT_CHANNELS, kitMissing, parseKit, type KitChannel } from "@/lib/kit";
import type { OpportunityDetail } from "@/server/services/opportunities";
import type { VersionOption } from "./detail-documents";
import { EmailDialog } from "./email-dialog";
import { CV_SECTION_HREF } from "@/lib/documents-catalog";

const NONE = "__none__";

/** Application kit: CV version, letter, channel and link, message, then "J'ai postulé". */
export function DetailKit({ opp, versions }: { opp: OpportunityDetail; versions: VersionOption[] }) {
  const t = useTranslations();
  const { run, pending } = useAction();
  const kit = parseKit(opp.details) ?? {};
  const [url, setUrl] = useState(kit.applyUrl ?? opp.url ?? "");
  const [emailOpen, setEmailOpen] = useState(false);
  // The current version of each CV and letter; an older one already chosen stays listed (with its number).
  const cvs = versions.filter((v) => v.kind === "CV" && (v.latest || v.versionId === kit.cvVersionId));
  const letters = versions.filter((v) => v.kind === "COVER_LETTER" && (v.latest || v.versionId === kit.letterVersionId));
  const missing = kitMissing({ ...kit, applyUrl: kit.applyUrl ?? (opp.url || null) });
  const save = (patch: Record<string, unknown>) => run(() => updateKitAction(opp.id, patch));
  const label = (v: VersionOption) => (v.latest ? v.documentName : `${v.documentName} · v${v.version}`);

  return (
    <section className="space-y-3">
      <SectionHeader
        title={t("applications.kit.title")}
        icon={PackageCheck}
        description={missing.length ? t("applications.kit.missing", { items: missing.map((m) => t(`applications.kit.missingItem.${m}`)).join(", ") }) : t("applications.kit.ready")}
      />
      <div className="@container surface space-y-3 px-4 py-4">
        <div className="grid gap-3 @xl:grid-cols-2">
          <FormField label={t("applications.kit.cv")} hint={cvs.length ? undefined : t("applications.kit.noCv")}>
            <Select value={kit.cvVersionId ?? NONE} onValueChange={(v) => save({ cvVersionId: v === NONE ? null : v })}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder={t("applications.kit.chooseVersion")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t("applications.kit.none")}</SelectItem>
                {cvs.map((v) => (
                  <SelectItem key={v.versionId} value={v.versionId}>
                    {label(v)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label={t("applications.kit.letter")}>
            <Select value={kit.letterVersionId ?? NONE} onValueChange={(v) => save({ letterVersionId: v === NONE ? null : v })}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder={t("applications.kit.noneLetter")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t("applications.kit.noneLetter")}</SelectItem>
                {letters.map((v) => (
                  <SelectItem key={v.versionId} value={v.versionId}>
                    {label(v)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label={t("applications.kit.channel")}>
            <Select value={kit.channel ?? NONE} onValueChange={(v) => save({ channel: v === NONE ? null : (v as KitChannel) })}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder={t("applications.kit.choose")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t("applications.kit.notChosen")}</SelectItem>
                {KIT_CHANNELS.map((c) => (
                  <SelectItem key={c} value={c}>
                    {t(`labels.kitChannel.${c}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label={t("applications.kit.applyLink")}>
            <Input value={url} onChange={(e) => setUrl(e.target.value)} onBlur={() => url !== (kit.applyUrl ?? opp.url ?? "") && save({ applyUrl: url.trim() || null })} placeholder="https://…" />
          </FormField>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-separator pt-3">
          <Button size="sm" variant="ghost" asChild>
            <Link href={CV_SECTION_HREF}>{t("applications.kit.generateCv")}</Link>
          </Button>
          <Button size="sm" variant="outline" onClick={() => setEmailOpen(true)}>
            <Mail /> {t("applications.kit.prepareMessage")}
          </Button>
          {url && /^https?:\/\//.test(url) && (
            <Button size="sm" variant="outline" asChild>
              <a href={url} target="_blank" rel="noopener noreferrer">
                <ExternalLink /> {t("applications.kit.openLink")}
              </a>
            </Button>
          )}
          <Button size="sm" className="ml-auto" disabled={pending} onClick={() => run(() => applyWithKitAction(opp.id), { success: (d) => (d.changed ? `${d.from} → ${d.to}` : t("applications.kit.alreadyApplied")) })}>
            <Send /> {t("applications.kit.applied")}
          </Button>
        </div>
      </div>
      {emailOpen && <EmailDialog opportunityId={opp.id} open={emailOpen} onOpenChange={setEmailOpen} />}
    </section>
  );
}
