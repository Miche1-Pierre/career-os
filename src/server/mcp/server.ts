/**
 * Minimal, dependency-free MCP server (Streamable HTTP transport, stateless, JSON responses).
 * Spec: https://modelcontextprotocol.io — supports initialize, ping, tools/list, tools/call (+ empty resources/prompts).
 */
import { CLAUDE, type Ctx } from "@/server/context";
import { isConnectorToolName } from "@/lib/connections";
import { MCP_INSTRUCTIONS } from "./tools";
import { allToolDefinitions, executeTool } from "./registry";

export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const SERVER_INFO = { name: "career-os", title: "Career OS", version: "1.0.0" };

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: string | number | null; result: unknown }
  | { jsonrpc: "2.0"; id: string | number | null; error: { code: number; message: string; data?: unknown } };

/** Career OS's tools, then those of the connections (mailbox, connected services: « gmail__search_threads »). */
export async function listToolsResult() {
  const tools = await allToolDefinitions();
  return {
    tools: tools.map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema: t.parameters,
      annotations: { title: t.title, readOnlyHint: t.readOnly, destructiveHint: t.destructive, openWorldHint: isConnectorToolName(t.name) },
    })),
  };
}

async function callTool(params: Record<string, unknown> | undefined, ctx: Ctx) {
  const name = String(params?.name ?? "");
  const outcome = await executeTool(name, params?.arguments ?? {}, ctx);
  if (outcome.isError) return { content: [{ type: "text", text: outcome.text }], isError: true };
  return { content: [{ type: "text", text: outcome.text }], structuredContent: outcome.structured, isError: false };
}

async function handleOne(message: JsonRpcRequest, ctx: Ctx): Promise<JsonRpcResponse | null> {
  const isNotification = message.id === undefined || message.id === null;
  if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return { jsonrpc: "2.0", id: message?.id ?? null, error: { code: -32600, message: "Invalid Request" } };
  }
  if (isNotification) return null; // notifications/initialized, notifications/cancelled…
  const id = message.id as string | number;
  switch (message.method) {
    case "initialize": {
      const requested = String(message.params?.protocolVersion ?? "");
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : SUPPORTED_PROTOCOL_VERSIONS[1];
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false }, resources: {}, prompts: {} },
          serverInfo: SERVER_INFO,
          instructions: MCP_INSTRUCTIONS,
        },
      };
    }
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return { jsonrpc: "2.0", id, result: await listToolsResult() };
    case "tools/call":
      return { jsonrpc: "2.0", id, result: await callTool(message.params, ctx) };
    case "resources/list":
      return { jsonrpc: "2.0", id, result: { resources: [] } };
    case "resources/templates/list":
      return { jsonrpc: "2.0", id, result: { resourceTemplates: [] } };
    case "prompts/list":
      return { jsonrpc: "2.0", id, result: { prompts: [] } };
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${message.method}` } };
  }
}

/** `ctx`: who acts (Claude by default; the in-app chat run by another assistant passes AI). */
export async function handleMcpPayload(payload: unknown, ctx: Ctx = CLAUDE): Promise<unknown | null> {
  if (Array.isArray(payload)) {
    const results = (await Promise.all(payload.map((m) => handleOne(m as JsonRpcRequest, ctx)))).filter(Boolean);
    return results.length ? results : null;
  }
  return handleOne(payload as JsonRpcRequest, ctx);
}
