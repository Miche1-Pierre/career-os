"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Copy, ExternalLink, Link2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormField } from "@/components/app/fields";
import { useConfirm } from "@/components/app/confirm";
import { useAppData } from "@/components/app/app-data";
import { useAction } from "@/hooks/use-action";
import { createShareAction, listSharesAction, revokeShareAction } from "@/app/actions/moves";
import { formatISODate } from "@/lib/dates";
import type { ShareLink } from "@/server/db/schema";

type ShareRow = ShareLink & { active: boolean };

const EXPIRY = [
  { value: "7", label: "days7" },
  { value: "30", label: "days30" },
  { value: "90", label: "months3" },
  { value: "none", label: "untilRevoked" },
] as const;

/** Read-only links to the housing shortlist (for the family): create, copy, revoke. */
export function ShareDialog({ moveId, open, onOpenChange }: { moveId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const t = useTranslations("moves.share");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const { dateLocale } = useAppData();
  const [rows, setRows] = useState<ShareRow[] | null>(null);
  const [label, setLabel] = useState(() => t("defaultLabel"));
  const [showSavings, setShowSavings] = useState(false);
  const [expiry, setExpiry] = useState("30");
  // Only read inside the dialog content, which is never server-rendered.
  const origin = typeof window === "undefined" ? "" : window.location.origin;

  const load = useCallback(() => {
    void listSharesAction(moveId).then((r) => r.ok && setRows(r.data as ShareRow[]));
  }, [moveId]);
  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const link = (token: string) => `${origin}/share/${token}`;
  const copy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(link(token));
      toast.success(t("linkCopied"));
    } catch {
      toast.error(t("copyFailed"));
    }
  };
  const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);
  const active = (rows ?? []).filter((r) => r.active);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        {local && (
          <p className="flex gap-2 rounded-xl bg-warning-50 px-3 py-2 text-xs text-warning-700">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span>{t("localWarning")}</span>
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={t("forWhom")} htmlFor="share-label">
            <Input id="share-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} />
          </FormField>
          <FormField label={t("validFor")}>
            <Select value={expiry} onValueChange={setExpiry}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EXPIRY.map((e) => (
                  <SelectItem key={e.value} value={e.value}>
                    {t(e.label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <Switch checked={showSavings} onCheckedChange={setShowSavings} className="mt-0.5" />
          <span>
            {t("showSavings")}
            <span className="block text-xs text-muted-foreground">{t("showSavingsHint")}</span>
          </span>
        </label>
        <Button
          variant="highlight"
          disabled={pending}
          onClick={() =>
            run(() => createShareAction(moveId, { label: label.trim() || null, showSavings, expiresInDays: expiry === "none" ? null : Number(expiry) }), {
              success: t("created"),
              onSuccess: (row) => {
                void copy(row.token);
                load();
              },
            })
          }
        >
          <Link2 /> {t("create")}
        </Button>

        {active.length > 0 && (
          <div className="space-y-2 border-t border-separator pt-3">
            <p className="heading-sm text-foreground">{t("activeLinks")}</p>
            <ul className="space-y-2">
              {active.map((r) => (
                <li key={r.id} className="flex items-end gap-1 text-sm">
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block truncate">
                      {r.label ?? t("linkFallback")} {r.showSavings && <Badge size="sm">{t("savingsVisible")}</Badge>}
                      <span className="ml-1.5 text-xs text-muted-foreground">
                        {t("views", { count: r.viewCount })}
                        {" · "}
                        {r.expiresAt ? t("until", { date: formatISODate(new Date(r.expiresAt).toISOString().slice(0, 10), "medium", dateLocale) }) : t("noLimit")}
                      </span>
                    </span>
                    {/* Shown in full so it can be copied by hand when the clipboard is not available. */}
                    <Input readOnly value={link(r.token)} onFocus={(e) => e.currentTarget.select()} className="h-7 font-mono text-xs" aria-label={t("linkAria")} />
                  </span>
                  <Button size="icon-sm" variant="ghost" onClick={() => copy(r.token)} aria-label={t("copyLink")}>
                    <Copy />
                  </Button>
                  <Button size="icon-sm" variant="ghost" asChild aria-label={tc("open")}>
                    <a href={link(r.token)} target="_blank" rel="noopener noreferrer">
                      <ExternalLink />
                    </a>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      if (await confirm({ title: t("revokeTitle"), description: t("revokeDescription"), confirmLabel: t("revoke"), destructive: true }))
                        run(() => revokeShareAction(r.id), { success: t("revoked"), onSuccess: load });
                    }}
                  >
                    {t("revoke")}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
