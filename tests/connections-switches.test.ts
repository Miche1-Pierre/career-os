import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CLAUDE } from "@/server/context";
import { allToolDefinitions, executeTool } from "@/server/mcp/registry";
import { handleMcpPayload } from "@/server/mcp/server";
import { patchConnectionSecrets, saveConnectionRecord } from "@/server/connections/store";
import { invalidateConnectorTools } from "@/server/connections/tools";
import { connectionsOverview, connectMailbox, setConnectionTool } from "@/server/services/connections";
import { createTestDb, useTempStorage } from "./helpers/db";

vi.mock("@/server/i18n", async (importOriginal) => (await import("./helpers/locale")).frenchByDefault(importOriginal));

/** A public service whose tools were just read (so the registry does not call it), and a mailbox. */
const calls: string[] = [];
function serve(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = new Request(input, init);
  return (async () => {
    const msg = (await req.json().catch(() => ({}))) as { id?: number; method?: string; params?: { name?: string; protocolVersion?: string } };
    if (msg.id === undefined) return new Response(null, { status: 202 });
    const json = (result: unknown) => new Response(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }), { headers: { "content-type": "application/json" } });
    if (msg.method === "initialize") return json({ protocolVersion: msg.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "notes", version: "1" } });
    if (msg.method === "tools/call") {
      calls.push(String(msg.params?.name));
      return json({ content: [{ type: "text", text: "ok" }] });
    }
    return json({ tools: [] });
  })();
}

let notesId = "";
let mailId = "";

beforeAll(async () => {
  useTempStorage();
  await createTestDb();
  vi.stubGlobal("fetch", vi.fn(serve));
  const record = saveConnectionRecord({
    kind: "mcp",
    preset: "custom",
    label: "notes.example.com",
    prefix: "notes",
    status: "connected",
    account: null,
    scopes: [],
    lastError: null,
    lastErrorAt: null,
    url: "https://notes.example.com/mcp",
    signedIn: false,
    tools: [
      { name: "search_notes", exposedName: "notes__search_notes", title: "Search notes", description: "Search the notes", inputSchema: { type: "object" }, draft: false },
      { name: "get_note", exposedName: "notes__get_note", title: null, description: "Read one note", inputSchema: { type: "object" }, draft: false },
    ],
    toolsFetchedAt: new Date().toISOString(),
  });
  notesId = record.id;
  const mailbox = saveConnectionRecord({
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
  mailId = mailbox.id;
  patchConnectionSecrets(mailId, { password: "abcdefghijklmnop" });
  invalidateConnectorTools();
});
afterAll(() => vi.unstubAllGlobals());

const names = async () => (await allToolDefinitions()).map((t) => t.name);

describe("one switch per feature, followed by every assistant", () => {
  it("lists every feature of a connection with its switch, all on at first", () => {
    const notes = connectionsOverview().connections.find((c) => c.id === notesId)!;
    expect(notes.tools.map((t) => [t.name, t.enabled])).toEqual([
      ["search_notes", true],
      ["get_note", true],
    ]);
    expect(notes.toolCount).toBe(2);
    const mail = connectionsOverview().connections.find((c) => c.id === mailId)!;
    expect(mail.tools.map((t) => t.name)).toEqual(["mail_search", "mail_read"]);
  });

  it("a feature switched off leaves the registry, the MCP server and connections_list, and is refused if called", async () => {
    expect(await names()).toEqual(expect.arrayContaining(["notes__search_notes", "notes__get_note", "mail_search", "mail_read"]));
    const view = await setConnectionTool(notesId, "get_note", false);
    expect(view.tools.find((t) => t.name === "get_note")?.enabled).toBe(false);
    expect(view.toolCount).toBe(1);

    expect(await names()).not.toContain("notes__get_note");
    expect(await names()).toContain("notes__search_notes");
    const listed = (await handleMcpPayload({ jsonrpc: "2.0", id: 1, method: "tools/list" })) as { result: { tools: { name: string }[] } };
    expect(listed.result.tools.map((t) => t.name)).not.toContain("notes__get_note");
    expect((await executeTool("notes__get_note", { id: "1" }, CLAUDE)).text).toBe("Unknown tool: notes__get_note");
    expect(calls).not.toContain("get_note");
    const assistant = (await executeTool("connections_list", {}, CLAUDE)).structured as { connected: { name: string; tools: string[] }[] };
    expect(assistant.connected.find((c) => c.name === "notes.example.com")?.tools).toEqual(["notes__search_notes"]);

    // The other one still works.
    expect((await executeTool("notes__search_notes", { query: "x" }, CLAUDE)).isError).toBe(false);
    expect(calls).toEqual(["search_notes"]);
  });

  it("switched back on, it is offered again", async () => {
    await setConnectionTool(notesId, "get_note", true);
    expect(await names()).toContain("notes__get_note");
  });

  it("works for the mailbox's two features too", async () => {
    await setConnectionTool(mailId, "mail_read", false);
    const now = await names();
    expect(now).toContain("mail_search");
    expect(now).not.toContain("mail_read");
    expect((await executeTool("mail_read", { id: `${mailId}:INBOX:7:1` }, CLAUDE)).text).toBe("Unknown tool: mail_read");
    await setConnectionTool(mailId, "mail_search", false);
    expect((await names()).filter((n) => n.startsWith("mail_"))).toEqual([]);
    await setConnectionTool(mailId, "mail_read", true);
    await setConnectionTool(mailId, "mail_search", true);
  });

  it("refuses a feature the connection does not have", async () => {
    await expect(setConnectionTool(notesId, "delete_everything", true)).rejects.toThrow(/n'existe plus pour ce service/);
    await expect(setConnectionTool("missing", "get_note", true)).rejects.toThrow(/n'existe plus/);
  });
});

describe("Outlook.com", () => {
  it("is refused in plain words before any password is checked", async () => {
    await expect(connectMailbox({ address: "lea@hotmail.fr", password: "secret" })).rejects.toThrow(/Microsoft ne laisse plus/);
    await expect(connectMailbox({ provider: "outlook", address: "lea@outlook.com", password: "secret" })).rejects.toThrow(/Import rapide/);
  });
});
