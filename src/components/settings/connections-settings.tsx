"use client";

/**
 * Paramètres → Connexions, laid out like Claude Desktop's connectors: « Connectés » (each service with its account and
 * state; a side panel lists what Career OS can do there, with one switch per feature) and « Parcourir » (search,
 * categories, one card per service with « Connecter »). « Connecter » opens the service's sign-in window; when it
 * comes back, the card turns connected without reloading the page.
 * Plain words only: « connexion », « autoriser l'accès », « compte ». The mailbox (a password for apps) and a service
 * added by its address are the two ways in that need a little more.
 */
import { useCallback, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronRight, Globe, Loader2, Lock, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useConfirm } from "@/components/app/confirm";
import { useAction } from "@/hooks/use-action";
import { checkConnectionAction, connectionsOverviewAction, disconnectConnectionAction, setConnectionToolAction } from "@/app/actions/connections";
import { connector, CONNECTOR_CATEGORIES, matchesConnectorSearch, MAIL_PROVIDER_IDS, mailProvider, visibleConnectors, type ConnectorCategory, type MailProviderId } from "@/lib/connections";
import type { ConnectionsOverview, ConnectionView } from "@/server/services/connections";
import { cn } from "@/lib/utils";
import { ConnectorLogo } from "@/components/connections/brand-icon";
import { MailDialog } from "@/components/connections/mail-dialog";
import { ConnectorDetailSheet, StatusChip, toneOf, type DetailTarget } from "@/components/connections/connector-detail";
import { useConnectionEvents, useStartConnection } from "@/components/connections/use-connect";
import { SettingsCard } from "./settings-shell";

/** A card of the directory: a catalog service, or the mailbox. */
interface Entry {
  key: string;
  logo: string;
  name: string;
  category: ConnectorCategory;
  description: string;
}

const logoOf = (c: ConnectionView) => (c.kind === "imap" ? (c.preset === "other" ? "mail" : c.preset) : c.preset === "custom" ? "custom" : c.preset);

