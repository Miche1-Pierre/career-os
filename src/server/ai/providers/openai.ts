/**
 * OpenAI Chat Completions, and every service that speaks the same language (Mistral, Groq, OpenRouter, LM Studio,
 * DeepSeek…): structured answers (JSON schema, then JSON mode) and the chat model of the in-app agent loop
 * (streaming + native tool calling).
 */
import { AppError } from "@/server/context";
import { explainHttpError, explainNetworkError, parseJsonLoose, parseToolArguments, readLines, withTimeout, type FetchLike } from "./http";
import type { AgentMessage, ChatModel, ModelTurn, ProviderCall, ProviderResult, ToolCall, ToolSpec } from "./types";
import type { ProviderId } from "../connection";

export interface OpenAiCompatibleConfig {
  provider: Extract<ProviderId, "openai" | "compatible">;
  /** Shown in messages: « OpenAI », « Mistral », « ce service »… */
  service: string;
  baseUrl: string;
  apiKey: string | null;
  model: string;
  local: boolean;
  fetch?: FetchLike;
}

const headers = (cfg: Pick<OpenAiCompatibleConfig, "apiKey">) => ({
  "content-type": "application/json",
  ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}),
});

const base = (cfg: Pick<OpenAiCompatibleConfig, "baseUrl">) => cfg.baseUrl.replace(/\/$/, "");

/** Models offered by the service (GET /models). Also proves that the address and the key work. */
export async function listOpenAiModels(cfg: Pick<OpenAiCompatibleConfig, "baseUrl" | "apiKey" | "service" | "local" | "fetch">): Promise<string[]> {
  const doFetch = cfg.fetch ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${base(cfg)}/models`, { headers: headers(cfg), signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    throw explainNetworkError(cfg.service, error, cfg.local);
  }
  const text = await res.text();
  if (!res.ok) throw explainHttpError(cfg.service, res.status, text);
  try {
    const body = JSON.parse(text) as { data?: { id?: string }[]; models?: { id?: string; name?: string }[] };
    const list = body.data ?? body.models ?? [];
    return [...new Set(list.map((m) => String((m as { id?: string }).id ?? (m as { name?: string }).name ?? "")).filter(Boolean))].sort();
  } catch {
    throw new AppError("UNAVAILABLE", `${cfg.service} a répondu, mais pas comme un service compatible OpenAI : vérifie l'adresse.`);
  }
}

/** Chat models among an OpenAI model list (no audio, image, embeddings…). */
export function openAiChatModels(ids: string[]): string[] {
  return ids.filter((id) => /^(gpt-|o\d|chatgpt-)/.test(id) && !/(audio|realtime|transcribe|tts|image|embedding|search|instruct|moderation|codex|computer|dall-e|whisper|babbage|davinci)/.test(id));
}

/** Default OpenAI model: the newest « mini » (good with tools, inexpensive), else the newest generation. */
export function pickOpenAiModel(ids: string[]): string {
  const ranked = ids
    .map((id) => {
      const m = id.match(/^gpt-(\d+(?:\.\d+)?)(-mini)?$/);
      return m ? { id, version: Number(m[1]), mini: Boolean(m[2]) } : null;
    })
    .filter((x): x is { id: string; version: number; mini: boolean } => Boolean(x))
    .sort((a, b) => b.version - a.version || Number(b.mini) - Number(a.mini));
  return ranked.find((r) => r.mini)?.id ?? ranked[0]?.id ?? "gpt-4.1-mini";
}

// ---------------------------------------------------------------------------
// Structured answers
// ---------------------------------------------------------------------------

export async function openAiGenerate(cfg: OpenAiCompatibleConfig, input: ProviderCall): Promise<ProviderResult> {
  if (input.webTools) throw new AppError("UNAVAILABLE", WEB_UNSUPPORTED(cfg.service));
  const doFetch = cfg.fetch ?? fetch;
  const model = input.model || cfg.model;
  const request = (system: string, responseFormat: unknown) =>
    doFetch(`${base(cfg)}/chat/completions`, {
      method: "POST",
      headers: headers(cfg),
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: input.prompt },
        ],
        ...(responseFormat ? { response_format: responseFormat } : {}),
      }),
      signal: AbortSignal.timeout(input.timeoutMs),
    });
  const withSchema = `${input.system}\n\nReturn ONLY a JSON object matching this JSON Schema:\n${JSON.stringify(input.jsonSchema)}`;
  let res: Response;
  try {
    res = await request(input.system, { type: "json_schema", json_schema: { name: input.task.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64), schema: input.jsonSchema, strict: true } });
    // Some compatible servers only know JSON mode, or nothing at all: give the schema in the instructions instead.
    if (res.status === 400 || res.status === 422) res = await request(withSchema, { type: "json_object" });
    if (res.status === 400 || res.status === 422) res = await request(withSchema, null);
  } catch (error) {
    throw explainNetworkError(cfg.service, error, cfg.local);
  }
  const text = await res.text();
  if (!res.ok) throw explainHttpError(cfg.service, res.status, text, model);
  const body = JSON.parse(text) as { choices?: { message?: { content?: string; refusal?: string | null } }[]; model?: string };
  const message = body.choices?.[0]?.message;
  if (message?.refusal) throw new AppError("UNAVAILABLE", "L'assistant a refusé cette demande.");
  return { value: parseJsonLoose(message?.content ?? ""), model: body.model ?? model, costUsd: null };
}

