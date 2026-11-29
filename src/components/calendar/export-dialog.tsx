"use client";

import { useLocale, useTranslations } from "next-intl";
import { CalendarArrowUp, Download, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { icsFileLabel, icsFileName } from "@/lib/ics";
import { UiLabel } from "./ui-label";

const DOWNLOAD_HREF = "/api/v1/calendar.ics?download=1";

function DownloadButton() {
  const t = useTranslations("calendar.export");
  const locale = useLocale();
  return (
    <Button variant="highlight" size="sm" asChild className="mt-2">
      <a href={DOWNLOAD_HREF} download={icsFileName(locale)}>
        <Download /> {t("download")}
      </a>
    </Button>
  );
}

function Steps({ children }: { children: React.ReactNode }) {
  return <ol className="space-y-3">{children}</ol>;
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-highlight-50 text-xs font-semibold text-highlight-700 tabular-nums">{n}</span>
      <div className="min-w-0 pt-0.5 copy-sm text-foreground">{children}</div>
    </li>
  );
}

/** Shown in the steps: what the user clicks in the other app (the menus are named as each app shows them). */
const ui = (chunks: React.ReactNode) => <UiLabel>{chunks}</UiLabel>;

/**
 * « Ajouter à mon agenda »: Career OS's events as a file to import into Google Agenda, Outlook or Apple Calendrier,
 * with the steps of each app. The app runs on the user's computer, so the other apps cannot subscribe to it: the file
 * is a snapshot, imported again to update.
 */
export function ExportCalendarDialog() {
  const t = useTranslations("calendar.export");
  const locale = useLocale();
  const file = icsFileLabel(locale);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <CalendarArrowUp /> {t("button")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="google">
          <TabsList className="w-full">
            {/* i18n-ignore: app names, the same in every language */}
            <TabsTrigger value="google">Google</TabsTrigger>
            {/* i18n-ignore: app names, the same in every language */}
            <TabsTrigger value="outlook">Outlook</TabsTrigger>
            {/* i18n-ignore: app names, the same in every language */}
            <TabsTrigger value="apple">Apple</TabsTrigger>
            <TabsTrigger value="other">{t("other")}</TabsTrigger>
          </TabsList>
          <TabsContent value="google" className="pt-3">
            <Steps>
              <Step n={1}>
                {t("step1")}
                <DownloadButton />
              </Step>
              <Step n={2}>{t.rich("google2", { b: ui })}</Step>
              <Step n={3}>{t.rich("google3", { b: ui })}</Step>
              <Step n={4}>{t.rich("google4", { b: ui, file })}</Step>
            </Steps>
          </TabsContent>
          <TabsContent value="outlook" className="pt-3">
            <Steps>
              <Step n={1}>
                {t("step1")}
                <DownloadButton />
              </Step>
              <Step n={2}>{t.rich("outlook2", { b: ui })}</Step>
              <Step n={3}>{t.rich("outlook3", { b: ui })}</Step>
              <Step n={4}>{t.rich("outlook4", { b: ui, file })}</Step>
            </Steps>
            <p className="mt-3 copy-xs text-muted-foreground">{t("outlookDesktop")}</p>
          </TabsContent>
          <TabsContent value="apple" className="pt-3">
            <Steps>
              <Step n={1}>
                {t("step1")}
                <DownloadButton />
              </Step>
              <Step n={2}>{t.rich("apple2", { b: ui })}</Step>
              <Step n={3}>{t("apple3")}</Step>
            </Steps>
            <p className="mt-3 copy-xs text-muted-foreground">{t.rich("iphone", { b: ui })}</p>
          </TabsContent>
          <TabsContent value="other" className="pt-3">
            <Steps>
              <Step n={1}>
                {t("step1")}
                <DownloadButton />
              </Step>
              <Step n={2}>{t.rich("other2", { b: ui, file })}</Step>
            </Steps>
            <p className="mt-3 copy-xs text-muted-foreground">{t("otherDoubleClick")}</p>
          </TabsContent>
        </Tabs>
        <div className="flex gap-2 rounded-xl bg-muted-background px-3 py-2.5 copy-xs text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          <div className="space-y-1">
            <p>{t("snapshot")}</p>
            <p>{t("tip")}</p>
            <p>{t("single")}</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
