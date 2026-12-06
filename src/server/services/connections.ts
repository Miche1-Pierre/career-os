/**
 * Connections (Paramètres → Connexions): the user's mailbox and online tools the assistant can read when asked.
 * Used by the settings (Server Actions), the sign-in return route and the assistant's tools (connections_list,
 * connection_request). Storage and the details of each kind live in `src/server/connections/*`.
 *
 * Nothing here is written to the database: a connection belongs to this computer (like the assistant's keys), never
 * travels with an export or a backup, and its secrets never reach the browser.
 */
import { z } from "zod";
import { AppError, errorMessage } from "@/server/context";
import { serverT } from "@/server/i18n";
import { connector, hostPrefix, MAIL_PROVIDER_IDS, mailProvider, mailProviderForAddress, uniquePrefix, visibleConnectors, type ConnectorAvailability, type ConnectorId, type MailProviderId } from "@/lib/connections";
import {
  connectionSecrets,
  ensureSecrets,
  getConnectionRecord,
  listConnectionRecords,
  patchConnectionRecord,
  patchConnectionSecrets,
  removeConnectionRecord,
  saveConnectionRecord,
  savePendingFlow,
  SecretsUnavailableError,
  takePendingFlow,
  type ConnectionRecord,
  type PendingFlow,
} from "@/server/connections/store";
import { accountFromTokens, authorizationAddress, exchangeCode, googleClient, newState, registrationKey, revokeTokens } from "@/server/connections/oauth";
import { probeServer } from "@/server/connections/remote";
import { mailErrorCode, testMailbox, type ImapAccount } from "@/server/connections/imap";
import { invalidateConnectorTools, isToolEnabled, MAIL_TOOL_NAMES, recordConnectionOk, recordConnectionProblem, refreshConnectionTools } from "@/server/connections/tools";

