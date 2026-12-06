"use client";

/**
 * Shown in the chat when the assistant offers to connect an account (tool connection_request): a « Connecter … »
 * button that opens the sign-in window (online tools) or the mailbox form, then « Continuer » once it is connected,
 * so the assistant can go on. The password and the sign-in never go through the assistant.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { connectionsOverviewAction } from "@/app/actions/connections";
import { MAIL_PROVIDER_IDS, remotePreset, type MailProviderId } from "@/lib/connections";
import type { ConnectionsOverview } from "@/server/services/connections";
import { BrandIcon } from "./brand-icon";
import { MailDialog } from "./mail-dialog";
import { useConnectionEvents, useStartConnection } from "./use-connect";

export function ConnectCard({ target, mailProvider, onContinue, canContinue }: { target: string; mailProvider: string | null; onContinue: (text: string) => void; canContinue: boolean }) {
  const t = useTranslations("connections.chat.card");
  const [overview, setOverview] = useState<ConnectionsOverview | null>(null);
  const [mailOpen, setMailOpen] = useState(false);
  const [continued, setContinued] = useState(false);

  const refresh = useCallback(async () => {
    const result = await connectionsOverviewAction().catch(() => null);
    if (result?.ok) setOverview(result.data);
  }, []);
  useEffect(() => {
    let alive = true;
    connectionsOverviewAction()
      .then((result) => {
        if (alive && result.ok) setOverview(result.data);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  useConnectionEvents(() => void refresh(), () => void refresh());
  const { start, pending } = useStartConnection(() => void refresh());

  // Gmail's own connection needs a Google access on this installation; else Gmail as a mailbox.
  const preset = remotePreset(target);
  const asMail = target === "mail" || (preset?.needsGoogleClient && overview !== null && !overview.google.configured);
  const provider = (asMail && target === "gmail" ? "gmail" : mailProvider && (MAIL_PROVIDER_IDS as readonly string[]).includes(mailProvider) ? mailProvider : null) as MailProviderId | null;
  const connection = overview?.connections.find((c) => (asMail ? c.kind === "imap" : c.kind === "mcp" && c.preset === target)) ?? null;
  const connected = connection?.status === "connected";
  const name = asMail ? null : (preset?.name ?? target);

  return (
    <div className="surface flex flex-col gap-3 p-3.5">
      <div className="flex items-start gap-3">
        <span className={connected ? "flex size-9 shrink-0 items-center justify-center rounded-xl bg-success-50 text-success-700" : "flex size-9 shrink-0 items-center justify-center rounded-xl bg-background text-muted-foreground"}>
          {connected ? <Check className="size-4.5" /> : <BrandIcon id={asMail ? (provider === "gmail" ? "gmail" : "mail") : target} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="heading-sm text-foreground">{connected ? (name ? t("connected", { name }) : t("mailConnected")) : name ? t("title", { name }) : t("mailTitle")}</p>
          {!connected && <p className="copy-xs text-muted-foreground">{t("description")}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {overview === null ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        ) : connected ? (
          !continued &&
          canContinue && (
            <Button
              size="sm"
              variant="highlight"
              onClick={() => {
                setContinued(true);
                onContinue(t("continueMessage"));
              }}
            >
              {t("continue")}
            </Button>
          )
        ) : asMail ? (
          <Button size="sm" variant="highlight" onClick={() => setMailOpen(true)}>
            {t("mailButton")}
          </Button>
        ) : (
          <Button size="sm" variant="highlight" disabled={pending !== null} onClick={() => void start(connection ? { connectionId: connection.id } : { preset: target }, target)}>
            {pending !== null && <Loader2 className="animate-spin" />} {t("button", { name: name ?? target })}
          </Button>
        )}
        <Link href="/settings/connections" className="copy-xs text-muted-foreground hover:text-foreground hover:underline">
          {t("manage")}
        </Link>
      </div>
      {asMail && <MailDialog open={mailOpen} onOpenChange={setMailOpen} initialProvider={provider} onConnected={(_c, o) => setOverview(o)} />}
    </div>
  );
}
