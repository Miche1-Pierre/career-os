/**
 * Where the connections live: two files of this computer, next to the assistant's keys, never in the database (so
 * never in exports, backups or share links).
 *
 *  - `<APP_DATA_DIR>/connections.json`: what is connected (service, account shown, status, last error, the list of
 *    tools last read). Nothing secret.
 *  - `<APP_DATA_DIR>/connections-secrets.json` (owner-only permissions where the OS supports it): mailbox passwords,
 *    sign-in tokens, the app's registrations with each service, sign-ins in progress, and the Google access the user
 *    pasted. Never sent to the browser, never logged.
 *
 * Read on every call (cached on the file's modification time), written atomically (temporary file, then rename).
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { storageConfig } from "@/server/storage";

export type ConnectionKind = "mcp" | "imap";
export type ConnectionStatus = "connected" | "needs_reconnect";

/** A tool of a connected service, as read from it (kept to answer quickly and when the service is slow). */
export interface CachedRemoteTool {
  /** Name on the service. */
  name: string;
  /** Name given to the assistant (gmail__search_threads). */
  exposedName: string;
  title: string | null;
  description: string;
  inputSchema: Record<string, unknown>;
  draft: boolean;
}

export interface ConnectionRecord {
  id: string;
  kind: ConnectionKind;
  /** gmail, notion, linear, producthunt, custom (online tools) or the mailbox service (gmail, icloud…, other). */
  preset: string;
  /** Name shown (« Gmail », « Notion », the host of a custom address, the mailbox address). */
  label: string;
  /** Prefix of its tools for the assistant (online tools). */
  prefix: string;
  status: ConnectionStatus;
  /** Account shown in the settings (e-mail address when known). */
  account: string | null;
  /** Access granted, as the service reported it. */
  scopes: string[];
  createdAt: string;
  updatedAt: string;
  /** Last problem, in the user's words (null when everything worked). */
  lastError: string | null;
  lastErrorAt: string | null;
  /** Online tools: the service's address, and the return address used when signing in. */
  url?: string | null;
  redirectUrl?: string | null;
  /** Whether the service asked for a sign-in (false: public service, connected without an account). */
  signedIn?: boolean;
  /** Mailbox: server and user name (the password is in the secrets file). */
  imap?: { host: string; port: number; secure: boolean; user: string } | null;
  tools?: CachedRemoteTool[];
  toolsFetchedAt?: string | null;
}

interface ConnectionsFile {
  version: 1;
  connections: ConnectionRecord[];
}

/** OAuth values as the sign-in library hands them over (kept as they are, with the server they belong to). */
export type StoredJson = Record<string, unknown>;

export interface ConnectionSecrets {
  password?: string;
  tokens?: StoredJson & { obtainedAt?: string };
  discovery?: StoredJson;
}

/** A sign-in started in a browser window, waiting for the service to send the user back (15 minutes at most). */
export interface PendingFlow {
  state: string;
  createdAt: string;
  /** Existing connection to sign in again (« à reconnecter »), or a new one. */
  connectionId: string | null;
  preset: string;
  label: string;
  prefix: string;
  url: string;
  scope: string | null;
  redirectUrl: string;
  codeVerifier: string | null;
  discovery: StoredJson | null;
  /** Key of the app's registration with the service (registrations), null for the Google access. */
  registrationKey: string | null;
}

interface SecretsFile {
  version: 1;
  connections: Record<string, ConnectionSecrets>;
  /** The app's registration with each service, per sign-in server and return address. */
  registrations: Record<string, StoredJson>;
  pending: Record<string, PendingFlow>;
  /** Google access pasted under « Utiliser mon propre accès Google ». */
  google?: { clientId: string; clientSecret: string } | null;
}

const META_FILE = "connections.json";
const SECRETS_FILE = "connections-secrets.json";
export const PENDING_TTL_MS = 15 * 60_000;

type Cache = { file: string; mtimeMs: number; value: unknown };
const cache = globalThis as unknown as { __careerOsConnections?: Record<string, Cache> };

function filePath(name: string) {
  return path.join(storageConfig.dataDir, name);
}

function readJson<T>(name: string, empty: () => T): T {
  const file = filePath(name);
  const store = (cache.__careerOsConnections ??= {});
  try {
    const { mtimeMs } = fs.statSync(file);
    const hit = store[name];
    if (hit && hit.file === file && hit.mtimeMs === mtimeMs) return structuredClone(hit.value) as T;
    const value = JSON.parse(fs.readFileSync(file, "utf8")) as T;
    store[name] = { file, mtimeMs, value };
    return structuredClone(value);
  } catch {
    return empty();
  }
}

function writeJson(name: string, value: unknown, secret: boolean) {
  const file = filePath(name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), secret ? { mode: 0o600 } : undefined);
  fs.renameSync(tmp, file);
  if (secret) {
    try {
      fs.chmodSync(file, 0o600);
    } catch {
      // Windows: permissions follow the user profile folder.
    }
  }
  delete cache.__careerOsConnections?.[name];
}

const emptyMeta = (): ConnectionsFile => ({ version: 1, connections: [] });
const emptySecrets = (): SecretsFile => ({ version: 1, connections: {}, registrations: {}, pending: {} });

