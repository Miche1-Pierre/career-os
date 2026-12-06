/**
 * Where the connections live: two files of this computer, next to the assistant's keys, never in the database (so
 * never in exports, backups or share links).
 *
 *  - `<APP_DATA_DIR>/connections.json`: what is connected (service, account shown, status, last error, the list of
 *    tools last read, the tools switched off). Nothing secret. Read on every call (cached on the file's modification
 *    time), written atomically (temporary file, then rename).
 *  - `<APP_DATA_DIR>/connections-secrets.json`: mailbox passwords, sign-in tokens, the app's registrations with each
 *    service, sign-ins in progress. Never sent to the browser, never logged.
 *    On Windows it is encrypted with DPAPI for the current user (`dpapi.ts`): `{ format, version: 2, protection:
 *    "dpapi", data }`. It is decrypted once (`ensureSecrets()`, at the start of every operation that needs it), kept in
 *    memory, and encrypted again on each change (in the background, changes in a row written once). A plain file of an
 *    earlier version (`{ version: 1, … }`) is read as it is and encrypted at once. Elsewhere, or when DPAPI does not
 *    work, the plain file stays, readable by its owner only, with a warning in the log.
 *    When it cannot be decrypted (the profile was copied to another computer), the connections that need it become
 *    « à reconnecter » and the unreadable file is kept aside: nothing fails, nothing is lost.
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { storageConfig } from "@/server/storage";
import { serverT } from "@/server/i18n";
import { DpapiDecryptError, dpapiProtect, dpapiUnprotect, secretsProtection } from "./dpapi";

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
  /** Tools the user switched off (their names on the service; mail_search / mail_read for a mailbox). */
  disabledTools?: string[];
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
}

/** The secrets file encrypted with DPAPI. */
interface ProtectedSecretsFile {
  format: "career-os-secrets";
  version: 2;
  protection: "dpapi";
  /** Base64 of the encrypted JSON (a SecretsFile). */
  data: string;
}

const META_FILE = "connections.json";
const SECRETS_FILE = "connections-secrets.json";
export const PENDING_TTL_MS = 15 * 60_000;
const SECRETS_FORMAT = "career-os-secrets"; // i18n-ignore: file marker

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

/** Writes connections.json (nothing secret in it). */
function writeMeta(value: ConnectionsFile) {
  const file = filePath(META_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
  delete cache.__careerOsConnections?.[META_FILE];
}

const emptyMeta = (): ConnectionsFile => ({ version: 1, connections: [] });
const emptySecrets = (): SecretsFile => ({ version: 1, connections: {}, registrations: {}, pending: {} });

const normalizeSecrets = (value: Partial<SecretsFile> | null | undefined): SecretsFile => ({
  version: 1,
  connections: value?.connections ?? {},
  registrations: value?.registrations ?? {},
  pending: value?.pending ?? {},
});

// ---------------------------------------------------------------------------
// Secrets file: decrypted once, kept in memory, encrypted on each change
// ---------------------------------------------------------------------------

/** The secrets could not be read for now (PowerShell did not answer): retried later, nothing is changed meanwhile. */
export class SecretsUnavailableError extends Error {
  constructor(detail: string) {
    super(`Connection secrets are not available right now (${detail})`);
    this.name = "SecretsUnavailableError";
  }
}

interface Vault {
  file: string;
  data: SecretsFile;
  /** How the file is written: encrypted (DPAPI) or plain with owner-only permissions. */
  protection: "dpapi" | "none";
  writing: Promise<void> | null;
  dirty: boolean;
}

const vaults = globalThis as unknown as {
  __careerOsSecretVaults?: Map<string, Vault>;
  __careerOsSecretLoads?: Map<string, Promise<Vault>>;
  __careerOsSecretFailure?: Map<string, { at: number; detail: string }>;
  __careerOsSecretWarned?: boolean;
};
const vaultMap = () => (vaults.__careerOsSecretVaults ??= new Map());
const loadMap = () => (vaults.__careerOsSecretLoads ??= new Map());
const failureMap = () => (vaults.__careerOsSecretFailure ??= new Map());
/** After PowerShell failed, wait this long before trying again (a tool list must not wait on it each time). */
const RETRY_AFTER_MS = 30_000;

const isProtectedFile = (value: unknown): value is ProtectedSecretsFile =>
  !!value && typeof value === "object" && (value as ProtectedSecretsFile).format === SECRETS_FORMAT && (value as ProtectedSecretsFile).protection === "dpapi";

function warnPlain(reason: string) {
  if (vaults.__careerOsSecretWarned) return;
  vaults.__careerOsSecretWarned = true;
  console.warn(`[connections] The connections' passwords and sign-ins are kept in a file readable only by this account, not encrypted (${reason}).`); // i18n-ignore: log
}

function writeFileAtomic(file: string, text: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, file);
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // Windows: permissions follow the user profile folder.
  }
}

