/**
 * Ollama, free and on this computer: detection of the local server, installed models and what they can do, structured
 * answers (`format` = JSON schema) and the chat model of the in-app agent loop (native /api/chat, streamed, tools).
 * Career OS never downloads a model: the user installs the ones they want with Ollama itself.
 */
import { AppError } from "@/server/context";
import { explainHttpError, explainNetworkError, parseJsonLoose, parseToolArguments, readLines, withTimeout, type FetchLike } from "./http";
import { webUnsupported } from "./openai";
import { aiT } from "../text";
import type { AgentMessage, ChatModel, ModelTurn, ProviderCall, ProviderResult, ToolCall, ToolSpec } from "./types";

export const OLLAMA_DOWNLOAD_URL = "https://ollama.com/download";
const SERVICE = "Ollama";

export interface OllamaModel {
  name: string;
  /** Size on disk, in bytes. */
  size: number | null;
  parameterSize: string | null;
  family: string | null;
  capabilities: string[];
  /** Can call the Career OS tools (needed by the chat). */
  tools: boolean;
  thinking: boolean;
  contextLength: number | null;
}

export interface OllamaConfig {
  baseUrl: string;
  model: string;
  fetch?: FetchLike;
}

/** Conversation window asked from Ollama: room for the tools, the history and the answer. One value so the model is not reloaded between calls. */
export function ollamaContext(model?: Pick<OllamaModel, "contextLength"> | null) {
  const wanted = Number(process.env.OLLAMA_NUM_CTX) || 32_768;
  return model?.contextLength ? Math.min(wanted, model.contextLength) : wanted;
}

/**
 * Ollama's version, or null when it does not answer. A timeout is tried once more, longer: Ollama answers in a few
 * milliseconds, so a timeout usually means this app was busy, not that Ollama is gone (the status used to flip between
 * « running » and « not installed » every few seconds).
 */
export async function ollamaVersion(baseUrl: string, doFetch: FetchLike = fetch): Promise<string | null> {
  for (const timeoutMs of [2500, 6000]) {
    try {
      const res = await doFetch(`${baseUrl}/api/version`, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) return null;
      return ((await res.json()) as { version?: string }).version ?? "";
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      if (!timedOut) return null;
    }
  }
  return null;
}

const showCache = globalThis as unknown as { __careerOsOllamaShow?: Map<string, { at: number; value: Partial<OllamaModel> }> };

async function showModel(baseUrl: string, name: string, doFetch: FetchLike): Promise<Partial<OllamaModel>> {
  const cache = (showCache.__careerOsOllamaShow ??= new Map());
  const key = `${baseUrl}|${name}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.value;
  try {
    const res = await doFetch(`${baseUrl}/api/show`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: name }), signal: AbortSignal.timeout(8000) });
    if (!res.ok) return {};
    const body = (await res.json()) as { capabilities?: string[]; model_info?: Record<string, unknown> };
    const capabilities = Array.isArray(body.capabilities) ? body.capabilities : [];
    const ctxKey = Object.keys(body.model_info ?? {}).find((k) => k.endsWith(".context_length"));
    const value: Partial<OllamaModel> = { capabilities, contextLength: ctxKey ? Number(body.model_info?.[ctxKey]) || null : null };
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch {
    return {};
  }
}

/** Models installed in Ollama that can chat (embedding-only models are left out), tool-capable first. */
export async function listOllamaModels(baseUrl: string, doFetch: FetchLike = fetch): Promise<OllamaModel[]> {
  const t = await aiT();
  let res: Response;
  try {
    res = await doFetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(4000) });
  } catch (error) {
    throw explainNetworkError(t, SERVICE, error, true);
  }
  if (!res.ok) throw explainHttpError(t, SERVICE, res.status, await res.text().catch(() => ""));
  const body = (await res.json()) as { models?: { name?: string; model?: string; size?: number; details?: { parameter_size?: string; family?: string } }[] };
  const models = await Promise.all(
    (body.models ?? []).map(async (m) => {
      const name = String(m.name ?? m.model ?? "");
      const info = await showModel(baseUrl, name, doFetch);
      const capabilities = info.capabilities ?? [];
      return {
        name,
        size: typeof m.size === "number" ? m.size : null,
        parameterSize: m.details?.parameter_size ?? null,
        family: m.details?.family ?? null,
        capabilities,
        tools: capabilities.includes("tools"),
        thinking: capabilities.includes("thinking"),
        contextLength: info.contextLength ?? null,
      } satisfies OllamaModel;
    }),
  );
  // Older Ollama versions do not report capabilities: keep everything but embedding models.
  return models
    .filter((m) => m.name && (m.capabilities.length ? m.capabilities.includes("completion") : !/embed|bge|minilm/i.test(m.name)))
    .sort((a, b) => Number(b.tools) - Number(a.tools) || (b.size ?? 0) - (a.size ?? 0) || a.name.localeCompare(b.name));
}

/** The model the app suggests: the first one that can use tools. */
export function pickOllamaModel(models: OllamaModel[]): string | null {
  return (models.find((m) => m.tools) ?? models[0])?.name ?? null;
}

// ---------------------------------------------------------------------------
// Structured answers
// ---------------------------------------------------------------------------

export async function ollamaGenerate(cfg: OllamaConfig, input: ProviderCall, info?: OllamaModel | null): Promise<ProviderResult> {
  const t = await aiT();
  if (input.webTools) throw new AppError("UNAVAILABLE", webUnsupported(t, "Ollama"));
  const doFetch = cfg.fetch ?? fetch;
  const model = input.model || cfg.model;
  let res: Response;
  try {
    res = await doFetch(`${cfg.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: `${input.system}\n\nReturn ONLY a JSON object that follows the JSON schema you are given.` },
          { role: "user", content: input.prompt },
        ],
        format: input.jsonSchema,
        stream: false,
        ...(info?.thinking ? { think: false } : {}),
        keep_alive: "30m",
        options: { num_ctx: ollamaContext(info), temperature: 0 },
      }),
      signal: AbortSignal.timeout(Math.max(input.timeoutMs, 300_000)),
    });
  } catch (error) {
    throw explainNetworkError(t, SERVICE, error, true);
  }
  const text = await res.text();
  if (!res.ok) throw explainHttpError(t, SERVICE, res.status, text, model);
  const body = JSON.parse(text) as { message?: { content?: string }; model?: string };
  return { value: parseJsonLoose(body.message?.content ?? "", t), model: body.model ?? model, costUsd: null };
}

