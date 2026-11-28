/**
 * Claude with an API key (Anthropic Messages API, official SDK): structured answers (output_config.format), and the
 * chat model of the in-app agent loop (streaming, Career OS tools, plus Anthropic's own web search and web fetch).
 */
import Anthropic from "@anthropic-ai/sdk";
import { AppError } from "@/server/context";
import { explainClaudeError } from "../credentials";
import { parseJsonLoose, type FetchLike } from "./http";
import type { AgentMessage, ChatModel, ModelTurn, ProviderCall, ProviderResult, ToolCall, ToolSpec } from "./types";

export const DEFAULT_ANTHROPIC_MODEL = "claude-opus-5-5";
export const ANTHROPIC_CHAT_MODELS = { sonnet: "claude-sonnet-5-5", opus: "claude-opus-5-5", haiku: "claude-haiku-5-5" } as const;
/** Cheapest call that proves the key works and the account has credit. */
const CHECK_MODEL = "claude-haiku-5-5";

/** Claude Code aliases (opus, sonnet, haiku) kept in Settings work here too. */
export function anthropicModelId(model: string | null | undefined, fallback: string = DEFAULT_ANTHROPIC_MODEL): string {
  const m = model?.trim();
  if (!m) return fallback;
  return ANTHROPIC_CHAT_MODELS[m as keyof typeof ANTHROPIC_CHAT_MODELS] ?? m;
}

/** Server-side refusal fallback, on the models that support it. */
function fallbackParams(model: string) {
  return /^claude-(opus-5|opus-5-5|sonnet-5-5|fable-5)/.test(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {};
}

const WEB_TOOLS = [
  { type: "web_search_20260209" as const, name: "web_search" as const, max_uses: 8 },
  { type: "web_fetch_20260209" as const, name: "web_fetch" as const, max_uses: 12 },
];

function client(apiKey: string, timeoutMs: number, doFetch?: FetchLike) {
  return new Anthropic({ apiKey, maxRetries: 2, timeout: timeoutMs, ...(doFetch ? { fetch: doFetch as typeof fetch } : {}) });
}

/** Plain-French version of an Anthropic API error. */
export function explainAnthropicError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof Anthropic.AuthenticationError) return new AppError("UNAVAILABLE", "Anthropic refuse ta clé Claude : vérifie qu'elle est complète et toujours active, puis colle-la à nouveau dans Paramètres → Assistant IA.");
  if (error instanceof Anthropic.PermissionDeniedError) return new AppError("UNAVAILABLE", "Cette clé n'a pas accès à ce modèle Claude. Vérifie ton compte sur console.anthropic.com.");
  if (error instanceof Anthropic.NotFoundError) return new AppError("UNAVAILABLE", "Ce modèle Claude n'est pas disponible avec ta clé : choisis-en un autre dans Paramètres → Assistant IA.");
  if (error instanceof Anthropic.RateLimitError) return new AppError("UNAVAILABLE", "Claude est très sollicité ou ta limite est atteinte : réessaie dans une minute.");
  if (error instanceof Anthropic.APIConnectionTimeoutError) return new AppError("UNAVAILABLE", "Claude met trop de temps à répondre. Réessaie dans un instant.");
  if (error instanceof Anthropic.APIUserAbortError) return new AppError("UNAVAILABLE", "Arrêté.");
  if (error instanceof Anthropic.APIConnectionError) return new AppError("UNAVAILABLE", "Impossible de joindre Anthropic : vérifie ta connexion internet.");
  if (error instanceof Anthropic.APIError) {
    const explained = explainClaudeError(error.message);
    if (explained !== error.message) return new AppError("UNAVAILABLE", explained);
    if ((error.status ?? 0) >= 500) return new AppError("UNAVAILABLE", `Anthropic a un souci de son côté (erreur ${error.status}). Réessaie dans un instant.`);
    return new AppError("UNAVAILABLE", `Anthropic a refusé la demande (erreur ${error.status}).`);
  }
  return new AppError("UNAVAILABLE", error instanceof Error ? error.message : String(error));
}

/** A one-token call: proves the key is accepted and that the account has credit (listing models would not show that). */
export async function checkAnthropicAccess(apiKey: string, doFetch?: FetchLike) {
  try {
    await client(apiKey, 20_000, doFetch).messages.create({ model: CHECK_MODEL, max_tokens: 16, messages: [{ role: "user", content: "ok" }] });
  } catch (error) {
    throw explainAnthropicError(error);
  }
}

// ---------------------------------------------------------------------------
// Structured answers
// ---------------------------------------------------------------------------

