"use client";

/**
 * Paramètres → Connexions: the user's mailbox and online tools the assistant can look in when asked (whichever
 * assistant is in use). Plain words only: « connexion », « autoriser l'accès », « compte ».
 */
import { useCallback, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { ChevronRight, ExternalLink, Globe, Loader2, Lock, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { FormField } from "@/components/app/fields";
import { useConfirm } from "@/components/app/confirm";
import { useAction } from "@/hooks/use-action";
import { checkConnectionAction, connectionsOverviewAction, disconnectConnectionAction, saveGoogleClientAction } from "@/app/actions/connections";
import { MAIL_PROVIDER_IDS, mailProvider, REMOTE_PRESETS, type MailProviderId, type RemotePreset } from "@/lib/connections";
import type { ConnectionsOverview, ConnectionView } from "@/server/services/connections";
import { cn } from "@/lib/utils";
import { BrandIcon } from "@/components/connections/brand-icon";
import { MailDialog } from "@/components/connections/mail-dialog";
import { useConnectionEvents, useStartConnection } from "@/components/connections/use-connect";
import { SettingsCard } from "./settings-shell";

const GOOGLE_GUIDE = "https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server";
const noSubscribe = () => () => {};

type Tone = "ok" | "todo" | "off";
const toneOf = (c: ConnectionView | null | undefined): Tone => (!c ? "off" : c.status === "connected" ? "ok" : "todo");

function StatusChip({ tone }: { tone: Tone }) {
  const t = useTranslations("connections.settings.status");
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1.5 rounded-[7px] px-1.5 label-xs",
        tone === "ok" ? "bg-success-50 text-success-700" : tone === "todo" ? "bg-warning-50 text-warning-700" : "bg-muted-background text-muted-foreground",
      )}
    >
      <span className={cn("size-1.5 rounded-full", tone === "ok" ? "bg-success-500" : tone === "todo" ? "bg-warning-500" : "bg-muted-foreground/50")} aria-hidden />
      {tone === "ok" ? t("connected") : tone === "todo" ? t("needs_reconnect") : t("off")}
    </span>
  );
}