// ---------------------------------------------------------------------------
// Chat model (agent loop)
// ---------------------------------------------------------------------------

type OllamaMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[] }
  | { role: "tool"; content: string; tool_name: string };

export function toOllamaMessages(system: string, messages: AgentMessage[]): OllamaMessage[] {
  const out: OllamaMessage[] = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "user") out.push({ role: "user", content: m.content });
    else if (m.role === "assistant") {
      const calls = (m.toolCalls ?? []).map((c) => ({ function: { name: c.name, arguments: typeof c.arguments === "string" ? {} : c.arguments } }));
      if (!m.content && !calls.length) continue;
      out.push({ role: "assistant", content: m.content, ...(calls.length ? { tool_calls: calls } : {}) });
    } else out.push({ role: "tool", content: m.content, tool_name: m.name });
  }
  return out;
}

const toOllamaTools = (tools: ToolSpec[]) => tools.map((t) => ({ type: "function" as const, function: { name: t.name, description: t.description, parameters: t.parameters } }));

export function ollamaChatModel(cfg: OllamaConfig, info?: OllamaModel | null, options: { requestTimeoutMs?: number } = {}): ChatModel {
  const doFetch = cfg.fetch ?? fetch;
  const timeoutMs = options.requestTimeoutMs ?? 300_000;
  return {
    provider: "ollama",
    model: cfg.model,
    local: true,
    serverWebTools: false,
    async turn({ system, messages, tools, signal, onText }): Promise<ModelTurn> {
      const t = await aiT();
      if (info && !info.tools && tools.length) throw new AppError("UNAVAILABLE", t("errors.http.modelNoTools", { model: cfg.model }));
      let res: Response;
      try {
        res = await doFetch(`${cfg.baseUrl}/api/chat`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            model: cfg.model,
            messages: toOllamaMessages(system, messages),
            ...(tools.length ? { tools: toOllamaTools(tools) } : {}),
            stream: true,
            // Thinking models answer much faster without the reasoning pass; tool use stays reliable.
            ...(info?.thinking ? { think: false } : {}),
            keep_alive: "30m",
            options: { num_ctx: ollamaContext(info) },
          }),
          signal: withTimeout(signal, timeoutMs),
        });
      } catch (error) {
        throw explainNetworkError(t, SERVICE, error, true);
      }
      if (!res.ok || !res.body) throw explainHttpError(t, SERVICE, res.status, await res.text().catch(() => ""), cfg.model);
      let text = "";
      let doneReason: string | null = null;
      const toolCalls: ToolCall[] = [];
      try {
        for await (const line of readLines(res.body, signal)) {
          let chunk: { error?: string; done?: boolean; done_reason?: string; model?: string; message?: { content?: string; tool_calls?: { id?: string; function?: { name?: string; arguments?: unknown } }[] } };
          try {
            chunk = JSON.parse(line);
          } catch {
            continue;
          }
          if (chunk.error) throw explainHttpError(t, SERVICE, 400, JSON.stringify({ error: chunk.error }), cfg.model);
          const delta = chunk.message?.content ?? "";
          if (delta) {
            text += delta;
            onText(delta);
          }
          for (const tc of chunk.message?.tool_calls ?? []) {
            const name = tc.function?.name;
            if (!name) continue;
            toolCalls.push({ id: tc.id || `call_${toolCalls.length}`, name, arguments: parseToolArguments(tc.function?.arguments) });
          }
          if (chunk.done) doneReason = chunk.done_reason ?? "stop";
        }
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw explainNetworkError(t, SERVICE, error, true);
      }
      return { text, toolCalls, stop: toolCalls.length ? "tool_use" : doneReason === "length" ? "max_tokens" : "end", model: cfg.model };
    },
  };
}
