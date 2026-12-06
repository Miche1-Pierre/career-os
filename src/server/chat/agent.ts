/**
 * In-app agent loop, for the assistants reached over an API (Claude or OpenAI with a key, Ollama, compatible services):
 * the model answers, asks for tools, the loop runs them through the shared registry (the same implementations as the
 * MCP server) and sends the results back, until the model gives its final answer.
 *
 * Limits: a maximum number of tool rounds, one deadline for the whole turn, tool results cut to a size the model can
 * read. Errors are plain words in the user's language (AppError) so the chat can show them as they are.
 */
import { AppError, type Ctx } from "@/server/context";
import { allToolDefinitions, executeTool, type ToolOutcome } from "@/server/mcp/registry";
import type { AgentMessage, ChatModel, ToolSpec } from "@/server/ai/providers/types";
import { serverT, type ServerT } from "@/server/i18n";
import { readWebPageTool } from "./web-tools";

export interface AgentTool extends ToolSpec {
  run: (args: Record<string, unknown>) => Promise<ToolOutcome>;
}

/**
 * Tools given to small local models: the everyday ones. 53 tool descriptions would fill most of a local model's
 * memory and confuse it; cloud models get them all.
 */
export const ESSENTIAL_TOOLS = [
  "get_today",
  "search",
  "list_opportunities",
  "get_opportunity",
  "check_duplicates",
  "create_opportunity",
  "update_opportunity",
  "set_status",
  "log_event",
  "follow_up",
  "add_interview",
  "add_task",
  "render_email_template",
  "get_profile",
  "get_calendar",
  "get_analytics",
  "get_reference",
  "capture",
  "list_moves",
  "list_contacts",
  "upsert_contact",
  "connections_list",
  "connection_request",
] as const;

/**
 * The Career OS tools for a model, with those of the connections (small local models get the mailbox only), plus a
 * page reader when the provider cannot read the web itself.
 */
export async function agentTools(model: Pick<ChatModel, "local" | "serverWebTools">, ctx: Ctx): Promise<AgentTool[]> {
  const definitions = await allToolDefinitions({ names: model.local ? ESSENTIAL_TOOLS : undefined, mailOnly: model.local });
  const tools: AgentTool[] = definitions.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: t.parameters,
    run: (args) => executeTool(t.name, args, ctx),
  }));
  if (!model.serverWebTools) tools.push(readWebPageTool);
  return tools;
}

export type AgentEvent = { type: "text"; delta: string } | { type: "tool"; name: string; input: unknown };

export interface AgentRunOptions {
  model: ChatModel;
  system: string;
  /** Earlier messages of the conversation, ending with the new user message. */
  history: AgentMessage[];
  tools: AgentTool[];
  onEvent: (event: AgentEvent) => void;
  signal?: AbortSignal;
  /** Maximum tool rounds in one answer. */
  maxSteps?: number;
  /** Deadline of the whole answer. */
  timeoutMs?: number;
  /** Size of a tool result given back to the model. */
  maxToolResultChars?: number;
  /** Texts shown in the chat (notes, errors); the user's language by default. */
  t?: ServerT<"server.chat">;
}

export interface AgentRunResult {
  text: string;
  model: string | null;
  steps: number;
  stopped: "done" | "max_steps";
}

/** Told to the model when a tool result is cut (instructions for the model, not shown to the user). */
const TRUNCATED_NOTE = "\n… (résultat coupé : demande moins d'éléments à la fois, ou utilise un filtre)"; // i18n-ignore: for the model

function truncate(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max)}${TRUNCATED_NOTE}` : text;
}

function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (v) => (signal.removeEventListener("abort", onAbort), resolve(v)),
      (e) => (signal.removeEventListener("abort", onAbort), reject(e)),
    );
  });
}

export async function runAgent(options: AgentRunOptions): Promise<AgentRunResult> {
  const { model, system, tools, onEvent } = options;
  const t = options.t ?? (await serverT("server.chat"));
  const maxSteps = options.maxSteps ?? (model.local ? 12 : 24);
  const timeoutMs = options.timeoutMs ?? 900_000;
  const maxChars = options.maxToolResultChars ?? (model.local ? 12_000 : 40_000);
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  const specs: ToolSpec[] = tools.map(({ name, description, parameters }) => ({ name, description, parameters }));
  const byName = new Map(tools.map((t) => [t.name, t]));
  const messages: AgentMessage[] = [...options.history];
  let text = "";
  let lastModel: string | null = null;
  let afterTool = false;

  const emitText = (delta: string) => {
    if (!delta) return;
    if (afterTool && text.trim() && !text.endsWith("\n\n")) {
      text += "\n\n";
      onEvent({ type: "text", delta: "\n\n" });
    }
    afterTool = false;
    text += delta;
    onEvent({ type: "text", delta });
  };
  const fail = (error: unknown): never => {
    if (options.signal?.aborted) throw new AppError("UNAVAILABLE", t("agent.stopped"));
    if (deadline.aborted) throw new AppError("UNAVAILABLE", t("agent.timeout", { minutes: Math.max(1, Math.round(timeoutMs / 60_000)) }));
    throw error instanceof AppError ? error : new AppError("UNAVAILABLE", error instanceof Error ? error.message : String(error));
  };

  for (let step = 0; ; step++) {
    let turn;
    try {
      turn = await model.turn({ system, messages, tools: specs, signal, onText: emitText });
    } catch (error) {
      return fail(error);
    }
    lastModel = turn.model ?? lastModel;
    for (const s of turn.serverTools ?? []) onEvent({ type: "tool", name: s.name, input: s.input });
    if (turn.stop === "refusal") throw new AppError("UNAVAILABLE", t("agent.refused"));
    messages.push({ role: "assistant", content: turn.text, toolCalls: turn.toolCalls, raw: turn.raw });

    const pending = turn.stop === "pause" || turn.toolCalls.length > 0;
    if (!pending) {
      if (turn.stop === "max_tokens") emitText(`\n\n${t("agent.cutOff")}`);
      return { text, model: lastModel, steps: step, stopped: "done" };
    }
    if (step >= maxSteps) {
      afterTool = true;
      emitText(t("agent.maxSteps"));
      return { text, model: lastModel, steps: step, stopped: "max_steps" };
    }
    // Tools run one after the other: they write to the same records, in the order the model asked.
    for (const call of turn.toolCalls) {
      onEvent({ type: "tool", name: call.name, input: call.arguments });
      const tool = byName.get(call.name);
      let outcome: ToolOutcome;
      if (!tool) outcome = { text: `Unknown tool: ${call.name}. Use only the tools you were given.`, isError: true };
      else if (typeof call.arguments === "string") outcome = { text: "Invalid arguments: they are not valid JSON. Call the tool again with a JSON object.", isError: true };
      else {
        try {
          outcome = await raceAbort(tool.run(call.arguments), signal);
        } catch (error) {
          if (signal.aborted) return fail(error);
          outcome = { text: `Error: ${error instanceof Error ? error.message : String(error)}`, isError: true };
        }
      }
      messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: truncate(outcome.text, maxChars), isError: outcome.isError });
    }
    afterTool = true;
  }
}
