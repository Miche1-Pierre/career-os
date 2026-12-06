/**
 * Connections (Paramètres → Connexions): the user's other accounts the assistant can read when asked.
 * Pure and client-safe: the catalog shown in the settings and the chat, the mail services, and the rules that decide
 * which tools of a connected service the assistant may use (read and draft only: never send, delete, archive, label
 * or move).
 *
 * The catalog only holds services the user connects in one click (« Connecter », the service's sign-in page if
 * needed, done): their server for assistants lets an app register itself (OAuth dynamic client registration), checked
 * live (docs/developers/connectors-setup.md). Nobody has to create an app or paste a key for them.
 */

// ---------------------------------------------------------------------------
// Mailboxes (read with a password made for apps)
// ---------------------------------------------------------------------------

export const MAIL_PROVIDER_IDS = ["gmail", "icloud", "yahoo", "outlook", "fastmail", "orange", "free", "other"] as const;
export type MailProviderId = (typeof MAIL_PROVIDER_IDS)[number];

export interface MailProvider {
  id: MailProviderId;
  /** Brand name (null: « Autre » in the user's language). */
  name: string | null;
  host: string;
  port: number;
  /**
   * « app »: the service asks for a password made for apps; « account »: the usual password of the mailbox;
   * « none »: the service no longer lets other apps in with a password (Outlook.com, Hotmail, Live).
   */
  password: "app" | "account" | "none";
  /** Official page where the password for apps is made (opened by « Créer le mot de passe »). */
  createUrl: string | null;
  /** Official article that explains it. */
  helpUrl: string | null;
  /** Gmail: the page that turns on the 2-step verification, needed before a password for apps. */
  twoStepUrl?: string;
  domains: readonly string[];
}

