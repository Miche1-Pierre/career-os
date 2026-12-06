/**
 * Reading a mailbox (IMAP, with imapflow), read-only: search messages and read one, nothing else. Career OS never
 * sends, deletes, moves or marks a message: it opens folders read-only (EXAMINE) and only fetches.
 *
 * One short session per call (connect, read, log out), bounded in time. Where the server lists an « All mail »
 * folder (Gmail), it is searched; otherwise the inbox and the sent folder, so the people the user wrote to are found.
 */
import { ImapFlow } from "imapflow";
import { htmlToText, normalizeWhitespace } from "@/server/capture/html";

export interface ImapAccount {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
}

/** The part of imapflow used here (a stand-in replaces it in the tests). */
export interface MailClient {
  connect(): Promise<void>;
  logout(): Promise<void>;
  close?(): void;
  list(): Promise<{ path: string; specialUse?: string; flags?: Set<string> }[]>;
  getMailboxLock(path: string, options?: { readOnly?: boolean }): Promise<{ path: string; release(): void }>;
  mailbox: false | { path: string; uidValidity: bigint | number | string };
  search(query: Record<string, unknown>, options: { uid: true }): Promise<number[] | false | undefined>;
  fetch(range: number[] | string, query: Record<string, unknown>, options: { uid: true }): AsyncIterable<FetchedMessage>;
  fetchOne(range: string, query: Record<string, unknown>, options: { uid: true }): Promise<FetchedMessage | false>;
  download(range: string, part: string, options: { uid: true; maxBytes?: number }): Promise<{ content?: AsyncIterable<Buffer | string> | NodeJS.ReadableStream; meta?: { contentType?: string } }>;
}

interface Address {
  name?: string;
  address?: string;
}

export interface FetchedMessage {
  uid: number;
  envelope?: { date?: Date | string; subject?: string; from?: Address[]; to?: Address[]; cc?: Address[]; replyTo?: Address[]; messageId?: string };
  internalDate?: Date | string;
  bodyStructure?: BodyPart;
}

interface BodyPart {
  part?: string;
  type: string;
  size?: number;
  disposition?: string;
  dispositionParameters?: Record<string, string>;
  parameters?: Record<string, string>;
  childNodes?: BodyPart[];
}

type Factory = (account: ImapAccount) => MailClient;

const defaultFactory: Factory = (account) =>
  new ImapFlow({
    host: account.host,
    port: account.port,
    secure: account.secure,
    auth: { user: account.user, pass: account.password },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 90_000,
    clientInfo: { name: "Career OS" },
  }) as unknown as MailClient;

const factoryHolder = globalThis as unknown as { __careerOsImapFactory?: Factory };

export function __setImapFactoryForTesting(factory: Factory | null) {
  factoryHolder.__careerOsImapFactory = factory ?? undefined;
}

async function withMailbox<T>(account: ImapAccount, fn: (client: MailClient) => Promise<T>): Promise<T> {
  const client = (factoryHolder.__careerOsImapFactory ?? defaultFactory)(account);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.logout().catch(() => client.close?.());
  }
}

/** Signs in and lists the folders: proves the address and password work. */
export async function testMailbox(account: ImapAccount): Promise<{ folders: number }> {
  return withMailbox(account, async (client) => ({ folders: (await client.list()).length }));
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export interface MailSearchInput {
  /** Name or address in From, To or Cc. */
  person?: string;
  from?: string;
  to?: string;
  subject?: string;
  /** Words anywhere in the message (headers and body). */
  text?: string;
  /** YYYY-MM-DD (inclusive). */
  since?: string;
  /** YYYY-MM-DD (exclusive). */
  before?: string;
  folder?: "all" | "inbox" | "sent";
  limit?: number;
}

const day = (value: string | undefined) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : undefined);