export async function anthropicGenerate(apiKey: string, input: ProviderCall, options: { fetch?: FetchLike } = {}): Promise<ProviderResult> {
  const api = client(apiKey, input.timeoutMs, options.fetch);
  const model = anthropicModelId(input.model);
  const effort = input.effort ? { effort: input.effort as "low" | "medium" | "high" | "xhigh" | "max" } : {};
  // Research with web tools can pause (server-side tool loop): send the answer so far back to continue.
  const run = async (withFormat: boolean) => {
    const system = withFormat ? input.system : `${input.system}

Return ONLY a JSON object matching this JSON Schema:
${JSON.stringify(input.jsonSchema)}`;
    const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: input.prompt }];
    for (let round = 0; round < 6; round++) {
      const response = await api.beta.messages
        .stream({
          model,
          max_tokens: 32000,
          ...fallbackParams(model),
          system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
          messages,
          ...(input.webTools ? { tools: WEB_TOOLS } : {}),
          output_config: { ...(withFormat ? { format: { type: "json_schema" as const, schema: input.jsonSchema } } : {}), ...effort },
        })
        .finalMessage();
      if (response.stop_reason !== "pause_turn") return response;
      messages.push({ role: "assistant", content: response.content as Anthropic.Beta.BetaContentBlockParam[] });
    }
    throw new AppError("UNAVAILABLE", "La recherche de Claude a pris trop d'étapes. Réessaie avec une demande plus précise.");
  };
  try {
    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await run(true);
    } catch (error) {
      // If the strict format is refused together with the web tools, ask for JSON in the instructions instead.
      if (!(input.webTools && error instanceof Anthropic.BadRequestError)) throw error;
      response = await run(false);
    }
    if (response.stop_reason === "refusal") throw new AppError("UNAVAILABLE", "Claude a refusé cette demande.");
    if (response.stop_reason === "max_tokens") throw new AppError("UNAVAILABLE", "La réponse de Claude a été coupée (trop longue). Réessaie avec moins de contenu.");
    const text = response.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    return { value: parseJsonLoose(text), model: response.model, costUsd: null };
  } catch (error) {
    throw explainAnthropicError(error);
  }
}

// ---------------------------------------------------------------------------
// Chat model (agent loop)
// ---------------------------------------------------------------------------

export function toAnthropicMessages(messages: AgentMessage[]): Anthropic.Beta.BetaMessageParam[] {
  const out: Anthropic.Beta.BetaMessageParam[] = [];
  let results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
  const flush = () => {
    if (results.length) out.push({ role: "user", content: results });
    results = [];
  };
  for (const m of messages) {
    if (m.role === "tool") {
      results.push({ type: "tool_result", tool_use_id: m.toolCallId, content: m.content || "(vide)", ...(m.isError ? { is_error: true } : {}) });
      continue;
    }
    flush();
    if (m.role === "user") out.push({ role: "user", content: m.content });
    else if (m.raw) out.push({ role: "assistant", content: m.raw as Anthropic.Beta.BetaContentBlockParam[] });
    else if (m.content.trim()) out.push({ role: "assistant", content: m.content });
  }
  flush();
  // The conversation must start with the user.
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

const toAnthropicTools = (tools: ToolSpec[]): Anthropic.Beta.BetaTool[] =>
  tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters as Anthropic.Beta.BetaTool.InputSchema }));

export function anthropicChatModel(cfg: { apiKey: string; model: string; effort?: string | null; webTools?: boolean; fetch?: FetchLike }): ChatModel {
  const model = anthropicModelId(cfg.model, ANTHROPIC_CHAT_MODELS.sonnet);
  const webTools = cfg.webTools ?? true;
  return {
    provider: "anthropic",
    model,
    local: false,
    serverWebTools: webTools,
    async turn({ system, messages, tools, signal, onText }): Promise<ModelTurn> {
      const api = client(cfg.apiKey, 300_000, cfg.fetch);
      try {
        const stream = api.beta.messages.stream(
          {
            model,
            max_tokens: 32000,
            ...fallbackParams(model),
            system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
            tools: [...toAnthropicTools(tools), ...(webTools ? WEB_TOOLS : [])],
            messages: toAnthropicMessages(messages),
            output_config: { effort: (cfg.effort || "medium") as "low" | "medium" | "high" | "xhigh" | "max" },
          },
          { signal },
        );
        let text = "";
        stream.on("text", (delta) => {
          text += delta;
          onText(delta);
        });
        const message = await stream.finalMessage();
        const toolCalls: ToolCall[] = [];
        const serverTools: { name: string; input: unknown }[] = [];
        for (const block of message.content) {
          if (block.type === "tool_use") toolCalls.push({ id: block.id, name: block.name, arguments: (block.input ?? {}) as Record<string, unknown> });
          else if (block.type === "server_tool_use") serverTools.push({ name: block.name === "web_search" ? "WebSearch" : block.name === "web_fetch" ? "WebFetch" : block.name, input: block.input });
        }
        const stop = message.stop_reason;
        return {
          text,
          toolCalls,
          raw: message.content,
          serverTools,
          stop: stop === "tool_use" ? "tool_use" : stop === "pause_turn" ? "pause" : stop === "max_tokens" ? "max_tokens" : stop === "refusal" ? "refusal" : "end",
          model: message.model,
        };
      } catch (error) {
        throw explainAnthropicError(error);
      }
    },
  };
}
