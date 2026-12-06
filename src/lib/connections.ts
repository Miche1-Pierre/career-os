/**
 * Connections (Paramètres → Connexions): the user's other accounts the assistant can read when asked, a mailbox first.
 * Pure and client-safe: presets shown in the settings and the chat, and the rules that decide which tools of a
 * connected service the assistant may use (read and draft only: never send, delete, archive, label or move).
 */

// ---------------------------------------------------------------------------
// Mailboxes (read with a password made for apps)
// ---------------------------------------------------------------------------

export const MAIL_PROVIDER_IDS = ["gmail", "icloud", "yahoo", "fastmail", "orange", "free", "other"] as const;
export type MailProviderId = (typeof MAIL_PROVIDER_IDS)[number];

export interface MailProvider {
  id: MailProviderId;
  /** Brand name (null: « Autre » in the user's language). */
  name: string | null;
  host: string;
  port: number;
  /** « app »: the service asks for a password made for apps; « account »: the usual password of the mailbox. */
  password: "app" | "account";
  /** Official page that explains or creates the password for apps. */
  helpUrl: string | null;
  domains: readonly string[];
}

// i18n-ignore-start: brand names and server addresses
export const MAIL_PROVIDERS: readonly MailProvider[] = [
  { id: "gmail", name: "Gmail", host: "imap.gmail.com", port: 993, password: "app", helpUrl: "https://myaccount.google.com/apppasswords", domains: ["gmail.com", "googlemail.com"] },
  { id: "icloud", name: "iCloud", host: "imap.mail.me.com", port: 993, password: "app", helpUrl: "https://support.apple.com/102654", domains: ["icloud.com", "me.com", "mac.com"] },
  { id: "yahoo", name: "Yahoo", host: "imap.mail.yahoo.com", port: 993, password: "app", helpUrl: "https://help.yahoo.com/kb/SLN15241.html", domains: ["yahoo.com", "yahoo.fr", "ymail.com", "rocketmail.com"] },
  { id: "fastmail", name: "Fastmail", host: "imap.fastmail.com", port: 993, password: "app", helpUrl: "https://www.fastmail.help/hc/en-us/articles/360058752854", domains: ["fastmail.com", "fastmail.fm"] },
  { id: "orange", name: "Orange", host: "imap.orange.fr", port: 993, password: "account", helpUrl: null, domains: ["orange.fr", "wanadoo.fr"] },
  { id: "free", name: "Free", host: "imap.free.fr", port: 993, password: "account", helpUrl: null, domains: ["free.fr"] },
  { id: "other", name: null, host: "", port: 993, password: "account", helpUrl: null, domains: [] },
];
// i18n-ignore-end

export function mailProvider(id: string | null | undefined): MailProvider {
  return MAIL_PROVIDERS.find((p) => p.id === id) ?? MAIL_PROVIDERS[MAIL_PROVIDERS.length - 1];
}

/** The service of an address, from its domain (« other » when unknown). */
export function mailProviderForAddress(address: string): MailProviderId {
  const domain = address.trim().toLowerCase().split("@")[1] ?? "";
  return MAIL_PROVIDERS.find((p) => p.domains.includes(domain))?.id ?? "other";
}

// ---------------------------------------------------------------------------
// Online tools reached through their own connection (sign-in in a browser window)
// ---------------------------------------------------------------------------

export const REMOTE_PRESET_IDS = ["gmail", "notion", "linear", "producthunt"] as const;
export type RemotePresetId = (typeof REMOTE_PRESET_IDS)[number];

export interface RemotePreset {
  id: RemotePresetId;
  name: string;
  /** Address of the service's server for assistants (checked: each answers and publishes how to sign in). */
  url: string;
  /** Access asked for: reading (and drafts for Gmail), never more. */
  scope: string;
  /** Google does not let an app register itself: it needs an access created in Google Cloud (see the settings). */
  needsGoogleClient?: boolean;
  /** Prefix of its tools for the assistant (gmail__search_threads). */
  prefix: string;
}

// i18n-ignore-start: brand names, addresses and access names
export const REMOTE_PRESETS: readonly RemotePreset[] = [
  {
    id: "gmail",
    name: "Gmail",
    url: "https://gmailmcp.googleapis.com/mcp/v1",
    // Read the mailbox and create drafts; openid + email give the account's address to show in the settings.
    scope: "openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose",
    needsGoogleClient: true,
    prefix: "gmail",
  },
  { id: "notion", name: "Notion", url: "https://mcp.notion.com/mcp", scope: "default", prefix: "notion" },
  { id: "linear", name: "Linear", url: "https://mcp.linear.app/mcp", scope: "read", prefix: "linear" },
  { id: "producthunt", name: "Product Hunt", url: "https://mcp.producthunt.com/mcp", scope: "mcp:account launches:read", prefix: "producthunt" },
];
// i18n-ignore-end

export function remotePreset(id: string | null | undefined): RemotePreset | null {
  return REMOTE_PRESETS.find((p) => p.id === id) ?? null;
}

/** What the chat can offer to connect: a mailbox (any service) or one of the online tools. */
export const CONNECT_TARGETS = ["mail", ...REMOTE_PRESET_IDS] as const;
export type ConnectTarget = (typeof CONNECT_TARGETS)[number];

// ---------------------------------------------------------------------------
// Which tools of a connected service the assistant may use
// ---------------------------------------------------------------------------