/** IMAP search criteria from the assistant's input (every criterion must match). */
export function searchCriteria(input: MailSearchInput): Record<string, unknown> {
  const q: Record<string, unknown> = {};
  const person = input.person?.trim();
  if (person) q.or = [{ from: person }, { to: person }, { cc: person }];
  for (const key of ["from", "to", "subject", "text"] as const) {
    const v = input[key]?.trim();
    if (v) q[key] = v;
  }
  const since = day(input.since);
  const before = day(input.before);
  if (since) q.since = since;
  if (before) q.before = before;
  if (!Object.keys(q).length) q.all = true;
  return q;
}

/** Folders to search: Gmail's « All mail », else the inbox and the sent folder. */
export function foldersToSearch(list: { path: string; specialUse?: string }[], folder: MailSearchInput["folder"] = "all"): string[] {
  const special = (use: string) => list.find((m) => m.specialUse === use)?.path;
  const inbox = list.find((m) => m.path.toUpperCase() === "INBOX")?.path ?? "INBOX";
  const sent = special("\\Sent");
  if (folder === "inbox") return [inbox];
  if (folder === "sent") return sent ? [sent] : [];
  const all = special("\\All");
  if (all) return [all];
  return sent ? [inbox, sent] : [inbox];
}

/** Identifier of a message for mail_read: connection, folder, folder version, message number. */
export function encodeMessageId(connectionId: string, folder: string, uidValidity: bigint | number | string, uid: number) {
  return `${connectionId}:${String(uidValidity)}:${uid}:${Buffer.from(folder, "utf8").toString("base64url")}`;
}

export function decodeMessageId(id: string): { connectionId: string; uidValidity: string; uid: number; folder: string } | null {
  const m = /^([0-9a-f-]{36}):(\d+):(\d+):([A-Za-z0-9_-]*)$/i.exec(id.trim());
  if (!m) return null;
  return { connectionId: m[1], uidValidity: m[2], uid: Number(m[3]), folder: Buffer.from(m[4], "base64url").toString("utf8") };
}

const addresses = (list: Address[] | undefined) => (list ?? []).filter((a) => a.address || a.name).map((a) => ({ name: a.name?.trim() || null, address: a.address?.toLowerCase() ?? null }));
const isoDate = (value: Date | string | undefined) => {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

export interface MailSummary {
  id: string;
  folder: string;
  date: string | null;
  from: { name: string | null; address: string | null }[];
  to: { name: string | null; address: string | null }[];
  cc: { name: string | null; address: string | null }[];
  subject: string | null;
}

/** Searches the mailbox; the most recent matches first. */
export async function searchMail(connectionId: string, account: ImapAccount, input: MailSearchInput): Promise<{ results: MailSummary[]; matched: number; folders: string[] }> {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 50);
  const criteria = searchCriteria(input);
  return withMailbox(account, async (client) => {
    const folders = foldersToSearch(await client.list(), input.folder);
    const results: MailSummary[] = [];
    let matched = 0;
    for (const folder of folders) {
      const lock = await client.getMailboxLock(folder, { readOnly: true });
      try {
        const uidValidity = client.mailbox ? client.mailbox.uidValidity : 0;
        const uids = (await client.search(criteria, { uid: true })) || [];
        matched += uids.length;
        const recent = [...uids].sort((a, b) => a - b).slice(-limit);
        if (!recent.length) continue;
        for await (const msg of client.fetch(recent, { uid: true, envelope: true, internalDate: true }, { uid: true })) {
          const e = msg.envelope ?? {};
          results.push({
            id: encodeMessageId(connectionId, folder, uidValidity, msg.uid),
            folder,
            date: isoDate(e.date) ?? isoDate(msg.internalDate),
            from: addresses(e.from),
            to: addresses(e.to),
            cc: addresses(e.cc),
            subject: e.subject?.trim() || null,
          });
        }
      } finally {
        lock.release();
      }
    }
    results.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
    return { results: results.slice(0, limit), matched, folders };
  });
}

// ---------------------------------------------------------------------------
// Read one message
// ---------------------------------------------------------------------------

const MAX_TEXT = 20_000;
const MAX_BYTES = 400_000;

