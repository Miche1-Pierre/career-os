/**
 * The Career OS tool registry, shared by every way an assistant can act in the app:
 *  - the MCP server (`/api/mcp`), used by Claude Code and Codex (in the in-app chat or from a terminal);
 *  - the in-app agent loop (`src/server/chat/agent.ts`), used with an API key, Ollama or a compatible service.
 * Same tools, same input validation, same handlers: there is one implementation of each tool (`./tools`).
 *
 * The connections (Paramètres → Connexions) add their tools here too (`src/server/connections/tools.ts`): the mailbox
 * tools and the read tools of connected online services. A slow or broken service never breaks the list.
 */
import { errorMessage, type Ctx } from "@/server/context";
import { connectorTools, findConnectorTool } from "@/server/connections/tools";
import { TOOLS, type McpTool } from "./tools";
import { inputSchemaFor } from "./schema";

export { inputSchemaFor };

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  /** JSON Schema of the arguments (an object schema). */
  parameters: Record<string, unknown>;
  readOnly: boolean;
  destructive: boolean;
}

export interface ToolOutcome {
  /** What the model reads (JSON text, or the error message). */
  text: string;
  /** Parsed result (object), when the call succeeded. */
  structured?: Record<string, unknown>;
  isError: boolean;
}

export function findTool(name: string): McpTool | undefined {
  return TOOLS.find((t) => t.name === name);
}

/** Tool definitions of Career OS itself, optionally limited to some names (kept in registry order). */
export function toolDefinitions(names?: readonly string[]): ToolDefinition[] {
  const wanted = names ? new Set(names) : null;
  return TOOLS.filter((t) => !wanted || wanted.has(t.name)).map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description,
    parameters: inputSchemaFor(t),
    readOnly: !!t.readOnly,
    destructive: !!t.destructive,
  }));
}

/**
 * Every tool an assistant can use now: Career OS's own, then the connections' (mailbox, connected services).
 * `local`: small local models get the essential tools and the mailbox only.
 */
export async function allToolDefinitions(options: { names?: readonly string[]; mailOnly?: boolean; timeoutMs?: number } = {}): Promise<ToolDefinition[]> {
  const own = toolDefinitions(options.names);
  let extra: ToolDefinition[] = [];
  try {
    extra = (await connectorTools({ mailOnly: options.mailOnly, timeoutMs: options.timeoutMs })).map(({ name, title, description, parameters, readOnly, destructive }) => ({ name, title, description, parameters, readOnly, destructive }));
  } catch (error) {
    console.error("[connections] tools unavailable:", errorMessage(error));
  }
  const taken = new Set(own.map((t) => t.name));
  return [...own, ...extra.filter((t) => !taken.has(t.name))];
}

const serialize = (value: unknown) => JSON.stringify(value ?? { ok: true }, (_k, v) => (v instanceof Date ? v.toISOString() : v), 1);

/** Validates the arguments and runs the tool. Never throws: errors come back as `isError` outcomes for the model. */
export async function executeTool(name: string, args: unknown, ctx: Ctx): Promise<ToolOutcome> {
  const tool = findTool(name);
  if (!tool) {
    const connector = await findConnectorTool(name).catch(() => null);
    if (!connector) return { text: `Unknown tool: ${name}`, isError: true };
    try {
      return await connector.run((args && typeof args === "object" ? args : {}) as Record<string, unknown>);
    } catch (error) {
      return { text: `Error: ${errorMessage(error)}`, isError: true };
    }
  }
  const parsed = tool.input.safeParse(args ?? {});
  if (!parsed.success) return { text: `Invalid arguments: ${errorMessage(parsed.error)}`, isError: true };
  try {
    const result = await tool.handler(parsed.data as never, ctx);
    const text = serialize(result);
    const value = JSON.parse(text) as unknown;
    const structured = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : { result: value };
    return { text, structured, isError: false };
  } catch (error) {
    return { text: `Error: ${errorMessage(error)}`, isError: true };
  }
}
