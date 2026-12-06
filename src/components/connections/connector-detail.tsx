"use client";

/**
 * Detail of a service in Paramètres → Connexions (a side panel, as in Claude Desktop): what Career OS reads there in
 * plain words, that it never sends, deletes or moves anything, and once connected, the account, the state and one
 * switch per feature given to the assistant.
 */
import { useFormatter, useTranslations } from "next-intl";
import { Check, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { Connector } from "@/lib/connections";
import type { ConnectionToolView, ConnectionView } from "@/server/services/connections";
import { cn } from "@/lib/utils";
import { ConnectorLogo } from "./brand-icon";

type Tone = "ok" | "todo" | "off";
export const toneOf = (c: ConnectionView | null | undefined): Tone => (!c ? "off" : c.status === "connected" ? "ok" : "todo");

export function StatusChip({ tone, className }: { tone: Tone; className?: string }) {
  const t = useTranslations("connections.settings.status");
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1.5 rounded-[7px] px-1.5 label-xs",
        tone === "ok" ? "bg-success-50 text-success-700" : tone === "todo" ? "bg-warning-50 text-warning-700" : "bg-muted-background text-muted-foreground",
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", tone === "ok" ? "bg-success-500" : tone === "todo" ? "bg-warning-500" : "bg-muted-foreground/50")} aria-hidden />
      {tone === "ok" ? t("connected") : tone === "todo" ? t("needs_reconnect") : t("off")}
    </span>
  );
}

/** « notion-search » → « Search », « get_thread » → « Get thread ». */
function humanize(name: string, prefix?: string) {
  let words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[\s_-]+/).filter(Boolean);
  if (prefix && words[0]?.toLowerCase() === prefix.toLowerCase() && words.length > 1) words = words.slice(1);
  const text = words.join(" ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function useToolLabel() {
  const t = useTranslations("connections.toolLabels");
  return (tool: Pick<ConnectionToolView, "name" | "title">, prefix?: string) => (t.has(tool.name as never) ? t(tool.name as never) : (tool.title ?? humanize(tool.name, prefix)));
}

export interface DetailTarget {
  /** Logo id (a catalog id, a mail service, « mail » or « custom »). */
  logo: string;
  name: string;
  description: string;
  reads: string;
  /** The service asks its own default access (the note about a wider access is shown). */
  wideAccess: boolean;
  /** Prefix of its tools (to name them without the service's name). */
  prefix?: string;
  /** Can prepare drafts. */
  drafts: boolean;
  connector: Connector | null;
}

export function ConnectorDetailSheet({
  open,
  onOpenChange,
  target,
  connection,
  busy,
  onConnect,
  onReconnect,
  onCheck,
  onDisconnect,
  onToggleTool,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: DetailTarget | null;
  connection: ConnectionView | null;
  busy: boolean;
  onConnect: () => void;
  onReconnect: () => void;
  onCheck: () => void;
  onDisconnect: () => void;
  onToggleTool: (tool: string, enabled: boolean) => void;
}) {
  const t = useTranslations("connections.settings");
  const format = useFormatter();
  const toolLabel = useToolLabel();
  const tone = toneOf(connection);
  const drafts = target?.drafts || !!connection?.tools.some((tool) => tool.draft);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        {target && (
          <>
            <SheetHeader className="gap-3 border-b border-separator p-5 pr-12">
              <div className="flex items-center gap-3">
                <ConnectorLogo id={target.logo} size="lg" />
                <div className="min-w-0 flex-1">
                  <SheetTitle className="heading-lg truncate">{target.name}</SheetTitle>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <StatusChip tone={tone} />
                    {connection && <span className="truncate copy-xs text-muted-foreground">{connection.account ? t("account", { account: connection.account }) : t("accountUnknown")}</span>}
                  </div>
                </div>
              </div>
              <SheetDescription className="copy-sm text-muted-foreground">{target.description}</SheetDescription>
            </SheetHeader>

            <div className="space-y-6 p-5">
              {connection?.lastError && <p className="rounded-xl bg-warning-50 px-3 py-2 copy-xs text-warning-700">{t("lastError", { error: connection.lastError })}</p>}

              <section className="space-y-2.5">
                <h3 className="heading-sm text-foreground">{t("detail.canDo")}</h3>
                <ul className="space-y-2 copy-sm text-foreground">
                  <li className="flex gap-2.5">
                    <Check className="mt-0.5 size-4 shrink-0 text-success-600" aria-hidden />
                    <span>{target.reads}</span>
                  </li>
                  {drafts && (
                    <li className="flex gap-2.5">
                      <Check className="mt-0.5 size-4 shrink-0 text-success-600" aria-hidden />
                      <span>{t("detail.drafts")}</span>
                    </li>
                  )}
                  <li className="flex gap-2.5">
                    <ShieldCheck className="mt-0.5 size-4 shrink-0 text-highlight-600" aria-hidden />
                    <span>{t("detail.never")}</span>
                  </li>
                </ul>
                {target.wideAccess && <p className="copy-xs text-muted-foreground">{t("detail.wider", { name: target.name })}</p>}
              </section>

              {connection ? (
                <section className="space-y-2.5">
                  <div>
                    <h3 className="heading-sm text-foreground">{t("detail.tools")}</h3>
                    <p className="copy-xs text-muted-foreground">{t("detail.toolsHint")}</p>
                  </div>
                  {connection.tools.length === 0 ? (
                    <p className="copy-xs text-muted-foreground">{t("detail.noTools")}</p>
                  ) : (
                    <ul className="surface-list">
                      {connection.tools.map((tool) => {
                        const label = toolLabel(tool, target.prefix);
                        return (
                          <li key={tool.name} className="flex items-center gap-3 px-3.5 py-2.5">
                            <div className="min-w-0 flex-1">
                              <p className="flex items-center gap-1.5 copy-sm text-foreground">
                                <span className="truncate">{label}</span>
                                {tool.draft && <span className="shrink-0 rounded-[6px] bg-info-50 px-1.5 label-xs text-info-700">{t("detail.draft")}</span>}
                              </p>
                              {tool.description && (
                                <p className="line-clamp-1 copy-xs text-muted-foreground" title={tool.description}>
                                  {tool.description}
                                </p>
                              )}
                            </div>
                            <Switch checked={tool.enabled} disabled={busy} onCheckedChange={(v) => onToggleTool(tool.name, v)} aria-label={t("detail.toolSwitch", { name: label })} />
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <p className="copy-xs text-faint">{t("detail.since", { date: format.dateTime(new Date(connection.createdAt), { dateStyle: "long" }) })}</p>
                </section>
              ) : (
                <p className="copy-xs text-muted-foreground">{t("detail.signIn")}</p>
              )}
            </div>

            <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-separator p-4">
              {!connection ? (
                <Button variant="highlight" disabled={busy} onClick={onConnect}>
                  {busy && <Loader2 className="animate-spin" />} {t("connect")}
                </Button>
              ) : (
                <>
                  {connection.status === "needs_reconnect" && (
                    <Button variant="highlight" disabled={busy} onClick={onReconnect}>
                      {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} {t("reconnect")}
                    </Button>
                  )}
                  <Button variant="outline" disabled={busy} onClick={onCheck}>
                    {t("check")}
                  </Button>
                  <Button variant="ghost-secondary" className="ml-auto" disabled={busy} onClick={onDisconnect}>
                    {t("disconnect")}
                  </Button>
                </>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
