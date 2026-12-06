/**
 * Talking to a connected online tool (an MCP server reached over HTTP) with the official client: list its tools, keep
 * the ones the assistant may use (read and draft only, `src/lib/connections.ts`), call one.
 *
 * Each call opens a short session (initialize → request → close) bounded in time: a slow or broken service never
 * blocks the assistant, it only loses that service's tools until it answers again.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { connector, isAllowedRemoteTool, namespacedToolName, remoteToolDecision } from "@/lib/connections";
import { CareerOsOAuthProvider, refreshIfExpiring } from "./oauth";
import type { CachedRemoteTool, ConnectionRecord } from "./store";

const CLIENT_INFO = { name: "career-os", title: "Career OS", version: "1.0.0" }; // i18n-ignore: product name
const MAX_DESCRIPTION = 1500;
const MAX_PAGES = 5;

/** The service refused the sign-in (expired or withdrawn): the user must sign in again. */
export class SignInNeededError extends Error {
  constructor() {
    super("Sign-in needed");
    this.name = "SignInNeededError";
  }
}

export class TimeoutError extends Error {
  constructor() {
    super("Timed out");
    this.name = "TimeoutError";
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, onTimeout?: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      onTimeout?.();
      reject(new TimeoutError());
    }, ms);
    promise.then(
      (v) => (clearTimeout(timer), resolve(v)),
      (e) => (clearTimeout(timer), reject(e)),
    );
  });
}

const isAuthError = (error: unknown) =>
  error instanceof UnauthorizedError || error instanceof SignInNeededError || (error instanceof StreamableHTTPError && (error.code === 401 || error.code === 403));

/** Opens a session with the service, runs `fn`, closes it. Sign-in problems come back as SignInNeededError. */
export async function withRemoteClient<T>(connection: Pick<ConnectionRecord, "id" | "url" | "redirectUrl" | "preset" | "signedIn"> & Partial<ConnectionRecord>, fn: (client: Client) => Promise<T>, options: { timeoutMs?: number; fetchFn?: typeof fetch } = {}): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 60_000;
  const record = connection as ConnectionRecord;
  let provider: CareerOsOAuthProvider | undefined;
  if (connection.signedIn) {
    if ((await refreshIfExpiring(record, options.fetchFn).catch(() => "fresh")) === "needs-sign-in") throw new SignInNeededError();
    provider = new CareerOsOAuthProvider("background", null, record);
  }
  const transport = new StreamableHTTPClientTransport(new URL(connection.url ?? ""), { authProvider: provider, fetch: options.fetchFn });
  const client = new Client(CLIENT_INFO, { capabilities: {} });
  const close = () => void client.close().catch(() => {});
  try {
    return await withTimeout(
      (async () => {
        await client.connect(transport, { timeout: timeoutMs });
        return fn(client);
      })(),
      timeoutMs,
      close,
    );
  } catch (error) {
    if (provider?.needsSignIn || isAuthError(error)) throw new SignInNeededError();
    throw error;
  } finally {
    close();
  }
}

interface ListedTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: { title?: string; readOnlyHint?: boolean; destructiveHint?: boolean };
}

/** The tools the assistant may use, named for it (gmail__search_threads), from a list read on the service. */
export function allowedTools(prefix: string, tools: ListedTool[]): CachedRemoteTool[] {
  const out: CachedRemoteTool[] = [];
  const seen = new Set<string>();
  for (const t of tools) {
    if (!t?.name || !isAllowedRemoteTool(t, prefix)) continue;
    const exposedName = namespacedToolName(prefix, t.name);
    if (seen.has(exposedName)) continue;
    seen.add(exposedName);
    const schema = { ...(t.inputSchema ?? {}) };
    delete schema.$schema;
    const description = (t.description ?? t.annotations?.title ?? t.title ?? t.name).trim();
    out.push({
      name: t.name,
      exposedName,
      title: t.title ?? t.annotations?.title ?? null,
      description: description.length > MAX_DESCRIPTION ? `${description.slice(0, MAX_DESCRIPTION)}…` : description,
      inputSchema: schema.type === "object" ? schema : { type: "object", properties: {} },
      draft: remoteToolDecision(t, prefix) === "draft",
    });
  }
  return out;
}

/** Reads the service's tools (all pages) and keeps those the assistant may use. */
export async function fetchRemoteTools(connection: ConnectionRecord, options: { timeoutMs?: number; fetchFn?: typeof fetch } = {}): Promise<CachedRemoteTool[]> {
  return withRemoteClient(
    connection,
    async (client) => {
      const all: ListedTool[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const res = await client.listTools(cursor ? { cursor } : undefined);
        all.push(...(res.tools as ListedTool[]));
        cursor = res.nextCursor;
        if (!cursor) break;
      }
      // Tools of a catalog service that are never offered (they need an access that is not asked for).
      const excluded = new Set(connector(connection.preset)?.excludeTools ?? []);
      return allowedTools(connection.prefix, all.filter((t) => !excluded.has(t.name)));
    },
    { timeoutMs: options.timeoutMs ?? 20_000, fetchFn: options.fetchFn },
  );
}

export interface RemoteCallResult {
  text: string;
  structured?: Record<string, unknown>;
  isError: boolean;
}

/** Calls one tool on the service; its answer is text for the model. */
export async function callRemoteTool(connection: ConnectionRecord, toolName: string, args: Record<string, unknown>, options: { timeoutMs?: number; fetchFn?: typeof fetch } = {}): Promise<RemoteCallResult> {
  return withRemoteClient(
    connection,
    async (client) => {
      const res = (await client.callTool({ name: toolName, arguments: args }, undefined, { timeout: options.timeoutMs ?? 60_000 })) as {
        content?: { type: string; text?: string; resource?: { text?: string; uri?: string } }[];
        structuredContent?: Record<string, unknown>;
        isError?: boolean;
      };
      const parts: string[] = [];
      for (const c of res.content ?? []) {
        if (c.type === "text" && c.text) parts.push(c.text);
        else if (c.type === "resource" && c.resource?.text) parts.push(c.resource.text);
        else if (c.type === "resource_link" || c.type === "resource") parts.push(JSON.stringify(c));
        else if (c.type === "image" || c.type === "audio") parts.push(`[${c.type}]`);
      }
      const text = parts.length ? parts.join("\n\n") : res.structuredContent ? JSON.stringify(res.structuredContent, null, 1) : "";
      return { text, structured: res.structuredContent, isError: !!res.isError };
    },
    { timeoutMs: options.timeoutMs ?? 60_000, fetchFn: options.fetchFn },
  );
}

/** Whether an address answers without a sign-in (public service) or asks for one. */
export async function probeServer(url: string, options: { timeoutMs?: number; fetchFn?: typeof fetch } = {}): Promise<{ open: true; tools: number } | { open: false }> {
  try {
    const count = await withRemoteClient({ id: "probe", url, redirectUrl: null, preset: "custom", signedIn: false }, async (client) => (await client.listTools()).tools.length, {
      timeoutMs: options.timeoutMs ?? 15_000,
      fetchFn: options.fetchFn,
    });
    return { open: true, tools: count };
  } catch (error) {
    if (error instanceof SignInNeededError) return { open: false };
    throw error;
  }
}