/** Makes the connections' secrets readable (decrypted once), or says in plain words that they are not for now. */
async function secretsReady() {
  try {
    await ensureSecrets();
  } catch (error) {
    if (error instanceof SecretsUnavailableError) {
      console.error("[connections]", error.message);
      throw new AppError("UNAVAILABLE", (await serverT("connections.server"))("secretsUnavailable"));
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// What the browser sees (never a secret)
// ---------------------------------------------------------------------------

/** A tool a connection gives the assistant, with the user's switch. */
export interface ConnectionToolView {
  /** Its name on the service (mail_search / mail_read for a mailbox): the key of the switch. */
  name: string;
  /** Title given by the service, when it gives one (in its language). */
  title: string | null;
  description: string;
  /** Creates a draft (the only write allowed). */
  draft: boolean;
  enabled: boolean;
}

export interface ConnectionView {
  id: string;
  kind: "mcp" | "imap";
  /** A catalog id (notion, gmail…) or custom; for a mailbox: its service (gmail, icloud…, other). */
  preset: string;
  name: string;
  account: string | null;
  status: "connected" | "needs_reconnect";
  lastError: string | null;
  lastErrorAt: string | null;
  createdAt: string;
  /** Tools the assistant gets from it (switched on). */
  toolCount: number;
  /** Every tool it gives, with the user's switch. */
  tools: ConnectionToolView[];
  /** Address of a custom service (its host only). */
  host: string | null;
}

export interface ConnectionsOverview {
  connections: ConnectionView[];
  /** What this installation provides on top of the catalog (Gmail needs a Google access of its own). */
  availability: ConnectorAvailability;
}

const hostOf = (url: string | null | undefined) => {
  try {
    return url ? new URL(url).host : null;
  } catch {
    return null;
  }
};

function toolViews(r: ConnectionRecord): ConnectionToolView[] {
  if (r.kind === "imap") return MAIL_TOOL_NAMES.map((name) => ({ name, title: null, description: "", draft: false, enabled: isToolEnabled(r, name) }));
  return (r.tools ?? []).map((tool) => ({ name: tool.name, title: tool.title, description: tool.description, draft: tool.draft, enabled: isToolEnabled(r, tool.name) }));
}

export function connectionView(r: ConnectionRecord): ConnectionView {
  const tools = toolViews(r);
  return {
    id: r.id,
    kind: r.kind,
    preset: r.preset,
    name: r.label,
    account: r.account,
    status: r.status,
    lastError: r.lastError,
    lastErrorAt: r.lastErrorAt,
    createdAt: r.createdAt,
    toolCount: tools.filter((tool) => tool.enabled).length,
    tools,
    host: r.preset === "custom" ? hostOf(r.url) : null,
  };
}

export const connectorAvailability = (): ConnectorAvailability => ({ google: !!googleClient() });

export function connectionsOverview(): ConnectionsOverview {
  return { connections: listConnectionRecords().map(connectionView), availability: connectorAvailability() };
}

/** Switches one tool of a connection on or off for every assistant. */
export async function setConnectionTool(id: string, toolName: string, enabled: boolean): Promise<ConnectionView> {
  const t = await serverT("connections.server");
  const record = getConnectionRecord(id);
  if (!record) throw new AppError("NOT_FOUND", t("notFound"));
  if (!toolViews(record).some((tool) => tool.name === toolName)) throw new AppError("NOT_FOUND", t("toolNotFound"));
  const disabled = new Set(record.disabledTools ?? []);
  if (enabled) disabled.delete(toolName);
  else disabled.add(toolName);
  const next = patchConnectionRecord(id, { disabledTools: [...disabled] }) ?? record;
  invalidateConnectorTools(id);
  return connectionView(next);
}

// ---------------------------------------------------------------------------
// Mailbox
// ---------------------------------------------------------------------------

export const mailboxInputSchema = z.object({
  provider: z.enum(MAIL_PROVIDER_IDS).optional(),
  address: z.string().trim().email().max(320),
  password: z.string().min(1).max(500),
  host: z.string().trim().max(253).optional(),
  port: z.number().int().min(1).max(65535).optional(),
});
export type MailboxInput = z.infer<typeof mailboxInputSchema>;

const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

/** Connects a mailbox: signs in once to check the address and password, then keeps them (password in the secrets file). */
export async function connectMailbox(raw: unknown): Promise<ConnectionView> {
  const input = mailboxInputSchema.parse(raw);
  const t = await serverT("connections.server");
  const address = input.address.toLowerCase();
  const providerId: MailProviderId = input.provider ?? mailProviderForAddress(address);
  const provider = mailProvider(providerId);
  // Outlook.com, Hotmail and Live no longer let another app in with a password: say it rather than fail later.
  if (provider.password === "none" || mailProviderForAddress(address) === "outlook") throw new AppError("VALIDATION", t("mail.errors.outlook"));
  await secretsReady();
  const host = (providerId === "other" ? input.host : input.host || provider.host)?.trim().toLowerCase() ?? "";
  const port = input.port ?? provider.port;
  if (!host || !HOST.test(host)) throw new AppError("VALIDATION", t("mail.errors.hostMissing"));
  // The passwords for apps are shown in groups of four letters: the spaces are not part of them.
  const password = provider.password === "app" ? input.password.replace(/\s+/g, "") : input.password;
  const base = { host, port, secure: port !== 143, password };

  let user = address;
  try {
    await testMailbox({ ...base, user });
  } catch (error) {
    // iCloud sometimes wants the name before the @ only.
    if (providerId === "icloud" && mailErrorCode(error) === "auth") {
      user = address.split("@")[0];
      try {
        await testMailbox({ ...base, user });
      } catch (second) {
        throw new AppError("VALIDATION", t(`mail.errors.${mailErrorCode(second)}`));
      }
    } else throw new AppError("VALIDATION", t(`mail.errors.${mailErrorCode(error)}`));
  }

  const existing = listConnectionRecords().find((c) => c.kind === "imap" && c.imap?.host === host && c.account?.toLowerCase() === address);
  const record = saveConnectionRecord({
    id: existing?.id,
    kind: "imap",
    preset: providerId,
    label: address,
    prefix: "mail",
    status: "connected",
    account: address,
    scopes: ["read"],
    lastError: null,
    lastErrorAt: null,
    imap: { host, port, secure: base.secure, user },
  });
  patchConnectionSecrets(record.id, { password });
  invalidateConnectorTools();
  return connectionView(record);
}

// ---------------------------------------------------------------------------
// Online tools (sign-in in a browser window)
// ---------------------------------------------------------------------------

export type RemoteTarget = { preset: ConnectorId } | { url: string };

function customUrl(raw: string, t: Awaited<ReturnType<typeof serverT<"connections.server">>>) {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new AppError("VALIDATION", t("remote.errors.badAddress"));
  }
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new AppError("VALIDATION", t("remote.errors.badAddress"));
  url.hash = "";
  return url.toString();
}

/** Why a sign-in could not start, in plain words. */
async function startError(error: unknown, name: string): Promise<AppError> {
  const t = await serverT("connections.server");
  if (error instanceof AppError) return error;
  const text = errorMessage(error);
  if (/dynamic registration|registration_endpoint|does not support/i.test(text)) return new AppError("UNAVAILABLE", t("remote.errors.noRegistration", { name }));
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network|timed out/i.test(text)) return new AppError("UNAVAILABLE", t("remote.errors.unreachable", { name }));
  return new AppError("UNAVAILABLE", t("remote.errors.startFailed", { name, detail: text.slice(0, 200) }));
}

/**
 * Starts connecting an online tool. Returns the sign-in address to open in a new window, or the connection when the
 * service needs no sign-in (a public custom address). `redirectUrl`: this app's `/api/connections/callback`, as the
 * browser reaches it. `connectionId`: sign in again to an existing connection.
 */
export async function beginRemoteConnection(input: { target?: RemoteTarget; connectionId?: string | null; redirectUrl: string; fetchFn?: typeof fetch }): Promise<{ authorizationUrl: string } | { connection: ConnectionView }> {
  const t = await serverT("connections.server");
  const existing = input.connectionId ? getConnectionRecord(input.connectionId) : null;
  if (input.connectionId && (!existing || existing.kind !== "mcp")) throw new AppError("NOT_FOUND", t("notFound"));
  await secretsReady();

  const presetId = existing?.preset ?? (input.target && "preset" in input.target ? input.target.preset : "custom");
  const preset = connector(presetId);
  // A catalog service is reached at its current address (it may have moved since the connection was made).
  const url = preset ? preset.url : (existing?.url ?? (input.target && "url" in input.target ? customUrl(input.target.url, t) : ""));
  if (!url) throw new AppError("VALIDATION", t("remote.errors.badAddress"));
  if (preset?.requires === "google" && !googleClient()) throw new AppError("UNAVAILABLE", t("remote.errors.notAvailable", { name: preset.name }));
  const label = existing?.label ?? preset?.name ?? hostOf(url) ?? url;
  const sameService = existing ?? listConnectionRecords().find((c) => c.kind === "mcp" && (preset ? c.preset === preset.id : c.url === url)) ?? null;
  const prefix = sameService?.prefix ?? uniquePrefix(preset?.prefix ?? hostPrefix(hostOf(url) ?? ""), listConnectionRecords().map((c) => c.prefix));

  // A custom address may be public: connect it right away when it answers without a sign-in.
  if (!preset && !existing) {
    try {
      const probe = await probeServer(url, { fetchFn: input.fetchFn });
      if (probe.open) {
        const record = saveConnectionRecord({
          id: sameService?.id,
          kind: "mcp",
          preset: "custom",
          label,
          prefix,
          status: "connected",
          account: null,
          scopes: [],
          lastError: null,
          lastErrorAt: null,
          url,
          redirectUrl: null,
          signedIn: false,
        });
        await refreshConnectionTools(record, { fetchFn: input.fetchFn }).catch(() => {});
        invalidateConnectorTools();
        return { connection: connectionView(getConnectionRecord(record.id) ?? record) };
      }
    } catch (error) {
      throw await startError(error, label);
    }
  }

  const flow: PendingFlow = {
    state: newState(),
    createdAt: new Date().toISOString(),
    connectionId: sameService?.id ?? null,
    preset: preset?.id ?? "custom",
    label,
    prefix,
    url,
    scope: preset?.scope ?? null,
    redirectUrl: input.redirectUrl,
    codeVerifier: null,
    discovery: null,
    registrationKey: preset?.requires === "google" ? null : registrationKey(url, input.redirectUrl),
  };
  savePendingFlow(flow);
  try {
    const address = await authorizationAddress(flow, input.fetchFn);
    return { authorizationUrl: address.toString() };
  } catch (error) {
    takePendingFlow(flow.state);
    throw await startError(error, label);
  }
}

/** The service sent the user back: trade the code for access, keep the connection, read its tools. */
export async function finishRemoteConnection(input: { state?: string | null; code?: string | null; error?: string | null; fetchFn?: typeof fetch }): Promise<ConnectionView> {
  const t = await serverT("connections.server");
  await secretsReady();
  const flow = input.state ? takePendingFlow(input.state) : null;
  if (!flow) throw new AppError("BAD_REQUEST", t("callback.expired"));
  if (input.error) throw new AppError("BAD_REQUEST", input.error === "access_denied" ? t("callback.denied", { name: flow.label }) : t("callback.failed", { name: flow.label }));
  if (!input.code) throw new AppError("BAD_REQUEST", t("callback.failed", { name: flow.label }));

  let tokens;
  try {
    tokens = await exchangeCode(flow, input.code, input.fetchFn);
  } catch (error) {
    console.error("[connections] sign-in failed:", errorMessage(error));
    throw new AppError("UNAVAILABLE", t("callback.failed", { name: flow.label }));
  }
  const previous = flow.connectionId ? getConnectionRecord(flow.connectionId) : null;
  const record = saveConnectionRecord({
    id: previous?.id,
    kind: "mcp",
    preset: flow.preset,
    label: flow.label,
    prefix: previous?.prefix ?? flow.prefix,
    status: "connected",
    account: accountFromTokens(tokens) ?? previous?.account ?? null,
    scopes: typeof tokens.scope === "string" ? tokens.scope.split(/\s+/).filter(Boolean) : (flow.scope?.split(/\s+/) ?? []),
    lastError: null,
    lastErrorAt: null,
    url: flow.url,
    redirectUrl: flow.redirectUrl,
    signedIn: true,
    tools: previous?.tools,
    toolsFetchedAt: null,
    disabledTools: previous?.disabledTools,
  });
  // The identity token only served to show the account: it is not kept.
  const kept: Record<string, unknown> = { ...tokens, obtainedAt: new Date().toISOString() };
  delete kept.id_token;
  patchConnectionSecrets(record.id, { tokens: kept, discovery: flow.discovery });
  invalidateConnectorTools(record.id);
  await refreshConnectionTools(record, { fetchFn: input.fetchFn, timeoutMs: 15_000 }).catch(() => {});
  return connectionView(getConnectionRecord(record.id) ?? record);
}

// ---------------------------------------------------------------------------
// Check, disconnect
// ---------------------------------------------------------------------------

/** Tries the connection again (sign-in, list of tools) and returns its state. */
export async function checkConnection(id: string, options: { fetchFn?: typeof fetch } = {}): Promise<ConnectionView> {
  const t = await serverT("connections.server");
  const record = getConnectionRecord(id);
  if (!record) throw new AppError("NOT_FOUND", t("notFound"));
  await secretsReady();
  if (record.kind === "imap") {
    const password = connectionSecrets(id).password;
    if (!record.imap || !password) {
      patchConnectionRecord(id, { status: "needs_reconnect", lastError: t("mail.errors.auth"), lastErrorAt: new Date().toISOString() });
      return connectionView(getConnectionRecord(id) ?? record);
    }
    try {
      await testMailbox({ ...record.imap, password } as ImapAccount);
      recordConnectionOk(record);
    } catch (error) {
      await recordConnectionProblem(record, error);
    }
  } else {
    invalidateConnectorTools(id);
    // A problem is recorded on the connection (status, last error), shown by the settings.
    await refreshConnectionTools(record, { fetchFn: options.fetchFn }).catch(() => {});
  }
  return connectionView(getConnectionRecord(id) ?? record);
}

export async function disconnectConnection(id: string, options: { fetchFn?: typeof fetch } = {}) {
  const record = getConnectionRecord(id);
  if (!record) return;
  await secretsReady();
  if (record.kind === "mcp" && record.signedIn) await revokeTokens(record, options.fetchFn);
  removeConnectionRecord(id);
  invalidateConnectorTools();
}

// ---------------------------------------------------------------------------
// For the assistant
// ---------------------------------------------------------------------------

/** What is connected and what could be connected, for connections_list (no secret, no jargon needed). */
export function connectionsForAssistant() {
  const records = listConnectionRecords();
  return {
    connected: records.map((r) => ({
      id: r.id,
      name: r.label,
      kind: r.kind === "imap" ? "mailbox" : "online tool",
      account: r.account,
      status: r.status === "connected" ? "connected" : "needs to be reconnected (call connection_request)",
      tools: r.kind === "imap" ? MAIL_TOOL_NAMES.filter((name) => isToolEnabled(r, name)) : (r.tools ?? []).filter((tool) => isToolEnabled(r, tool.name)).map((tool) => tool.exposedName),
      problem: r.lastError,
    })),
    available: [
      // i18n-ignore-start: for the model
      { target: "mail", name: "Mailbox (Gmail, iCloud, Yahoo, Fastmail, Orange, Free or another service; not Outlook.com, Hotmail or Live)", gives: "search and read the user's e-mails, received and sent (mail_search, mail_read)" },
      // i18n-ignore-end
      ...visibleConnectors(connectorAvailability()).map((c) => ({ target: c.id, name: c.name, gives: c.gives })),
    ],
  };
}
