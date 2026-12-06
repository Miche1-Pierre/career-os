import { z } from "zod";

const schemaCache = new Map<string, Record<string, unknown>>();

/** JSON Schema of a tool's arguments (an object schema), as published on the MCP server and given to the models. */
export function inputSchemaFor(tool: { name: string; input: z.ZodType }) {
  let cached = schemaCache.get(tool.name);
  if (!cached) {
    const raw = z.toJSONSchema(tool.input, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
    delete raw.$schema;
    cached = raw.type === "object" ? raw : { type: "object", properties: {} };
    schemaCache.set(tool.name, cached);
  }
  return cached;
}
