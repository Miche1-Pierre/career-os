import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useTempStorage } from "./helpers/db";

vi.mock("@/server/i18n", async (importOriginal) => (await import("./helpers/locale")).frenchByDefault(importOriginal));

/**
 * Windows DPAPI stand-in: « encrypts » by reversing the bytes behind a marker. `mode` makes it refuse to decrypt
 * (another computer) or not answer at all (PowerShell could not start).
 */
const fake = vi.hoisted(() => ({ mode: "ok" as "ok" | "wrong-machine" | "down" | "down-on-write", protects: 0, unprotects: 0 }));
vi.mock("@/server/connections/dpapi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/connections/dpapi")>();
  const MARK = Buffer.from("FAKE-DPAPI:");
  return {
    ...actual,
    secretsProtection: () => "dpapi" as const,
    dpapiProtect: async (data: Buffer) => {
      fake.protects++;
      if (fake.mode === "down" || fake.mode === "down-on-write") throw new actual.DpapiUnavailableError("did not start or timed out");
      return Buffer.concat([MARK, Buffer.from(data).reverse()]);
    },
    dpapiUnprotect: async (data: Buffer) => {
      fake.unprotects++;
      if (fake.mode === "down") throw new actual.DpapiUnavailableError("did not start or timed out");
      if (fake.mode === "wrong-machine" || !data.subarray(0, MARK.length).equals(MARK)) throw new actual.DpapiDecryptError();
      return Buffer.from(data.subarray(MARK.length)).reverse();
    },
  };
});

const store = await import("@/server/connections/store");
const { connectionsOverview, checkConnection } = await import("@/server/services/connections");
const { allToolDefinitions } = await import("@/server/mcp/registry");

const PASSWORD = "mot-de-passe-tres-secret";
const TOKEN = "refresh-token-tres-secret";

let dataDir = "";
let writes: string[] = [];

beforeEach(() => {
  useTempStorage();
  dataDir = process.env.APP_DATA_DIR!;
  store.forgetSecretsInMemory();
  Object.assign(fake, { mode: "ok", protects: 0, unprotects: 0 });
  writes = [];
});
afterAll(() => vi.restoreAllMocks());

const secretsFile = () => path.join(dataDir, "connections-secrets.json");
const readFile = () => fs.readFileSync(secretsFile(), "utf8");

function seedConnections() {
  const mailbox = store.saveConnectionRecord({
    kind: "imap",
    preset: "gmail",
    label: "lea@gmail.com",
    prefix: "mail",
    status: "connected",
    account: "lea@gmail.com",
    scopes: ["read"],
    lastError: null,
    lastErrorAt: null,
    imap: { host: "imap.gmail.com", port: 993, secure: true, user: "lea@gmail.com" },
  });
  const signedIn = store.saveConnectionRecord({ kind: "mcp", preset: "notion", label: "Notion", prefix: "notion", status: "connected", account: null, scopes: [], lastError: null, lastErrorAt: null, url: "https://mcp.notion.com/mcp", signedIn: true });
  const open = store.saveConnectionRecord({ kind: "mcp", preset: "custom", label: "public.example.com", prefix: "public", status: "connected", account: null, scopes: [], lastError: null, lastErrorAt: null, url: "https://public.example.com/mcp", signedIn: false });
  return { mailbox, signedIn, open };
}

/** Records every text written to disk while `fn` runs. */
async function recordingWrites<T>(fn: () => Promise<T>): Promise<T> {
  const original = fs.writeFileSync.bind(fs);
  const spy = vi.spyOn(fs, "writeFileSync").mockImplementation(((file: fs.PathOrFileDescriptor, data: string | NodeJS.ArrayBufferView, options?: fs.WriteFileOptions) => {
    writes.push(typeof data === "string" ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("utf8"));
    return original(file, data, options);
  }) as typeof fs.writeFileSync);
  try {
    return await fn();
  } finally {
    spy.mockRestore();
  }
}