function ConnectorCard({ icon, title, subtitle, connection, children, footer }: { icon: string; title: string; subtitle?: React.ReactNode; connection?: ConnectionView | null; children?: React.ReactNode; footer?: React.ReactNode }) {
  const t = useTranslations("connections.settings");
  const tone = toneOf(connection);
  return (
    <section className={cn("rounded-2xl border bg-background p-4", tone === "ok" ? "border-highlight-200 dark:border-highlight-800" : "border-border")}>
      <div className="flex items-start gap-3">
        <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", tone === "ok" ? "bg-highlight-50 text-highlight-600 dark:bg-highlight-950/40" : "bg-muted-background text-muted-foreground")}>
          <BrandIcon id={icon} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="heading-sm text-foreground">{title}</h3>
            <StatusChip tone={tone} />
          </div>
          {subtitle && <p className="copy-xs text-muted-foreground">{subtitle}</p>}
          {connection?.kind === "mcp" && (
            <p className="mt-1 copy-xs text-muted-foreground">
              {connection.account ? t("account", { account: connection.account }) : t("accountUnknown")} · {t("tools", { count: connection.toolCount })}
            </p>
          )}
          {connection?.lastError && <p className="mt-1.5 rounded-lg bg-warning-50 px-2.5 py-1.5 copy-xs text-warning-700">{t("lastError", { error: connection.lastError })}</p>}
        </div>
      </div>
      {children && <div className="mt-3 space-y-3">{children}</div>}
      {footer && <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-separator pt-3">{footer}</div>}
    </section>
  );
}

/** Check, reconnect and disconnect, shown on a connection. */
function ConnectionActions({ connection, onOverview, onReconnect, reconnecting }: { connection: ConnectionView; onOverview: (o: ConnectionsOverview) => void; onReconnect: () => void; reconnecting: boolean }) {
  const t = useTranslations("connections.settings");
  const confirm = useConfirm();
  const { run, pending } = useAction();
  return (
    <>
      {connection.status === "needs_reconnect" && (
        <Button size="sm" variant="outline" disabled={reconnecting} onClick={onReconnect}>
          {reconnecting ? <Loader2 className="animate-spin" /> : <RefreshCw />} {t("reconnect")}
        </Button>
      )}
      <Button size="sm" variant="outline" disabled={pending} onClick={() => void run(() => checkConnectionAction(connection.id), { success: t("checked"), onSuccess: onOverview })}>
        {pending && <Loader2 className="animate-spin" />} {t("check")}
      </Button>
      <Button
        size="sm"
        variant="ghost-secondary"
        disabled={pending}
        onClick={async () => {
          const ok = await confirm({ title: t("confirmDisconnect.title", { name: connection.name }), description: t("confirmDisconnect.description"), confirmLabel: t("confirmDisconnect.confirm"), destructive: true });
          if (ok) void run(() => disconnectConnectionAction(connection.id), { success: t("disconnectedToast", { name: connection.name }), onSuccess: onOverview });
        }}
      >
        {t("disconnect")}
      </Button>
    </>
  );
}

function GoogleAccess({ overview, onOverview }: { overview: ConnectionsOverview; onOverview: (o: ConnectionsOverview) => void }) {
  const t = useTranslations("connections.settings.googleOwn");
  const { run, pending } = useAction();
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  // This app's return address, as the browser reaches it (what Google must know).
  const redirect = useSyncExternalStore(
    noSubscribe,
    () => `${window.location.origin}/api/connections/callback`,
    () => "",
  );
  const g = overview.google;
  return (
    <Collapsible>
      <CollapsibleTrigger className="group flex items-center gap-1 copy-sm text-muted-foreground hover:text-foreground">
        <ChevronRight className="size-4 transition-transform group-data-[state=open]:rotate-90" /> {t("title")}
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-3 space-y-3 rounded-xl bg-muted-background p-3">
        <p className="copy-xs text-muted-foreground">{t("intro")}</p>
        <a className="inline-flex items-center gap-1 copy-xs font-medium text-highlight-600 hover:underline" href={GOOGLE_GUIDE} target="_blank" rel="noopener noreferrer">
          {t("guide")} <ExternalLink className="size-3" />
        </a>
        <FormField label={t("redirect")}>
          <Input readOnly value={redirect} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
        </FormField>
        {g.source === "env" && <p className="copy-xs text-muted-foreground">{t("fromInstall")}</p>}
        {g.source === "app" && g.clientIdHint && <p className="copy-xs text-muted-foreground">{t("fromApp", { hint: g.clientIdHint })}</p>}
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => saveGoogleClientAction({ clientId, clientSecret }), { success: t("saved"), onSuccess: (o) => (setClientId(""), setClientSecret(""), onOverview(o)) });
          }}
        >
          <FormField label={t("clientId")} htmlFor="google-client-id">
            <Input id="google-client-id" value={clientId} onChange={(e) => setClientId(e.target.value)} spellCheck={false} autoComplete="off" />
          </FormField>
          <FormField label={t("clientSecret")} htmlFor="google-client-secret">
            <Input id="google-client-secret" type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} spellCheck={false} autoComplete="off" />
          </FormField>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" size="sm" variant="outline" disabled={pending || clientId.trim().length < 10 || clientSecret.trim().length < 6}>
              {pending && <Loader2 className="animate-spin" />} {t("save")}
            </Button>
            {g.source === "app" && (
              <Button type="button" size="sm" variant="ghost-secondary" disabled={pending} onClick={() => void run(() => saveGoogleClientAction(null), { success: t("removed"), onSuccess: onOverview })}>
                {t("remove")}
              </Button>
            )}
          </div>
        </form>
      </CollapsibleContent>
    </Collapsible>
  );
}

