import { describe, expect, it, vi } from "vitest";
import { connectorPrefix, hostPrefix, isAllowedRemoteTool, isConnectorToolName, mailProviderForAddress, namespacedToolName, remoteToolDecision, toolWords, uniquePrefix } from "@/lib/connections";
import { allowedTools } from "@/server/connections/remote";
import { summarizeTool } from "@/server/chat/chat";
import { serverT } from "@/server/i18n";

vi.mock("@/server/i18n", async (importOriginal) => (await import("./helpers/locale")).frenchByDefault(importOriginal));

/** Gmail's tools as its server lists them (names from Google's guide; no annotations, the worst case). */
const GMAIL = [
  "get_draft", "get_message", "get_thread", "list_drafts", "list_filters", "list_labels", "search_threads",
  "apply_sensitive_message_label", "apply_sensitive_thread_label", "create_draft", "create_filter", "create_label", "forward", "label_message", "label_thread",
  "mark_message_spam", "mark_thread_spam", "reply", "send_message", "trash_message", "trash_thread", "unlabel_message", "unlabel_thread",
  "unmark_message_spam", "unmark_thread_spam", "untrash_message", "untrash_thread", "update_draft", "update_label", "update_message_labels", "download_gmail_attachment",
].map((name) => ({ name, description: `${name} tool` }));

describe("which tools of a connected service the assistant may use", () => {
  it("keeps Gmail's read tools and draft creation, never sending, labelling, trashing or filters", () => {
    const kept = GMAIL.filter((t) => isAllowedRemoteTool(t, "gmail")).map((t) => t.name);
    expect(kept.sort()).toEqual(["create_draft", "get_draft", "get_message", "get_thread", "list_drafts", "list_filters", "list_labels", "search_threads"]);
    expect(remoteToolDecision({ name: "create_draft" })).toBe("draft");
    expect(remoteToolDecision({ name: "send_message" })).toBe("denied-name");
    expect(remoteToolDecision({ name: "update_draft" })).toBe("denied-name");
  });

  it("refuses a name that acts on the account even when the service calls it read-only", () => {
    expect(remoteToolDecision({ name: "ads_prepare_checkout", annotations: { readOnlyHint: true, destructiveHint: false } })).toBe("denied-name");
    expect(remoteToolDecision({ name: "send_message", annotations: { readOnlyHint: true } })).toBe("denied-name");
    expect(remoteToolDecision({ name: "open_launch_editor", annotations: { readOnlyHint: true } })).toBe("denied-name");
    expect(remoteToolDecision({ name: "get_my_account", annotations: { readOnlyHint: true, destructiveHint: false } })).toBe("read");
    expect(remoteToolDecision({ name: "ads_get_performance", annotations: { readOnlyHint: true } })).toBe("read");
  });

  it("follows the service's annotations: destructive never, read-only yes, unknown writes no", () => {
    expect(remoteToolDecision({ name: "search_products", annotations: { readOnlyHint: true } })).toBe("read");
    expect(remoteToolDecision({ name: "list_things", annotations: { destructiveHint: true } })).toBe("destructive");
    expect(remoteToolDecision({ name: "list_things", annotations: { readOnlyHint: false } })).toBe("not-read-only");
    expect(remoteToolDecision({ name: "do_magic" })).toBe("not-read-only");
    expect(remoteToolDecision({ name: "notion-search" }, "notion")).toBe("read");
    expect(remoteToolDecision({ name: "notion-fetch" }, "notion")).toBe("read");
    expect(remoteToolDecision({ name: "notion-create-pages" }, "notion")).toBe("denied-name");
    expect(remoteToolDecision({ name: "notion-update-page" }, "notion")).toBe("denied-name");
    expect(remoteToolDecision({ name: "getMyIssues" })).toBe("read");
    expect(toolWords("notion-get-users")).toEqual(["notion", "get", "users"]);
  });

  it("names the tools with the service's prefix, within the limits of the model APIs", () => {
    expect(namespacedToolName("gmail", "search_threads")).toBe("gmail__search_threads");
    expect(namespacedToolName("notion", "notion-search")).toBe("notion__search");
    expect(namespacedToolName("Product Hunt", "search_products")).toBe("producthunt__search_products");
    expect(namespacedToolName("linear", "list issues/with spaces")).toBe("linear__list_issues_with_spaces");
    const long = namespacedToolName("example", `get_${"x".repeat(100)}`);
    expect(long.length).toBeLessThanOrEqual(64);
    expect(long).toMatch(/^example__get_x+_[a-z0-9]+$/);
    expect(namespacedToolName("example", `get_${"x".repeat(100)}`)).toBe(long);
    expect(connectorPrefix("Prodüct Hunt!")).toBe("producthunt");
    expect(hostPrefix("mcp.example.com")).toBe("example");
    expect(hostPrefix("www.notes-app.io")).toBe("notesapp");
    expect(hostPrefix("127.0.0.1:3742")).toBe("local");
    expect(hostPrefix("localhost:8080")).toBe("local");
    expect(uniquePrefix("notion", ["notion", "notion2"])).toBe("notion3");
    expect(uniquePrefix("mail", [])).toBe("mail2");
    expect(isConnectorToolName("gmail__search_threads")).toBe(true);
    expect(isConnectorToolName("mail_search")).toBe(true);
    expect(isConnectorToolName("search")).toBe(false);
  });

  it("builds the assistant's list: filtered, renamed, schema cleaned, no duplicates", () => {
    const tools = allowedTools("gmail", [
      { name: "search_threads", description: "Search threads", inputSchema: { $schema: "x", type: "object", properties: { query: { type: "string" } } } },
      { name: "send_message", description: "Send" },
      { name: "create_draft", description: "Create a draft" },
      { name: "get_thread" },
      { name: "get_thread" },
    ]);
    expect(tools.map((t) => t.exposedName)).toEqual(["gmail__search_threads", "gmail__create_draft", "gmail__get_thread"]);
    expect(tools[0].inputSchema).toEqual({ type: "object", properties: { query: { type: "string" } } });
    expect(tools[1].draft).toBe(true);
    expect(tools[2].inputSchema).toEqual({ type: "object", properties: {} });
  });

  it("guesses the mail service from the address", () => {
    expect(mailProviderForAddress("Jean.Dupont@GMAIL.com")).toBe("gmail");
    expect(mailProviderForAddress("x@icloud.com")).toBe("icloud");
    expect(mailProviderForAddress("x@wanadoo.fr")).toBe("orange");
    expect(mailProviderForAddress("x@exemple.org")).toBe("other");
  });
});

describe("the chat line of the connections' tools", () => {
  it("labels them and carries the « Connect » button of a connection request", async () => {
    const [t, tc] = await Promise.all([serverT("server.chat", "fr"), serverT("connections.chat", "fr")]);
    expect(summarizeTool("mcp__career-os__connection_request", { target: "mail", mailProvider: "gmail" }, t, tc)).toEqual({
      name: "connection_request",
      summary: "Proposition de connexion",
      connect: { target: "mail", mailProvider: "gmail" },
    });
    expect(summarizeTool("connection_request", { target: "nope" }, t, tc).connect).toBeUndefined();
    expect(summarizeTool("mail_search", { person: "Jean Dupont" }, t, tc).summary).toBe("Recherche dans ta boîte mail · Jean Dupont");
    expect(summarizeTool("mcp__career-os__gmail__search_threads", { query: "from:jean" }, t, tc).summary).toBe("Gmail : search threads · from:jean");
    // Without the connections' labels (older callers), the name is shown.
    expect(summarizeTool("mail_search", {}, t).summary).toBe("mail search");
  });
});
