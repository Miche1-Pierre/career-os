"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ChevronDown, FileUp, Link2, Lock, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormField } from "@/components/app/fields";
import { CALENDAR_MAX_BYTES, isCalendarErrorCode, nextCalendarColor } from "@/lib/calendar-sync";
import type { CalendarSourceView } from "@/server/services/calendar-sources";
import { ColorSwatches } from "./color-swatches";
import { UiLabel } from "./ui-label";

const ui = (chunks: React.ReactNode) => <UiLabel className="text-foreground">{chunks}</UiLabel>;

/** One « where do I find the address? » section (native disclosure: no height animation to measure). */
function Help({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group border-b border-separator last:border-b-0">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-2.5 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-1 pb-3 copy-sm text-muted-foreground">{children}</div>
    </details>
  );
}

/**
 * « Ajouter un agenda »: the private address of an existing calendar (refreshed on its own) or a calendar file
 * (copied once). Name and color are optional: the calendar's own name and a free color are used otherwise.
 */
export function AddCalendarDialog({ open, onOpenChange, usedColors }: { open: boolean; onOpenChange: (open: boolean) => void; usedColors: string[] }) {
  const t = useTranslations("calendar.add");
  const te = useTranslations("calendar.errors");
  const tc = useTranslations("common");
  const router = useRouter();
  const [mode, setMode] = useState<"url" | "file">("url");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState(() => nextCalendarColor(usedColors));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const added = (c: CalendarSourceView) =>
    c.eventCount === 0 ? t("addedEmpty", { name: c.name }) : c.eventCount === 1 ? t("addedOne", { name: c.name }) : t("addedMany", { name: c.name, count: c.eventCount });

  const reset = () => {
    setUrl("");
    setFile(null);
    setName("");
    setError(null);
    setColor(nextCalendarColor(usedColors));
  };
  const close = (next: boolean) => {
    if (!next && busy) return;
    onOpenChange(next);
    if (!next) reset();
  };
  const finish = (calendar: CalendarSourceView) => {
    toast.success(added(calendar));
    onOpenChange(false);
    reset();
  };

  /**
   * Both ways go through the REST route, in the request body: a Server Action's arguments are written to the
   * development server's log, and the address is a secret.
   */
  const send = async (body: BodyInit, headers: HeadersInit | undefined, fallback: string) => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/v1/calendars", { method: "POST", body, headers });
      const json = (await res.json().catch(() => null)) as { data?: CalendarSourceView; error?: { message?: string; details?: { reason?: unknown } } } | null;
      if (!res.ok || !json?.data) {
        // Known reasons are worded here, in the interface language; other messages come as the server wrote them.
        const reason = json?.error?.details?.reason;
        setError(isCalendarErrorCode(reason) ? (body instanceof FormData && reason === "NOT_CALENDAR" ? t("fileNotCalendar") : te(reason)) : (json?.error?.message ?? fallback));
        return;
      }
      finish(json.data);
      router.refresh();
    } catch {
      setError(fallback);
    } finally {
      setBusy(false);
    }
  };

  const submitUrl = () => {
    if (!url.trim()) {
      setError(t("pasteAddress"));
      return;
    }
    void send(JSON.stringify({ url, name: name.trim() || null, color }), { "content-type": "application/json" }, t("urlUnreadable"));
  };

  const submitFile = () => {
    if (!file) {
      setError(t("chooseFile"));
      return;
    }
    if (file.size > CALENDAR_MAX_BYTES) {
      setError(t("tooLarge"));
      return;
    }
    const body = new FormData();
    body.set("file", file);
    if (name.trim()) body.set("name", name.trim());
    body.set("color", color);
    void send(body, undefined, t("fileUnreadable"));
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <Tabs
          value={mode}
          onValueChange={(v) => {
            setMode(v as "url" | "file");
            setError(null);
          }}
        >
          <TabsList className="w-full">
            <TabsTrigger value="url">
              <Link2 /> {t("withAddress")}
            </TabsTrigger>
            <TabsTrigger value="file">
              <FileUp /> {t("withFile")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="url" className="space-y-3 pt-3">
            <div className="surface px-3">
              <Help title={t("googleTitle")}>
                <p>{t.rich("google1", { b: ui })}</p>
                <p>{t.rich("google2", { b: ui })}</p>
              </Help>
              <Help title={t("outlookTitle")}>
                <p>{t.rich("outlook1", { b: ui })}</p>
                <p>{t.rich("outlook2", { b: ui })}</p>
              </Help>
              <Help title={t("appleTitle")}>
                <p>{t("apple1")}</p>
                <p>{t.rich("apple2", { b: ui })}</p>
              </Help>
            </div>
            <FormField label={t("address")} htmlFor="calendar-url">
              <Input
                id="calendar-url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submitUrl()}
                placeholder={t("addressPlaceholder")}
                autoComplete="off"
                spellCheck={false}
                inputMode="url"
              />
            </FormField>
            <p className="flex gap-2 copy-xs text-muted-foreground">
              <Lock className="mt-0.5 size-3.5 shrink-0" />
              <span>{t("privacy")}</span>
            </p>
          </TabsContent>
          <TabsContent value="file" className="space-y-3 pt-3">
            <p className="copy-sm text-muted-foreground">{t("fileIntro")}</p>
            <input
              ref={fileInput}
              type="file"
              accept=".ics,.ical,.icalendar,text/calendar"
              className="sr-only"
              tabIndex={-1}
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setError(null);
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
                <FileUp /> {t("chooseFileButton")}
              </Button>
              <span className="min-w-0 truncate copy-sm text-muted-foreground">{file ? file.name : t("noFile")}</span>
            </div>
          </TabsContent>
        </Tabs>
        <div className="grid gap-3">
          <FormField label={t("name")} htmlFor="calendar-name" hint={t("nameHint")}>
            <Input id="calendar-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={t("namePlaceholder")} />
          </FormField>
          <FormField label={t("color")}>
            <ColorSwatches value={color} onChange={setColor} />
          </FormField>
        </div>
        {error && (
          <p role="alert" className="flex gap-2 rounded-xl bg-warning-50 px-3 py-2 copy-sm text-warning-700">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => close(false)} disabled={busy}>
            {tc("cancel")}
          </Button>
          <Button variant="highlight" onClick={() => (mode === "url" ? submitUrl() : submitFile())} disabled={busy}>
            {busy ? t("reading") : t("submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