// i18n-ignore-start: brand names, official pages and server addresses
export const MAIL_PROVIDERS: readonly MailProvider[] = [
  {
    id: "gmail",
    name: "Gmail",
    host: "imap.gmail.com",
    port: 993,
    password: "app",
    createUrl: "https://myaccount.google.com/apppasswords",
    helpUrl: "https://support.google.com/accounts/answer/185833",
    twoStepUrl: "https://myaccount.google.com/signinoptions/twosv",
    domains: ["gmail.com", "googlemail.com"],
  },
  { id: "icloud", name: "iCloud", host: "imap.mail.me.com", port: 993, password: "app", createUrl: "https://account.apple.com/", helpUrl: "https://support.apple.com/102654", domains: ["icloud.com", "me.com", "mac.com"] },
  { id: "yahoo", name: "Yahoo", host: "imap.mail.yahoo.com", port: 993, password: "app", createUrl: "https://login.yahoo.com/account/security", helpUrl: "https://help.yahoo.com/kb/SLN15241.html", domains: ["yahoo.com", "yahoo.fr", "ymail.com", "rocketmail.com"] },
  {
    id: "outlook",
    name: "Outlook.com",
    host: "outlook.office365.com",
    port: 993,
    password: "none",
    createUrl: null,
    helpUrl: null,
    domains: ["outlook.com", "outlook.fr", "hotmail.com", "hotmail.fr", "live.com", "live.fr", "msn.com"],
  },
  { id: "fastmail", name: "Fastmail", host: "imap.fastmail.com", port: 993, password: "app", createUrl: "https://app.fastmail.com/settings/security", helpUrl: "https://www.fastmail.help/hc/en-us/articles/360058752854", domains: ["fastmail.com", "fastmail.fm"] },
  { id: "orange", name: "Orange", host: "imap.orange.fr", port: 993, password: "account", createUrl: null, helpUrl: null, domains: ["orange.fr", "wanadoo.fr"] },
  { id: "free", name: "Free", host: "imap.free.fr", port: 993, password: "account", createUrl: null, helpUrl: null, domains: ["free.fr"] },
  { id: "other", name: null, host: "", port: 993, password: "account", createUrl: null, helpUrl: null, domains: [] },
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
// Catalog: online services connected in one click (sign-in in a browser window)
// ---------------------------------------------------------------------------

export const CONNECTOR_CATEGORIES = ["mail", "documents", "notes", "meetings", "other"] as const;
export type ConnectorCategory = (typeof CONNECTOR_CATEGORIES)[number];

export const CONNECTOR_IDS = ["gmail", "notion", "todoist", "clickup", "airtable", "linear", "canva", "granola", "fireflies", "otter", "producthunt"] as const;
export type ConnectorId = (typeof CONNECTOR_IDS)[number];

export interface Connector {
  id: ConnectorId;
  /** Brand name. */
  name: string;
  category: ConnectorCategory;
  /** Address of the service's server for assistants (checked live: it answers and publishes how to sign in). */
  url: string;
  /**
   * Access asked for, when the service publishes a read-only one; null: what the service asks by default (the
   * assistant still only gets its read tools).
   */
  scope: string | null;
  /** Prefix of its tools for the assistant (notion__search). */
  prefix: string;
  /** Brand color of its logo (hex, no #). */
  color: string;
  /**
   * Only shown when this installation provides an access of its own (Gmail: Google lets no app register itself, see
   * CAREER_OS_GOOGLE_CLIENT_ID). Hidden otherwise: no broken card, nothing to paste.
   */
  requires?: "google";
  /** Tools of the service never offered (need an access that is not asked for, or useless here). */
  excludeTools?: readonly string[];
  /** What it gives, for the model (connections_list). */
  gives: string;
}

// i18n-ignore-start: brand names, addresses, access names and notes for the model
export const CONNECTORS: readonly Connector[] = [
  {
    id: "gmail",
    name: "Gmail",
    category: "mail",
    // The address for assistants that cannot show Google's own approval questions (« v1self »).
    url: "https://gmailmcp.googleapis.com/mcp/v1self",
    // Read the mailbox and create drafts; openid + email give the account's address to show in the settings.
    scope: "openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose",
    prefix: "gmail",
    color: "EA4335",
    requires: "google",
    gives: "Gmail's own tools: search and read threads, create drafts (the user sends them)",
  },
  { id: "notion", name: "Notion", category: "notes", url: "https://mcp.notion.com/mcp", scope: null, prefix: "notion", color: "000000", gives: "search and read the user's Notion pages and databases" },
  { id: "todoist", name: "Todoist", category: "notes", url: "https://ai.todoist.net/mcp", scope: null, prefix: "todoist", color: "E44332", gives: "find and read the user's Todoist tasks and projects" },
  { id: "clickup", name: "ClickUp", category: "notes", url: "https://mcp.clickup.com/mcp", scope: "read", prefix: "clickup", color: "7B68EE", gives: "search and read the user's ClickUp tasks, lists and docs" },
  {
    id: "airtable",
    name: "Airtable",
    category: "notes",
    url: "https://mcp.airtable.com/mcp",
    scope: "data.records:read data.recordComments:read schema.bases:read workspacesAndBases:read",
    prefix: "airtable",
    color: "18BFFF",
    gives: "read the user's Airtable bases (for example a job search tracker)",
  },
  { id: "linear", name: "Linear", category: "notes", url: "https://mcp.linear.app/mcp", scope: "read", prefix: "linear", color: "5E6AD2", gives: "read the user's Linear issues, projects and documents" },
  {
    id: "canva",
    name: "Canva",
    category: "documents",
    url: "https://mcp.canva.com/mcp",
    scope: "profile:read design:meta:read design:content:read folder:read asset:read brandtemplate:meta:read brandtemplate:content:read comment:read",
    prefix: "canva",
    color: "00C4CC",
    gives: "search the user's Canva designs and read their text (a CV, a cover letter, a portfolio)",
  },
  { id: "granola", name: "Granola", category: "meetings", url: "https://mcp.granola.ai/mcp", scope: null, prefix: "granola", color: "3F7D4E", gives: "search and read the user's meeting notes and transcripts (interviews)" },
  { id: "fireflies", name: "Fireflies", category: "meetings", url: "https://api.fireflies.ai/mcp", scope: null, prefix: "fireflies", color: "7B3FE4", gives: "read the user's meeting transcripts and summaries (interviews)" },
  { id: "otter", name: "Otter", category: "meetings", url: "https://mcp.otter.ai/mcp", scope: "profile:read conversations:read", prefix: "otter", color: "1F6FEB", gives: "search and read the user's Otter conversations (interviews)" },
  {
    id: "producthunt",
    name: "Product Hunt",
    category: "other",
    url: "https://mcp.producthunt.com/mcp",
    scope: "mcp:account launches:read",
    prefix: "producthunt",
    color: "DA552F",
    gives: "search products and startups on Product Hunt, read reviews (company research)",
  },
];
// i18n-ignore-end

export function connector(id: string | null | undefined): Connector | null {
  return CONNECTORS.find((c) => c.id === id) ?? null;
}

/** The connector of a tool prefix (« notion », « notion2 » → Notion). */
export function connectorForPrefix(prefix: string): Connector | null {
  const base = prefix.replace(/\d+$/, "");
  return CONNECTORS.find((c) => c.prefix === base) ?? null;
}

/** What this installation provides on top of the catalog (Gmail needs a Google access of the installation's own). */
export interface ConnectorAvailability {
  google: boolean;
}

/** The catalog the user sees: services that need something this installation lacks are left out. */
export function visibleConnectors(availability: ConnectorAvailability): Connector[] {
  return CONNECTORS.filter((c) => !c.requires || availability[c.requires]);
}

/** Search in the catalog: name, then the words of its description (already in the user's language). */
export function matchesConnectorSearch(query: string, name: string, description: string): boolean {
  const fold = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  const text = fold(`${name} ${description}`);
  return words.every((w) => text.includes(w));
}

/** What the chat can offer to connect: a mailbox (any service) or one of the catalog's services. */
export const CONNECT_TARGETS = ["mail", ...CONNECTOR_IDS] as const;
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
