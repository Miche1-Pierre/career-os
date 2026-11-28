/**
 * The Career OS tool registry, shared by every way an assistant can act in the app:
 *  - the MCP server (`/api/mcp`), used by Claude Code and Codex (in the in-app chat or from a terminal);
 *  - the in-app agent loop (`src/server/chat/agent.ts`), used with an API key, Ollama or a compatible service.
 * Same tools, same input validation, same handlers: there is one implementation of each tool (`./tools`).
 */
import { z } from "zod";
import { errorMessage, type Ctx } from "@/server/context";
import { TOOLS, type McpTool } from "./tools";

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

const schemaCache = new Map<string, Record<string, unknown>>();

/** JSON Schema of a tool's arguments, as published on the MCP server. */
export function inputSchemaFor(tool: Pick<McpTool, "name" | "input">) {
  let cached = schemaCache.get(tool.name);
  if (!cached) {
    const raw = z.toJSONSchema(tool.input, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
    delete raw.$schema;
    cached = raw.type === "object" ? raw : { type: "object", properties: {} };
    schemaCache.set(tool.name, cached);
  }
  return cached;
}

export function findTool(name: string): McpTool | undefined {
  return TOOLS.find((t) => t.name === name);
}

/** Tool definitions, optionally limited to some names (kept in registry order). */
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

const serialize = (value: unknown) => JSON.stringify(value ?? { ok: true }, (_k, v) => (v instanceof Date ? v.toISOString() : v), 1);

/** Validates the arguments and runs the tool. Never throws: errors come back as `isError` outcomes for the model. */
export async function executeTool(name: string, args: unknown, ctx: Ctx): Promise<ToolOutcome> {
  const tool = findTool(name);
  if (!tool) return { text: `Unknown tool: ${name}`, isError: true };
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