export interface RemoteToolInfo {
  name: string;
  description?: string;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } | null;
}

/** Verbs of a tool name that read (used only when the service does not say whether a tool is read-only). */
const READ_VERBS = new Set(["get", "list", "search", "find", "fetch", "read", "query", "view", "lookup", "describe", "count", "whoami", "show"]);

/**
 * Words that act on the account. A tool whose name holds one of them is never given to the assistant, whatever the
 * service says about it (Career OS never sends, deletes, archives, labels or moves anything, and never pays).
 */
const DENY_WORDS = new Set([
  "send", "forward", "reply", "respond", "delete", "remove", "trash", "untrash", "archive", "unarchive", "label", "unlabel",
  "move", "spam", "unspam", "mark", "unmark", "flag", "unflag", "modify", "update", "edit", "patch", "write", "create",
  "insert", "upload", "post", "publish", "share", "unshare", "invite", "submit", "cancel", "pay", "payment", "checkout",
  "purchase", "buy", "order", "transfer", "merge", "restore", "retire", "set", "apply", "resolve", "save", "start", "stop",
  "run", "execute", "approve", "reject", "rename", "duplicate", "import", "subscribe", "unsubscribe", "block", "unblock",
  "mute", "comment", "react", "schedule", "book", "add", "assign", "close", "reopen", "enable", "disable", "grant",
  "revoke", "sync", "convert", "spawn", "complete", "download", "open", "prepare", "link", "unlink", "upsert", "put",
  "clear", "reset", "empty", "purge", "destroy", "drop", "kill", "accept", "decline", "pin", "unpin", "star", "unstar",
  "snooze", "filter", "rule",
]);

/** « search_threads », « notion-get-users », « getMyAccount » → lower-case words. */
export function toolWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export type ToolDecision = "read" | "draft" | "denied-name" | "destructive" | "not-read-only";

/** Creating a draft is the one write allowed (the user reviews and sends it from their mailbox). */
function isDraftCreation(words: string[]) {
  const verbs = words.filter((w) => DENY_WORDS.has(w));
  return words.some((w) => w === "draft" || w === "drafts") && verbs.length === 1 && verbs[0] === "create";
}

/**
 * Whether the assistant may use a tool of a connected service: read-only tools (as the service declares them, or
 * named like a read when it says nothing) and draft creation. A name that acts on the account is refused even when
 * the service calls it read-only.
 */
export function remoteToolDecision(tool: RemoteToolInfo, prefix?: string): ToolDecision {
  const words = toolWords(tool.name).filter((w, i) => !(i === 0 && prefix && w === prefix.toLowerCase()));
  const hints = tool.annotations ?? {};
  if (hints.destructiveHint === true) return "destructive";
  if (isDraftCreation(words)) return "draft";
  if (words.some((w) => DENY_WORDS.has(w))) return "denied-name";
  if (hints.readOnlyHint === true) return "read";
  if (hints.readOnlyHint === undefined && READ_VERBS.has(words[0] ?? "")) return "read";
  return "not-read-only";
}

export const isAllowedRemoteTool = (tool: RemoteToolInfo, prefix?: string) => {
  const d = remoteToolDecision(tool, prefix);
  return d === "read" || d === "draft";
};

const MAX_TOOL_NAME = 64;

function shortHash(text: string) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(31, h) + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36).slice(0, 6);
}

/**
 * Name of a connected service's tool for the assistant: « gmail__search_threads ». Only letters, digits, _ and -,
 * 64 characters at most (the limit of the model APIs); a repeated service name is dropped (« notion-search » →
 * « notion__search »).
 */
export function namespacedToolName(prefix: string, name: string): string {
  const p = connectorPrefix(prefix);
  let rest = name.replace(/[^A-Za-z0-9_-]/g, "_");
  const lower = rest.toLowerCase();
  for (const sep of ["-", "_"]) if (lower.startsWith(`${p}${sep}`)) rest = rest.slice(p.length + 1);
  rest = rest.replace(/^_+/, "") || "tool";
  const full = `${p}__${rest}`;
  if (full.length <= MAX_TOOL_NAME) return full;
  const hash = shortHash(full);
  return `${full.slice(0, MAX_TOOL_NAME - hash.length - 1)}_${hash}`;
}

/** Prefix of a service's tools: lower-case letters and digits, 20 at most (« Product Hunt » → « producthunt »). */
export function connectorPrefix(label: string): string {
  const cleaned = label
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 20);
  return cleaned || "outil";
}

/** Prefix for a custom address: its main name (« mcp.example.com » → « example »), « local » for this computer. */
export function hostPrefix(host: string): string {
  const name = host.replace(/:\d+$/, "").toLowerCase();
  if (/^[\d.]+$/.test(name) || name.startsWith("[") || name === "localhost") return "local";
  const labels = name.split(".").filter((l) => !["www", "mcp", "api", "app"].includes(l));
  return connectorPrefix(labels[0] ?? name);
}

/** A prefix not used yet by another connection (« notion », « notion2 »…). */
export function uniquePrefix(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const p = connectorPrefix(base);
  if (!used.has(p) && p !== "mail") return p;
  for (let i = 2; ; i++) if (!used.has(`${p}${i}`)) return `${p}${i}`;
}

/** True for the name of a tool that comes from a connection (« gmail__search_threads »), or the mailbox tools. */
export const isConnectorToolName = (name: string) => name.includes("__") || name === "mail_search" || name === "mail_read";