export function ConnectionsSettings({ overview: initial, connect }: { overview: ConnectionsOverview; connect?: string | null }) {
  const t = useTranslations("connections.settings");
  const tc = useTranslations("connections.catalog");
  const confirm = useConfirm();
  const { run, pending: busy } = useAction();
  const [overview, setOverview] = useState(initial);

  // « ?connect=mail », « ?connect=mail-gmail » open the mailbox form; « ?connect=notion » the service's panel (links
  // given by the assistant).
  const requested = connect ?? "";
  const requestedProvider = requested.startsWith("mail-") && (MAIL_PROVIDER_IDS as readonly string[]).includes(requested.slice(5)) ? (requested.slice(5) as MailProviderId) : null;
  const [mailOpen, setMailOpen] = useState(requested === "mail" || !!requestedProvider);
  const [mailTarget, setMailTarget] = useState<{ provider: MailProviderId | null; address: string } | null>(requestedProvider ? { provider: requestedProvider, address: "" } : null);
  const [mailNonce, setMailNonce] = useState(0);
  const [detail, setDetail] = useState<{ connectorId?: string; connectionId?: string } | null>(visibleConnectors(initial.availability).some((c) => c.id === requested) ? { connectorId: requested } : null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ConnectorCategory | "all">("all");
  const [url, setUrl] = useState("");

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
  const { start, pending } = useStartConnection(
    () => void refresh(),
    () => void refresh(),
  );

  const connections = overview.connections;
  const catalog = useMemo(() => visibleConnectors(overview.availability), [overview.availability]);
  const entries: Entry[] = useMemo(
    () => [
      { key: "mail", logo: "mail", name: tc("mail.name"), category: "mail", description: tc("mail.description") },
      ...catalog.map((c) => ({ key: c.id, logo: c.id, name: c.name, category: c.category, description: tc(`${c.id}.description`) })),
    ],
    [catalog, tc],
  );
  const categories = CONNECTOR_CATEGORIES.filter((c) => entries.some((e) => e.category === c));
  const shown = entries.filter((e) => (category === "all" || e.category === category) && (!query.trim() || matchesConnectorSearch(query, e.name, e.description)));
  const mailboxes = connections.filter((c) => c.kind === "imap");
  const connectionOf = (key: string) => (key === "mail" ? (mailboxes[0] ?? null) : (connections.find((c) => c.kind === "mcp" && c.preset === key) ?? null));

  const startCatalog = (id: string) => void start({ preset: id }, id);
  const reconnect = (c: ConnectionView) => (c.kind === "imap" ? openMail({ provider: c.preset as MailProviderId, address: c.account ?? c.name }) : void start({ connectionId: c.id }, c.id));

  // The side panel: a catalog service (connected or not) or a connection (mailbox, custom address).
  const detailConnection = detail?.connectionId ? (connections.find((c) => c.id === detail.connectionId) ?? null) : detail?.connectorId ? connectionOf(detail.connectorId) : null;
  const detailConnector = connector(detail?.connectorId ?? (detailConnection?.kind === "mcp" ? detailConnection.preset : null));
  let detailTarget: DetailTarget | null = null;
  if (detailConnector) {
    detailTarget = {
      logo: detailConnector.id,
      name: detailConnector.name,
      description: tc(`${detailConnector.id}.description`),
      reads: tc(`${detailConnector.id}.reads`),
      wideAccess: detailConnector.scope === null,
      prefix: detailConnector.prefix,
      drafts: detailConnector.id === "gmail",
      connector: detailConnector,
    };
  } else if (detailConnection?.kind === "imap") {
    detailTarget = { logo: logoOf(detailConnection), name: detailConnection.name, description: mailProvider(detailConnection.preset).name ?? tc("mail.name"), reads: tc("mail.reads"), wideAccess: false, drafts: false, connector: null };
  } else if (detailConnection) {
    detailTarget = { logo: "custom", name: detailConnection.name, description: detailConnection.host ?? tc("custom.description"), reads: tc("custom.reads"), wideAccess: false, drafts: false, connector: null };
  }

  const disconnect = async (c: ConnectionView) => {
    const ok = await confirm({ title: t("confirmDisconnect.title", { name: c.name }), description: t("confirmDisconnect.description"), confirmLabel: t("confirmDisconnect.confirm"), destructive: true });
    if (ok) void run(() => disconnectConnectionAction(c.id), { success: t("disconnectedToast", { name: c.name }), onSuccess: (o) => (setOverview(o), setDetail(null)) });
  };

  const toggleTool = (c: ConnectionView, tool: string, enabled: boolean) => {
    // Shown at once, then confirmed by the server.
    setOverview((o) => ({ ...o, connections: o.connections.map((x) => (x.id === c.id ? { ...x, tools: x.tools.map((tl) => (tl.name === tool ? { ...tl, enabled } : tl)) } : x)) }));
    void run(() => setConnectionToolAction({ id: c.id, tool, enabled }), { onSuccess: setOverview, onError: () => void refresh() });
  };

  return (
    <>
      <SettingsCard title={t("connected.title")} description={t("connected.description")}>
        {connections.length === 0 ? (
          <p className="copy-sm text-muted-foreground">{t("connected.empty")}</p>
        ) : (
          <ul className="surface-list">
            {connections.map((c) => {
              const sub = c.kind === "imap" ? (mailProvider(c.preset).name ?? tc("mail.name")) : c.account ? t("account", { account: c.account }) : (c.host ?? t("accountUnknown"));
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setDetail(c.kind === "mcp" && connector(c.preset) ? { connectorId: c.preset } : { connectionId: c.id })}
                    className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
                    aria-label={t("connected.open", { name: c.name })}
                  >
                    <ConnectorLogo id={logoOf(c)} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <p className="max-w-full truncate heading-sm text-foreground">{c.name}</p>
                        <StatusChip tone={toneOf(c)} />
                      </div>
                      <p className="truncate copy-xs text-muted-foreground">
                        {sub} · {t("tools", { count: c.toolCount })}
                      </p>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </SettingsCard>

      <SettingsCard title={t("browse.title")} description={t("browse.description")}>
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("browse.search")} aria-label={t("browse.search")} className="pl-9" type="search" />
          </div>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5" role="tablist" aria-label={t("browse.title")}>
            {(["all", ...categories] as const).map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={category === c}
                onClick={() => setCategory(c)}
                className={cn(
                  "h-7 shrink-0 rounded-full border px-3 label-sm whitespace-nowrap transition-colors",
                  category === c ? "border-transparent bg-foreground text-background" : "border-border bg-background text-muted-foreground hover:bg-hover hover:text-foreground",
                )}
              >
                {c === "all" ? t("browse.all") : t(`categories.${c}`)}
              </button>
            ))}
          </div>
        </div>

        {shown.length === 0 ? (
          <p className="copy-sm text-muted-foreground">{t("browse.noResult", { query: query.trim() })}</p>
        ) : (
          <div className="grid gap-2.5 @lg:grid-cols-2">
            {shown.map((e) => {
              const c = connectionOf(e.key);
              const connected = !!c;
              return (
                <div key={e.key} className={cn("flex flex-col gap-3 rounded-2xl border bg-background p-3.5 transition-colors", connected ? "border-highlight-200 dark:border-highlight-800" : "border-separator")}>
                  <button
                    type="button"
                    className="flex items-start gap-3 text-left focus-visible:outline-none"
                    onClick={() => (e.key === "mail" ? (c ? setDetail({ connectionId: c.id }) : openMail(null)) : setDetail({ connectorId: e.key }))}
                    aria-label={t("browse.details", { name: e.name })}
                  >
                    <ConnectorLogo id={e.logo} />
                    <div className="min-w-0 flex-1">
                      <p className="heading-sm text-foreground">{e.name}</p>
                      <p className="line-clamp-2 copy-xs text-muted-foreground">{e.description}</p>
                    </div>
                  </button>
                  <div className="mt-auto flex items-center justify-between gap-2">
                    <span className="label-xs text-faint">{t(`categories.${e.category}`)}</span>
                    {connected && e.key !== "mail" ? (
                      <Button size="sm" variant="ghost" className="text-success-700" onClick={() => setDetail({ connectorId: e.key })}>
                        <Check /> {c.status === "connected" ? t("status.connected") : t("status.needs_reconnect")}
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" disabled={pending === e.key} onClick={() => (e.key === "mail" ? openMail(null) : startCatalog(e.key))}>
                        {pending === e.key ? <Loader2 className="animate-spin" /> : e.key === "mail" && mailboxes.length ? <Plus /> : null} {t("connect")}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <Collapsible>
          <CollapsibleTrigger className="group flex items-center gap-1 copy-xs text-muted-foreground hover:text-foreground">
            <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" /> {t("advanced.title")}
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-3 space-y-2">
            <p className="copy-xs text-muted-foreground">{t("advanced.intro")}</p>
            <form
              className="flex gap-2"
              onSubmit={(ev) => {
                ev.preventDefault();
                if (url.trim()) void start({ url: url.trim() }, "custom").then(() => setUrl(""));
              }}
            >
              <div className="relative min-w-0 flex-1">
                <Globe className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={url} onChange={(ev) => setUrl(ev.target.value)} placeholder={t("advanced.placeholder")} aria-label={t("advanced.label")} spellCheck={false} className="pl-9" type="url" />
              </div>
              <Button type="submit" variant="outline" disabled={!url.trim() || pending === "custom"}>
                {pending === "custom" && <Loader2 className="animate-spin" />} {t("connect")}
              </Button>
            </form>
          </CollapsibleContent>
        </Collapsible>
      </SettingsCard>

      <p className="flex items-start gap-2 px-1 copy-xs text-muted-foreground">
        <Lock className="mt-0.5 size-3.5 shrink-0" /> {t("privacy")}
      </p>

      <ConnectorDetailSheet
        open={!!detail && !!detailTarget}
        onOpenChange={(open) => !open && setDetail(null)}
        target={detailTarget}
        connection={detailConnection}
        busy={busy || (!!pending && (pending === detail?.connectorId || pending === detailConnection?.id))}
        onConnect={() => detailConnector && startCatalog(detailConnector.id)}
        onReconnect={() => detailConnection && reconnect(detailConnection)}
        onCheck={() => detailConnection && void run(() => checkConnectionAction(detailConnection.id), { success: t("checked"), onSuccess: setOverview })}
        onDisconnect={() => detailConnection && void disconnect(detailConnection)}
        onToggleTool={(tool, enabled) => detailConnection && toggleTool(detailConnection, tool, enabled)}
      />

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
