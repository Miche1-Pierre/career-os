"use client";

/**
 * Shown in the chat when the assistant offers to connect an account (tool connection_request), in the same style as
 * the cards of Paramètres → Connexions: the service's logo, one plain sentence, « Connecter … » (the sign-in window,
 * or the mailbox form), then « Continuer » once it is connected so the assistant can go on. The password and the
 * sign-in never go through the assistant.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { connectionsOverviewAction } from "@/app/actions/connections";
import { connector, MAIL_PROVIDER_IDS, visibleConnectors, type MailProviderId } from "@/lib/connections";
import type { ConnectionsOverview } from "@/server/services/connections";
import { ConnectorLogo } from "./brand-icon";
import { MailDialog } from "./mail-dialog";
import { useConnectionEvents, useStartConnection } from "./use-connect";

export function ConnectCard({ target, mailProvider, onContinue, canContinue }: { target: string; mailProvider: string | null; onContinue: (text: string) => void; canContinue: boolean }) {
  const t = useTranslations("connections.chat.card");
  const tc = useTranslations("connections.catalog");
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
  useConnectionEvents(
    () => void refresh(),
    () => void refresh(),
  );
  const { start, pending } = useStartConnection(
    () => void refresh(),
    () => void refresh(),
  );

  // A service this installation does not offer (Gmail without its own Google access): Gmail as a mailbox.
  const service = connector(target);
  const offered = !!service && overview !== null && visibleConnectors(overview.availability).some((c) => c.id === service.id);
  const asMail = target === "mail" || (!!service && overview !== null && !offered);
  const provider = (asMail && target === "gmail" ? "gmail" : mailProvider && (MAIL_PROVIDER_IDS as readonly string[]).includes(mailProvider) ? mailProvider : null) as MailProviderId | null;
  const connection = overview?.connections.find((c) => (asMail ? c.kind === "imap" : c.kind === "mcp" && c.preset === target)) ?? null;
  const connected = connection?.status === "connected";
  const name = asMail ? null : (service?.name ?? target);
  const outlook = asMail && provider === "outlook";

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-separator bg-background p-3.5">
      <div className="flex items-start gap-3">
        {connected ? (
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-success-50 text-success-700">
            <Check className="size-5" />
          </span>
        ) : (
          <ConnectorLogo id={asMail ? (provider && provider !== "other" ? provider : "mail") : target} />
        )}
        <div className="min-w-0 flex-1">
          <p className="heading-sm text-foreground">
            {connected ? (name ? t("connected", { name }) : t("mailConnected")) : outlook ? t("outlookTitle") : name ? t("title", { name }) : t("mailTitle")}
          </p>
          {!connected && <p className="copy-xs text-muted-foreground">{asMail ? tc("mail.description") : service ? tc(`${service.id}.description`) : t("description")}</p>}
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
        <Link href={`/settings/connections${!asMail && service ? `?connect=${service.id}` : ""}`} className="copy-xs text-muted-foreground hover:text-foreground hover:underline">
          {t("manage")}
        </Link>
      </div>
      {asMail && <MailDialog open={mailOpen} onOpenChange={setMailOpen} initialProvider={provider} onConnected={(_c, o) => setOverview(o)} />}
    </div>
  );
}