describe("secrets encrypted with Windows DPAPI", () => {
  it("round trip: encrypted on disk, decrypted once, the same after a restart", async () => {
    const { mailbox, signedIn } = seedConnections();
    await store.ensureSecrets();
    store.patchConnectionSecrets(mailbox.id, { password: PASSWORD });
    store.patchConnectionSecrets(signedIn.id, { tokens: { access_token: "at", refresh_token: TOKEN, obtainedAt: new Date().toISOString() } });
    await store.flushSecrets();

    const onDisk = JSON.parse(readFile()) as { format: string; version: number; protection: string; data: string };
    expect(onDisk).toMatchObject({ format: "career-os-secrets", version: 2, protection: "dpapi" });
    expect(readFile()).not.toContain(PASSWORD);
    expect(readFile()).not.toContain(TOKEN);
    // Changes in a row are written together, never more than once per change.
    expect(fake.protects).toBeGreaterThanOrEqual(1);
    expect(fake.protects).toBeLessThanOrEqual(2);

    // As after a restart: decrypted once, then read from memory.
    store.forgetSecretsInMemory();
    await store.ensureSecrets();
    expect(store.connectionSecrets(mailbox.id).password).toBe(PASSWORD);
    expect(store.connectionSecrets(signedIn.id).tokens?.refresh_token).toBe(TOKEN);
    await store.ensureSecrets();
    store.connectionSecrets(mailbox.id);
    expect(fake.unprotects).toBe(1);
  });

  it("never writes a secret in clear while DPAPI works", async () => {
    const { mailbox } = seedConnections();
    await recordingWrites(async () => {
      await store.ensureSecrets();
      store.patchConnectionSecrets(mailbox.id, { password: PASSWORD });
      store.savePendingFlow({ state: "s".repeat(32), createdAt: new Date().toISOString(), connectionId: null, preset: "notion", label: "Notion", prefix: "notion", url: "https://mcp.notion.com/mcp", scope: null, redirectUrl: "http://localhost:3300/api/connections/callback", codeVerifier: TOKEN, discovery: null, registrationKey: null });
      await store.flushSecrets();
    });
    expect(writes.length).toBeGreaterThan(0);
    for (const text of writes) {
      expect(text).not.toContain(PASSWORD);
      expect(text).not.toContain(TOKEN);
    }
  });

  it("encrypts a plain file of an earlier version on first read, without losing anything", async () => {
    const { mailbox } = seedConnections();
    fs.writeFileSync(secretsFile(), JSON.stringify({ version: 1, connections: { [mailbox.id]: { password: PASSWORD } }, registrations: {}, pending: {} }));
    await store.ensureSecrets();
    expect(store.connectionSecrets(mailbox.id).password).toBe(PASSWORD);
    await store.flushSecrets();
    expect(readFile()).not.toContain(PASSWORD);
    expect(JSON.parse(readFile())).toMatchObject({ protection: "dpapi" });
    store.forgetSecretsInMemory();
    await store.ensureSecrets();
    expect(store.connectionSecrets(mailbox.id).password).toBe(PASSWORD);
  });

  it("copied to another computer: the connections that need it become « à reconnecter », nothing fails, the file is kept aside", async () => {
    const { mailbox, signedIn, open } = seedConnections();
    await store.ensureSecrets();
    store.patchConnectionSecrets(mailbox.id, { password: PASSWORD });
    await store.flushSecrets();

    store.forgetSecretsInMemory();
    fake.mode = "wrong-machine";
    await store.ensureSecrets();
    expect(store.connectionSecrets(mailbox.id)).toEqual({});
    expect(store.getConnectionRecord(mailbox.id)).toMatchObject({ status: "needs_reconnect", lastError: "Reconnecte lea@gmail.com : ses accès n'ont pas pu être relus sur cet ordinateur." });
    expect(store.getConnectionRecord(signedIn.id)?.status).toBe("needs_reconnect");
    // A public service needed nothing from the file.
    expect(store.getConnectionRecord(open.id)).toMatchObject({ status: "connected", lastError: null });
    expect(fs.readdirSync(dataDir).some((f) => /^connections-secrets\.unreadable-.+\.json$/.test(f))).toBe(true);

    // The app goes on: a new sign-in is kept, encrypted.
    fake.mode = "ok";
    store.patchConnectionSecrets(mailbox.id, { password: "nouveau" });
    await store.flushSecrets();
    expect(JSON.parse(readFile())).toMatchObject({ protection: "dpapi" });
  });

  it("when PowerShell does not answer: nothing is changed, the connections keep their state, the app keeps working", async () => {
    const { mailbox } = seedConnections();
    await store.ensureSecrets();
    store.patchConnectionSecrets(mailbox.id, { password: PASSWORD });
    await store.flushSecrets();
    const before = readFile();

    store.forgetSecretsInMemory();
    fake.mode = "down";
    await expect(store.ensureSecrets()).rejects.toBeInstanceOf(store.SecretsUnavailableError);
    expect(readFile()).toBe(before);
    expect(store.getConnectionRecord(mailbox.id)?.status).toBe("connected");
    // In plain words for the user, and the assistant still has Career OS's own tools.
    await expect(checkConnection(mailbox.id)).rejects.toThrow(/pas lisibles pour le moment/);
    const tools = (await allToolDefinitions()).map((t) => t.name);
    expect(tools).toContain("get_today");
    expect(tools).not.toContain("mail_search");
    expect(connectionsOverview().connections).toHaveLength(3);
  });

  it("falls back to the owner-only plain file, with a warning, when DPAPI cannot encrypt", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { mailbox } = seedConnections();
    fake.mode = "down-on-write";
    await store.ensureSecrets();
    store.patchConnectionSecrets(mailbox.id, { password: PASSWORD });
    await store.flushSecrets();
    expect(JSON.parse(readFile())).toMatchObject({ version: 1, connections: { [mailbox.id]: { password: PASSWORD } } });
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/not encrypted/));
    if (process.platform !== "win32") expect(fs.statSync(secretsFile()).mode & 0o777).toBe(0o600);
    warn.mockRestore();
  });
});

describe.skipIf(process.platform !== "win32")("the real DPAPI helper (this Windows account)", () => {
  it("encrypts and decrypts through PowerShell, and refuses data it did not encrypt", async () => {
    const real = await vi.importActual<typeof import("@/server/connections/dpapi")>("@/server/connections/dpapi");
    const blob = await real.dpapiProtect(Buffer.from(PASSWORD, "utf8"));
    expect(blob.toString("utf8")).not.toContain(PASSWORD);
    expect((await real.dpapiUnprotect(blob)).toString("utf8")).toBe(PASSWORD);
    await expect(real.dpapiUnprotect(Buffer.from("not encrypted"))).rejects.toBeInstanceOf(real.DpapiDecryptError);
  });
});