/** The text part to read (plain text first, else HTML), and the attachments' names. */
export function pickParts(root: BodyPart | undefined): { text: BodyPart | null; html: BodyPart | null; attachments: { name: string | null; type: string; size: number | null }[] } {
  let text: BodyPart | null = null;
  let html: BodyPart | null = null;
  const attachments: { name: string | null; type: string; size: number | null }[] = [];
  const walk = (node: BodyPart | undefined) => {
    if (!node) return;
    if (node.childNodes?.length) {
      for (const child of node.childNodes) walk(child);
      return;
    }
    const type = node.type.toLowerCase();
    const isAttachment = node.disposition?.toLowerCase() === "attachment" || !!node.dispositionParameters?.filename;
    if (isAttachment) attachments.push({ name: node.dispositionParameters?.filename ?? node.parameters?.name ?? null, type, size: node.size ?? null });
    else if (type === "text/plain" && !text) text = { ...node, part: node.part ?? "1" };
    else if (type === "text/html" && !html) html = { ...node, part: node.part ?? "1" };
  };
  walk(root);
  return { text, html, attachments };
}

async function readStream(content: AsyncIterable<Buffer | string> | NodeJS.ReadableStream | undefined): Promise<string> {
  if (!content) return "";
  const chunks: Buffer[] = [];
  for await (const chunk of content as AsyncIterable<Buffer | string>) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks).toString("utf8");
}

export interface MailMessage extends MailSummary {
  replyTo: { name: string | null; address: string | null }[];
  text: string;
  truncated: boolean;
  attachments: { name: string | null; type: string; size: number | null }[];
}

export async function readMail(account: ImapAccount, id: string): Promise<MailMessage | null> {
  const ref = decodeMessageId(id);
  if (!ref) return null;
  return withMailbox(account, async (client) => {
    const lock = await client.getMailboxLock(ref.folder, { readOnly: true });
    try {
      // The folder was rebuilt since the search (message numbers changed): search again.
      if (client.mailbox && String(client.mailbox.uidValidity) !== ref.uidValidity) return null;
      const msg = await client.fetchOne(String(ref.uid), { uid: true, envelope: true, internalDate: true, bodyStructure: true }, { uid: true });
      if (!msg) return null;
      const parts = pickParts(msg.bodyStructure);
      const chosen = parts.text ?? parts.html;
      let body = "";
      if (chosen?.part) {
        const download = await client.download(String(ref.uid), chosen.part, { uid: true, maxBytes: MAX_BYTES });
        body = await readStream(download.content);
        body = chosen === parts.html ? htmlToText(body) : normalizeWhitespace(body);
      }
      const e = msg.envelope ?? {};
      const truncated = body.length > MAX_TEXT;
      return {
        id,
        folder: ref.folder,
        date: isoDate(e.date) ?? isoDate(msg.internalDate),
        from: addresses(e.from),
        to: addresses(e.to),
        cc: addresses(e.cc),
        replyTo: addresses(e.replyTo),
        subject: e.subject?.trim() || null,
        text: truncated ? `${body.slice(0, MAX_TEXT)}…` : body,
        truncated,
        attachments: parts.attachments,
      };
    } finally {
      lock.release();
    }
  });
}

/** What went wrong, as a code the service turns into words. */
export function mailErrorCode(error: unknown): "auth" | "host" | "unreachable" | "tls" | "other" {
  const e = error as { authenticationFailed?: boolean; code?: string; responseText?: string; message?: string; serverResponseCode?: string };
  const text = `${e?.responseText ?? ""} ${e?.message ?? ""} ${e?.serverResponseCode ?? ""}`;
  if (e?.authenticationFailed || /AUTHENTICATIONFAILED|invalid credentials|login failed|authentication failed|LOGIN.*(fail|refus)|application-specific password/i.test(text)) return "auth";
  if (e?.code === "ENOTFOUND" || e?.code === "EAI_AGAIN") return "host";
  if (e?.code === "ECONNREFUSED" || e?.code === "ETIMEDOUT" || e?.code === "ECONNRESET" || e?.code === "EHOSTUNREACH" || /timed? ?out/i.test(text)) return "unreachable";
  if (/certificate|TLS|SSL|self[- ]signed/i.test(text)) return "tls";
  return "other";
}