/** Keeps a file that could not be read next to it (`connections-secrets.unreadable-<date>.json`), never deletes it. */
function setAside(file: string, why: "unreadable" | "damaged") {
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    fs.renameSync(file, file.replace(/\.json$/, `.${why}-${stamp}.json`));
  } catch {
    // It stays where it is; the next write replaces it.
  }
}

/** The connections that cannot work without their lost secrets become « à reconnecter ». */
async function markSecretsLost() {
  const t = await serverT("connections.server").catch(() => null);
  for (const record of listConnectionRecords()) {
    const needsSecrets = record.kind === "imap" || (record.kind === "mcp" && record.signedIn);
    if (!needsSecrets) continue;
    patchConnectionRecord(record.id, {
      status: "needs_reconnect",
      lastError: t ? t("secretsLost", { name: record.label }) : null,
      lastErrorAt: new Date().toISOString(),
    });
  }
}

async function persist(vault: Vault, json: string) {
  if (vault.protection === "dpapi") {
    try {
      const blob = await dpapiProtect(Buffer.from(json, "utf8"));
      const file: ProtectedSecretsFile = { format: SECRETS_FORMAT, version: 2, protection: "dpapi", data: blob.toString("base64") };
      writeFileAtomic(vault.file, JSON.stringify(file));
      return;
    } catch (error) {
      // DPAPI does not work on this computer: the plain file, owner-only, as before.
      vault.protection = "none";
      warnPlain(error instanceof Error ? error.message : String(error));
    }
  }
  writeFileAtomic(vault.file, json);
}

/** Writes the vault: at once when plain, in the background when encrypted (changes in a row are written once). */
function scheduleWrite(vault: Vault) {
  if (vault.protection === "none") {
    writeFileAtomic(vault.file, JSON.stringify(vault.data, null, 2));
    return;
  }
  vault.dirty = true;
  if (vault.writing) return;
  vault.writing = (async () => {
    try {
      while (vault.dirty) {
        vault.dirty = false;
        await persist(vault, JSON.stringify(vault.data, null, 2));
      }
    } catch (error) {
      console.error("[connections] could not save the secrets file:", error instanceof Error ? error.message : String(error)); // i18n-ignore: log
    } finally {
      vault.writing = null;
    }
  })();
}

function newVault(file: string, data: SecretsFile): Vault {
  const protection = secretsProtection();
  // Turned off on purpose (CAREER_OS_SECRETS_PROTECTION=none): no warning.
  if (protection === "none" && process.env.CAREER_OS_SECRETS_PROTECTION?.trim().toLowerCase() !== "none") warnPlain("no Windows data protection on this system");
  return { file, data, protection, writing: null, dirty: false };
}

/** Reads a plain (or missing) file without waiting: only an encrypted file needs `ensureSecrets()` first. */
function loadPlainSync(file: string): Vault | null {
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return newVault(file, emptySecrets());
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (isProtectedFile(parsed)) return null;
  const vault = newVault(file, normalizeSecrets(parsed as Partial<SecretsFile>));
  // A plain file of an earlier version: encrypted right away when this computer can.
  if (vault.protection === "dpapi") scheduleWrite(vault);
  return vault;
}

async function loadVault(file: string): Promise<Vault> {
  const sync = loadPlainSync(file);
  if (sync) return sync;
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    parsed = null;
  }
  if (!isProtectedFile(parsed)) {
    // Not JSON: damaged. Kept aside; the connections that needed it are signed in again.
    setAside(file, "damaged");
    await markSecretsLost();
    return newVault(file, emptySecrets());
  }
  if (process.platform !== "win32") {
    // Encrypted on Windows, opened elsewhere: it cannot be read here.
    setAside(file, "unreadable");
    await markSecretsLost();
    return newVault(file, emptySecrets());
  }
  try {
    const plain = await dpapiUnprotect(Buffer.from(parsed.data, "base64"));
    const vault = newVault(file, normalizeSecrets(JSON.parse(plain.toString("utf8")) as Partial<SecretsFile>));
    // Read with DPAPI: written back with DPAPI, whatever the setting says.
    vault.protection = "dpapi";
    return vault;
  } catch (error) {
    if (error instanceof DpapiDecryptError || error instanceof SyntaxError) {
      setAside(file, "unreadable");
      await markSecretsLost();
      return newVault(file, emptySecrets());
    }
    throw new SecretsUnavailableError(error instanceof Error ? error.message : String(error));
  }
}