function CustomTool({ connections, onOverview, start, pending }: { connections: ConnectionView[]; onOverview: (o: ConnectionsOverview) => void; start: ReturnType<typeof useStartConnection>["start"]; pending: string | null }) {
  const t = useTranslations("connections.settings");
  const [url, setUrl] = useState("");
  return (
    <Collapsible defaultOpen={connections.length > 0}>
      <CollapsibleTrigger className="group flex items-center gap-1 copy-sm text-muted-foreground hover:text-foreground">
        <ChevronRight className="size-4 transition-transform group-data-[state=open]:rotate-90" /> {t("custom.title")}
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-3 space-y-3">
        <p className="copy-xs text-muted-foreground">{t("custom.intro")}</p>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) void start({ url: url.trim() }, "custom").then(() => setUrl(""));
          }}
        >
          <div className="relative min-w-0 flex-1">
            <Globe className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t("custom.placeholder")} aria-label={t("custom.label")} spellCheck={false} className="pl-9" type="url" />
          </div>
          <Button type="submit" variant="outline" disabled={!url.trim() || pending === "custom"}>
            {pending === "custom" && <Loader2 className="animate-spin" />} {t("connect")}
          </Button>
        </form>
        {connections.map((c) => (
          <ConnectorCard key={c.id} icon="custom" title={c.name} subtitle={c.host && c.host !== c.name ? c.host : undefined} connection={c} footer={<ConnectionActions connection={c} onOverview={onOverview} reconnecting={pending === c.id} onReconnect={() => void start({ connectionId: c.id }, c.id)} />} />
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

export function ConnectionsSettings({ overview: initial, connect }: { overview: ConnectionsOverview; connect?: string | null }) {
  const t = useTranslations("connections.settings");
  const [overview, setOverview] = useState(initial);
  // « ?connect=mail » or « ?connect=mail-gmail » opens the mailbox form (links given by the assistant).
  const requested = connect ?? "";
  const requestedProvider = requested.startsWith("mail-") && (MAIL_PROVIDER_IDS as readonly string[]).includes(requested.slice(5)) ? (requested.slice(5) as MailProviderId) : null;
  const [mailOpen, setMailOpen] = useState(requested === "mail" || !!requestedProvider);
  const [mailTarget, setMailTarget] = useState<{ provider: MailProviderId | null; address: string } | null>(requestedProvider ? { provider: requestedProvider, address: "" } : null);
  const [mailNonce, setMailNonce] = useState(0);
  const openMail = (target: { provider: MailProviderId | null; address: string } | null) => {
    setMailTarget(target);
    setMailNonce((n) => n + 1);
    setMailOpen(true);
  };

  const refresh = useCallback(async () => {
    const result = await connectionsOverviewAction().catch(() => null);
    if (result?.ok) setOverview(result.data);
  }, []);
  useConnectionEvents(
    (event) => {
      if (event.type === "connected") toast.success(t("connectedToast", { name: event.name }), { id: "connection-waiting" });
      void refresh();
    },
    () => void refresh(),
  );
  const { start, pending } = useStartConnection(() => void refresh());

  const mailboxes = overview.connections.filter((c) => c.kind === "imap");
  const custom = overview.connections.filter((c) => c.kind === "mcp" && c.preset === "custom");
  const byPreset = (p: RemotePreset) => overview.connections.find((c) => c.kind === "mcp" && c.preset === p.id) ?? null;

  return (
    <>
      <SettingsCard title={t("mail.title")} description={t("mail.description")}>
        {mailboxes.length === 0 && <p className="copy-sm text-muted-foreground">{t("mail.empty")}</p>}
        {mailboxes.map((c) => (
          <ConnectorCard
            key={c.id}
            icon={c.preset === "gmail" ? "gmail" : "mail"}
            title={c.name}
            subtitle={mailProvider(c.preset).name ?? undefined}
            connection={c}
            footer={<ConnectionActions connection={c} onOverview={setOverview} reconnecting={false} onReconnect={() => openMail({ provider: c.preset as MailProviderId, address: c.account ?? c.name })} />}
          />
        ))}
        <div>
          <Button variant="highlight" onClick={() => openMail(null)}>
            <Plus /> {mailboxes.length ? t("mail.addAnother") : t("mail.add")}
          </Button>
        </div>
      </SettingsCard>

      <SettingsCard title={t("services.title")} description={t("services.description")}>
        {REMOTE_PRESETS.map((p) => {
          const c = byPreset(p);
          const unavailable = p.needsGoogleClient && !overview.google.configured;
          return (
            <ConnectorCard
              key={p.id}
              icon={p.id}
              title={p.name}
              subtitle={t(`presets.${p.id}`)}
              connection={c}
              footer={
                c ? (
                  <ConnectionActions connection={c} onOverview={setOverview} reconnecting={pending === c.id} onReconnect={() => void start({ connectionId: c.id }, c.id)} />
                ) : unavailable ? undefined : (
                  <Button size="sm" variant="outline" disabled={pending === p.id} onClick={() => void start({ preset: p.id }, p.id)}>
                    {pending === p.id && <Loader2 className="animate-spin" />} {t("connect")}
                  </Button>
                )
              }
            >
              {unavailable && !c && <p className="copy-xs text-muted-foreground">{t("gmailUnavailable")}</p>}
              {p.needsGoogleClient && <GoogleAccess overview={overview} onOverview={setOverview} />}
            </ConnectorCard>
          );
        })}
        <CustomTool connections={custom} onOverview={setOverview} start={start} pending={pending} />
      </SettingsCard>

      <p className="flex items-start gap-2 px-1 copy-xs text-muted-foreground">
        <Lock className="mt-0.5 size-3.5 shrink-0" /> {t("privacy")}
      </p>

      <MailDialog
        key={mailNonce}
        open={mailOpen}
        onOpenChange={setMailOpen}
        initialProvider={mailTarget?.provider ?? null}
        initialAddress={mailTarget?.address ?? ""}
        onConnected={(_c, o) => setOverview(o)}
      />
    </>
  );
}