export const WEB_UNSUPPORTED = (service: string) =>
  `La recherche sur internet n'est pas possible avec ${service}. Elle marche avec Claude (abonnement ou clé) ou ChatGPT (abonnement) : choisis-en un dans Paramètres → Assistant IA.`;

// ---------------------------------------------------------------------------
// Chat model (agent loop)
// ---------------------------------------------------------------------------

type OpenAiMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[] }
  | { role: "tool"; tool_call_id: string; content: string };

export function toOpenAiMessages(system: string, messages: AgentMessage[]): OpenAiMessage[] {
  const out: OpenAiMessage[] = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "user") out.push({ role: "user", content: m.content });
    else if (m.role === "assistant") {
      const calls = (m.toolCalls ?? []).map((c) => ({ id: c.id, type: "function" as const, function: { name: c.name, arguments: typeof c.arguments === "string" ? c.arguments : JSON.stringify(c.arguments) } }));
      if (!m.content && !calls.length) continue;
      out.push({ role: "assistant", content: m.content || null, ...(calls.length ? { tool_calls: calls } : {}) });
    } else out.push({ role: "tool", tool_call_id: m.toolCallId, content: m.content });
  }
  return out;
}

export const toOpenAiTools = (tools: ToolSpec[]) => tools.map((t) => ({ type: "function" as const, function: { name: t.name, description: t.description, parameters: t.parameters } }));

export function openAiChatModel(cfg: OpenAiCompatibleConfig, options: { requestTimeoutMs?: number } = {}): ChatModel {
  const doFetch = cfg.fetch ?? fetch;
  const timeoutMs = options.requestTimeoutMs ?? (cfg.local ? 300_000 : 180_000);
  return {
    provider: cfg.provider,
    model: cfg.model,
    local: cfg.local,
    serverWebTools: false,
    async turn({ system, messages, tools, signal, onText }): Promise<ModelTurn> {
      let res: Response;
      try {
        res = await doFetch(`${base(cfg)}/chat/completions`, {
          method: "POST",
          headers: headers(cfg),
          body: JSON.stringify({ model: cfg.model, messages: toOpenAiMessages(system, messages), ...(tools.length ? { tools: toOpenAiTools(tools) } : {}), stream: true }),
          signal: withTimeout(signal, timeoutMs),
        });
      } catch (error) {
        throw explainNetworkError(cfg.service, error, cfg.local);
      }
      if (!res.ok || !res.body) throw explainHttpError(cfg.service, res.status, await res.text().catch(() => ""), cfg.model);
      let text = "";
      let finish: string | null = null;
      let model: string | null = null;
      const calls = new Map<number, { id: string; name: string; args: string }>();
      try {
        for await (const line of readLines(res.body, signal)) {
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (data === "[DONE]") break;
          let chunk: {
            model?: string;
            error?: { message?: string } | string;
            choices?: { delta?: { content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string | null }[];
          };
          try {
            chunk = JSON.parse(data);
          } catch {
            continue;
          }
          if (chunk.error) throw explainHttpError(cfg.service, 400, JSON.stringify({ error: chunk.error }), cfg.model);
          model = chunk.model ?? model;
          const choice = chunk.choices?.[0];
          if (!choice) continue;
          const delta = choice.delta;
          if (delta?.content) {
            text += delta.content;
            onText(delta.content);
          }
          for (const tc of delta?.tool_calls ?? []) {
            const index = tc.index ?? calls.size;
            const current = calls.get(index) ?? { id: "", name: "", args: "" };
            if (tc.id) current.id = tc.id;
            if (tc.function?.name) current.name += tc.function.name;
            if (tc.function?.arguments) current.args += tc.function.arguments;
            calls.set(index, current);
          }
          if (choice.finish_reason) finish = choice.finish_reason;
        }
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw explainNetworkError(cfg.service, error, cfg.local);
      }
      const toolCalls: ToolCall[] = [...calls.entries()]
        .sort(([a], [b]) => a - b)
        .filter(([, c]) => c.name)
        .map(([i, c]) => ({ id: c.id || `call_${i}`, name: c.name, arguments: parseToolArguments(c.args) }));
      return {
        text,
        toolCalls,
        stop: toolCalls.length ? "tool_use" : finish === "length" ? "max_tokens" : finish === "content_filter" ? "refusal" : "end",
        model: model ?? cfg.model,
      };
    },
  };
}