/**
 * Makes the secrets readable (decrypts them the first time). Call it before any operation that reads or changes them.
 * Throws SecretsUnavailableError when Windows' data protection did not answer (tried again 30 seconds later).
 */
export async function ensureSecrets(): Promise<void> {
  const file = filePath(SECRETS_FILE);
  if (vaultMap().has(file)) return;
  const failure = failureMap().get(file);
  if (failure && Date.now() - failure.at < RETRY_AFTER_MS) throw new SecretsUnavailableError(failure.detail);
  let loading = loadMap().get(file);
  if (!loading) {
    loading = loadVault(file);
    loadMap().set(file, loading);
  }
  try {
    const vault = await loading;
    vaultMap().set(file, vault);
    failureMap().delete(file);
  } catch (error) {
    failureMap().set(file, { at: Date.now(), detail: error instanceof Error ? error.message : String(error) });
    throw error instanceof SecretsUnavailableError ? error : new SecretsUnavailableError(String(error));
  } finally {
    loadMap().delete(file);
  }
}

/** Waits for the encrypted file to be written (tests, before the app stops). */
export async function flushSecrets(): Promise<void> {
  const vault = vaultMap().get(filePath(SECRETS_FILE));
  while (vault?.writing) await vault.writing;
}

/** Forgets the secrets kept in memory (tests: as after a restart). */
export function forgetSecretsInMemory() {
  vaultMap().clear();
  loadMap().clear();
  failureMap().clear();
  vaults.__careerOsSecretWarned = false;
}

function vault(): Vault {
  const file = filePath(SECRETS_FILE);
  const known = vaultMap().get(file);
  if (known) return known;
  const sync = loadPlainSync(file);
  if (!sync) throw new SecretsUnavailableError("call ensureSecrets() first");
  vaultMap().set(file, sync);
  return sync;
}

function readSecretsFile(): SecretsFile {
  return vault().data;
}

function writeSecretsFile(next: SecretsFile) {
  const v = vault();
  v.data = next;
  scheduleWrite(v);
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
  writeMeta({ version: 1, connections: list });
  return next;
}

export function patchConnectionRecord(id: string, patch: Partial<Omit<ConnectionRecord, "id" | "createdAt">>): ConnectionRecord | null {
  const current = getConnectionRecord(id);
  if (!current) return null;
  return saveConnectionRecord({ ...current, ...patch, id });
}

export function removeConnectionRecord(id: string) {
  const file = readJson(META_FILE, emptyMeta);
  writeMeta({ version: 1, connections: (file.connections ?? []).filter((c) => c.id !== id) });
  const secrets = readSecretsFile();
  delete secrets.connections[id];
  for (const [state, flow] of Object.entries(secrets.pending)) if (flow.connectionId === id) delete secrets.pending[state];
  writeSecretsFile(secrets);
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
  writeSecretsFile(secrets);
}

export function registration(key: string): StoredJson | null {
  return readSecretsFile().registrations[key] ?? null;
}

export function saveRegistration(key: string, value: StoredJson | null) {
  const secrets = readSecretsFile();
  if (value) secrets.registrations[key] = value;
  else delete secrets.registrations[key];
  writeSecretsFile(secrets);
}

export function savePendingFlow(flow: PendingFlow) {
  const secrets = readSecretsFile();
  const now = Date.now();
  // Sign-ins never finished are forgotten after 15 minutes.
  for (const [state, f] of Object.entries(secrets.pending)) if (now - Date.parse(f.createdAt) > PENDING_TTL_MS) delete secrets.pending[state];
  secrets.pending[flow.state] = flow;
  writeSecretsFile(secrets);
}

export function patchPendingFlow(state: string, patch: Partial<PendingFlow>) {
  const secrets = readSecretsFile();
  const flow = secrets.pending[state];
  if (!flow) return;
  secrets.pending[state] = { ...flow, ...patch };
  writeSecretsFile(secrets);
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
  writeSecretsFile(secrets);
  return Date.now() - Date.parse(flow.createdAt) > PENDING_TTL_MS ? null : flow;
}

/** Paths of the two files (tests, docs). */
export const connectionFiles = () => ({ meta: filePath(META_FILE), secrets: filePath(SECRETS_FILE) });