function readSecretsFile(): SecretsFile {
  const value = readJson(SECRETS_FILE, emptySecrets);
  return { ...emptySecrets(), ...value, connections: value.connections ?? {}, registrations: value.registrations ?? {}, pending: value.pending ?? {} };
}

// ---------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------

export function listConnectionRecords(): ConnectionRecord[] {
  return readJson(META_FILE, emptyMeta).connections ?? [];
}

export function getConnectionRecord(id: string): ConnectionRecord | null {
  return listConnectionRecords().find((c) => c.id === id) ?? null;
}

export function saveConnectionRecord(record: Omit<ConnectionRecord, "id" | "createdAt" | "updatedAt"> & Partial<Pick<ConnectionRecord, "id" | "createdAt">>): ConnectionRecord {
  const file = readJson(META_FILE, emptyMeta);
  const now = new Date().toISOString();
  const list = file.connections ?? [];
  const index = record.id ? list.findIndex((c) => c.id === record.id) : -1;
  const next: ConnectionRecord = { ...record, id: record.id ?? randomUUID(), createdAt: index >= 0 ? list[index].createdAt : (record.createdAt ?? now), updatedAt: now };
  if (index >= 0) list[index] = next;
  else list.push(next);
  writeJson(META_FILE, { version: 1, connections: list }, false);
  return next;
}

export function patchConnectionRecord(id: string, patch: Partial<Omit<ConnectionRecord, "id" | "createdAt">>): ConnectionRecord | null {
  const current = getConnectionRecord(id);
  if (!current) return null;
  return saveConnectionRecord({ ...current, ...patch, id });
}

export function removeConnectionRecord(id: string) {
  const file = readJson(META_FILE, emptyMeta);
  writeJson(META_FILE, { version: 1, connections: (file.connections ?? []).filter((c) => c.id !== id) }, false);
  const secrets = readSecretsFile();
  delete secrets.connections[id];
  for (const [state, flow] of Object.entries(secrets.pending)) if (flow.connectionId === id) delete secrets.pending[state];
  writeJson(SECRETS_FILE, secrets, true);
}

// ---------------------------------------------------------------------------
// Secrets
// ---------------------------------------------------------------------------

export function connectionSecrets(id: string): ConnectionSecrets {
  return readSecretsFile().connections[id] ?? {};
}

export function patchConnectionSecrets(id: string, patch: Partial<Record<keyof ConnectionSecrets, unknown>>) {
  const secrets = readSecretsFile();
  const next = { ...(secrets.connections[id] ?? {}), ...patch } as Record<string, unknown>;
  for (const [k, v] of Object.entries(next)) if (v === undefined || v === null) delete next[k];
  secrets.connections[id] = next as ConnectionSecrets;
  writeJson(SECRETS_FILE, secrets, true);
}

export function registration(key: string): StoredJson | null {
  return readSecretsFile().registrations[key] ?? null;
}

export function saveRegistration(key: string, value: StoredJson | null) {
  const secrets = readSecretsFile();
  if (value) secrets.registrations[key] = value;
  else delete secrets.registrations[key];
  writeJson(SECRETS_FILE, secrets, true);
}

export function savePendingFlow(flow: PendingFlow) {
  const secrets = readSecretsFile();
  const now = Date.now();
  // Sign-ins never finished are forgotten after 15 minutes.
  for (const [state, f] of Object.entries(secrets.pending)) if (now - Date.parse(f.createdAt) > PENDING_TTL_MS) delete secrets.pending[state];
  secrets.pending[flow.state] = flow;
  writeJson(SECRETS_FILE, secrets, true);
}

export function patchPendingFlow(state: string, patch: Partial<PendingFlow>) {
  const secrets = readSecretsFile();
  const flow = secrets.pending[state];
  if (!flow) return;
  secrets.pending[state] = { ...flow, ...patch };
  writeJson(SECRETS_FILE, secrets, true);
}

export function pendingFlow(state: string): PendingFlow | null {
  const flow = readSecretsFile().pending[state];
  if (!flow || Date.now() - Date.parse(flow.createdAt) > PENDING_TTL_MS) return null;
  return flow;
}

/** Removes a sign-in in progress and returns it (a state is used once). */
export function takePendingFlow(state: string): PendingFlow | null {
  const secrets = readSecretsFile();
  const flow = secrets.pending[state];
  if (!flow) return null;
  delete secrets.pending[state];
  writeJson(SECRETS_FILE, secrets, true);
  return Date.now() - Date.parse(flow.createdAt) > PENDING_TTL_MS ? null : flow;
}

export function storedGoogleClient(): { clientId: string; clientSecret: string } | null {
  const g = readSecretsFile().google;
  return g?.clientId && g.clientSecret ? g : null;
}

export function saveGoogleClient(value: { clientId: string; clientSecret: string } | null) {
  const secrets = readSecretsFile();
  secrets.google = value;
  writeJson(SECRETS_FILE, secrets, true);
}

/** Paths of the two files (tests, docs). */
export const connectionFiles = () => ({ meta: filePath(META_FILE), secrets: filePath(SECRETS_FILE) });
