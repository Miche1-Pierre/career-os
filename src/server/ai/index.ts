/**
 * The assistant of Career OS. Everything works without it; when one is connected, the extraction and analysis
 * features (`generateStructured`) and the in-app chat (`chatEngine`) use it.
 *
 * One active assistant at a time, chosen in Settings → Assistant IA (see ./connection) and read on every call, so
 * switching needs no restart:
 *   claude-code  Claude with the user's subscription, through Claude Code on this computer (CLI or host bridge)
 *   anthropic    Claude with an API key (Messages API)
 *   codex        ChatGPT with the user's subscription, through Codex on this computer
 *   openai       ChatGPT with an OpenAI API key
 *   ollama       a free model on this computer
 *   compatible   any OpenAI-compatible service (LM Studio, Mistral, Groq, OpenRouter…)
 *   none         no assistant
 * Each one sits behind the same small interface (./providers/types): status, structured answer, chat engine.
 */
import type { z } from "zod";
import { AppError } from "@/server/context";
import { getSettings } from "@/server/services/settings";
import { toStructuredOutputSchema } from "./json-schema";
import { anthropicKey, apiKeyState, keyHint } from "./credentials";
import { activeProviderId, chosenModel, compatibleConfig, isLocalUrl, OPENAI_BASE_URL, ollamaBaseUrl, openaiKey, PROVIDER_LABEL, providerChosen, type ProviderId } from "./connection";
import { env, inDocker } from "./runtime";
import { claudeCodeGenerate, claudeCodeStatus, claudeMode, invalidateClaudeCache } from "./providers/claude-code";
import { codexGenerate, codexStatus, invalidateCodexCache } from "./providers/codex";
import { anthropicChatModel, anthropicGenerate, anthropicModelId, ANTHROPIC_CHAT_MODELS, DEFAULT_ANTHROPIC_MODEL } from "./providers/anthropic";
import { openAiChatModel, openAiGenerate } from "./providers/openai";
import { listOllamaModels, ollamaChatModel, ollamaGenerate, ollamaVersion, pickOllamaModel, type OllamaModel } from "./providers/ollama";
import type { AIStatus, ChatEngine, ProviderCall, ProviderResult } from "./providers/types";

export type { AIStatus, ProviderId };
export { claudeMode, inDocker };

export interface StructuredRequest<T> {
  task: string;
  promptVersion: string;
  system: string;
  prompt: string;
  /** Strict schema (converted to JSON Schema for the model). */
  schema: z.ZodType;
  /** Tolerant parser applied to the model output. */
  parse: (value: unknown) => T;
  timeoutMs?: number;
  /** Research task: let the model search and read the web (assistants with `webSearch` only). */
  webTools?: boolean;
  /** Claude model suited to the task (e.g. "sonnet" for web research, "haiku" for a simple extraction), unless the user forced one. */
  model?: string;
}

export interface StructuredMeta {
  provider: string;
  model: string | null;
  promptId: string;
  promptVersion: string;
  durationMs: number;
  costUsd: number | null;
}

const DEFAULT_OPENAI_MODEL = "gpt-4.1-mini";
const isClaude = (id: ProviderId) => id === "claude-code" || id === "anthropic";

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------

/** Model for a structured task: the one picked in the app, then the install defaults, then the task's suggestion. */
async function structuredModel(id: ProviderId, suggested: string | null | undefined): Promise<string | null> {
  const picked = chosenModel(id);
  if (picked) return picked;
  const settings = await getSettings();
  if (id === "claude-code") return settings.ai.model || suggested || env("AI_MODEL") || "opus";
  if (id === "anthropic") return anthropicModelId(settings.ai.model || suggested || env("AI_MODEL") || null, DEFAULT_ANTHROPIC_MODEL);
  if (id === "openai") return env("AI_MODEL") || DEFAULT_OPENAI_MODEL;
  return null;
}

const ollamaCache = globalThis as unknown as { __careerOsOllama?: { at: number; baseUrl: string; version: string | null; models: OllamaModel[]; error: string | null } };

/** Ollama's state (version, installed models), cached a few seconds. */
export async function ollamaState(options: { fresh?: boolean } = {}) {
  const baseUrl = ollamaBaseUrl(inDocker());
  const hit = ollamaCache.__careerOsOllama;
  if (!options.fresh && hit && hit.baseUrl === baseUrl && Date.now() - hit.at < 15_000) return hit;
  const version = await ollamaVersion(baseUrl);
  let models: OllamaModel[] = [];
  let error: string | null = null;
  if (version !== null) {
    try {
      models = await listOllamaModels(baseUrl);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const value = { at: Date.now(), baseUrl, version, models, error };
  ollamaCache.__careerOsOllama = value;
  return value;
}

async function ollamaPick() {
  const state = await ollamaState();
  const picked = chosenModel("ollama");
  const info = state.models.find((m) => m.name === picked) ?? null;
  const name = picked ?? pickOllamaModel(state.models);
  return { state, name, info: info ?? state.models.find((m) => m.name === name) ?? null };
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

export async function providerStatus(id: ProviderId): Promise<AIStatus> {
  const label = PROVIDER_LABEL[id];
  switch (id) {
    case "claude-code":
      return claudeCodeStatus(chosenModel(id) || env("AI_MODEL") || "opus");
    case "codex":
      return codexStatus(chosenModel(id));
    case "anthropic": {
      const state = apiKeyState();
      const model = anthropicModelId(chosenModel(id) || env("AI_MODEL") || null);
      if (!anthropicKey()) return { provider: id, label, available: false, mode: null, model, detail: "Aucune clé Claude n'est enregistrée.", setup: "Colle ta clé Claude (elle commence par « sk-ant- »).", apiKey: null, webSearch: true };
      return { provider: id, label, available: true, mode: "api", model, detail: state.source === "app" ? "Clé Claude enregistrée sur cet ordinateur." : "Clé Claude définie à l'installation.", setup: null, apiKey: state.source ? { source: state.source, hint: state.hint } : null, webSearch: true };
    }
    case "openai": {
      const key = openaiKey();
      const model = chosenModel(id) || env("AI_MODEL") || DEFAULT_OPENAI_MODEL;
      if (!key) return { provider: id, label, available: false, mode: null, model, detail: "Aucune clé OpenAI n'est enregistrée.", setup: "Colle ta clé OpenAI (elle commence par « sk- »).", apiKey: null, webSearch: false };
      return { provider: id, label, available: true, mode: "api", model, detail: key.source === "app" ? "Clé OpenAI enregistrée sur cet ordinateur." : "Clé OpenAI définie à l'installation.", setup: null, apiKey: { source: key.source, hint: keyHint(key.key) }, webSearch: false };
    }
    case "ollama": {
      const { state, name, info } = await ollamaPick();
      const common = { provider: id, label, mode: "local", model: name, webSearch: false } as const;
      if (state.version === null) {
        return { ...common, available: false, installed: false, detail: "Ollama ne répond pas : il n'est pas installé, ou pas lancé.", setup: "Installe Ollama (gratuit) depuis son site, ou lance-le s'il est déjà installé, puis clique sur « Vérifier »." };
      }
      if (!state.models.length) {
        return { ...common, available: false, installed: true, detail: "Ollama tourne sur cet ordinateur, mais aucun modèle n'est installé.", setup: "Dans Ollama, télécharge un modèle (par exemple Qwen 3), puis clique sur « Vérifier »." };
      }
      const picked = chosenModel(id);
      if (picked && !state.models.some((m) => m.name === picked)) {
        return { ...common, available: false, installed: true, detail: `Le modèle « ${picked} » n'est plus installé dans Ollama.`, setup: "Choisis un autre modèle." };
      }
      return {
        ...common,
        available: true,
        installed: true,
        detail: info && !info.tools ? `Ollama tourne · modèle ${name}. Ce modèle ne peut pas agir dans Career OS depuis le chat : choisis un modèle recommandé.` : `Ollama tourne sur cet ordinateur · modèle ${name}.`,
        setup: null,
      };
    }
    case "compatible": {
      const cfg = compatibleConfig();
      if (!cfg) return { provider: id, label, available: false, mode: null, model: null, detail: "Aucun service n'est configuré.", setup: "Choisis le service, colle sa clé, puis choisis un modèle.", webSearch: false };
      const name = cfg.name || "Service compatible";
      if (!cfg.model) return { provider: id, label: name, available: false, mode: isLocalUrl(cfg.baseUrl) ? "local" : "api", model: null, detail: `${name} est configuré, mais aucun modèle n'est choisi.`, setup: "Choisis un modèle.", webSearch: false };
      return { provider: id, label: name, available: true, mode: isLocalUrl(cfg.baseUrl) ? "local" : "api", model: cfg.model, detail: `${name} · modèle ${cfg.model}.`, setup: null, apiKey: cfg.apiKey ? { source: cfg.keySource ?? "app", hint: keyHint(cfg.apiKey) } : null, webSearch: false };
    }
    case "none":
      return { provider: id, label, available: false, mode: null, model: null, detail: "Aucun assistant n'est connecté.", setup: "Choisis un assistant dans Paramètres → Assistant IA. Tout le reste de Career OS marche sans." };
  }
}

const statusCache = globalThis as unknown as { __careerOsAiStatus?: { value: AIStatus; at: number } };

/** State of the active assistant (cached 30 s). */
export async function aiStatus(options: { fresh?: boolean } = {}): Promise<AIStatus> {
  const cached = statusCache.__careerOsAiStatus;
  const id = activeProviderId();
  if (!options.fresh && cached && cached.value.provider === id && Date.now() - cached.at < 30_000) return cached.value;
  const value = { ...(await providerStatus(id)), chosen: providerChosen() };
  statusCache.__careerOsAiStatus = { value, at: Date.now() };
  return value;
}

/** Every assistant, for Settings → Assistant IA (the slow checks run in parallel). */
export async function allProviderStatuses(): Promise<Record<Exclude<ProviderId, "none">, AIStatus>> {
  const ids = ["claude-code", "anthropic", "codex", "openai", "ollama", "compatible"] as const;
  const values = await Promise.all(ids.map((id) => providerStatus(id)));
  return Object.fromEntries(ids.map((id, i) => [id, values[i]])) as Record<(typeof ids)[number], AIStatus>;
}

export function invalidateAiStatus() {
  delete statusCache.__careerOsAiStatus;
  delete ollamaCache.__careerOsOllama;
  invalidateClaudeCache();
  invalidateCodexCache();
}

// ---------------------------------------------------------------------------
// Structured answers
// ---------------------------------------------------------------------------

/** Runs one structured call with an assistant (the active one by default). */
export async function providerGenerate(id: ProviderId, input: ProviderCall): Promise<ProviderResult> {
  switch (id) {
    case "claude-code":
      return claudeCodeGenerate(input, input.model || "opus");
    case "codex":
      return codexGenerate(input, input.model);
    case "anthropic": {
      const key = anthropicKey();
      if (!key) throw new AppError("UNAVAILABLE", "Aucune clé Claude n'est enregistrée : colle-la dans Paramètres → Assistant IA.");
      return anthropicGenerate(key, input);
    }
    case "openai": {
      const key = openaiKey();
      if (!key) throw new AppError("UNAVAILABLE", "Aucune clé OpenAI n'est enregistrée : colle-la dans Paramètres → Assistant IA.");
      return openAiGenerate({ provider: "openai", service: "OpenAI", baseUrl: env("OPENAI_BASE_URL") || OPENAI_BASE_URL, apiKey: key.key, model: input.model || DEFAULT_OPENAI_MODEL, local: false }, input);
    }
    case "ollama": {
      const { state, name, info } = await ollamaPick();
      if (!name) throw new AppError("UNAVAILABLE", state.version === null ? "Ollama ne répond pas : lance-le, puis réessaie." : "Aucun modèle n'est installé dans Ollama.");
      return ollamaGenerate({ baseUrl: state.baseUrl, model: name }, input, info);
    }
    case "compatible": {
      const cfg = compatibleConfig();
      if (!cfg?.model) throw new AppError("UNAVAILABLE", "Le service compatible n'est pas configuré : termine sa configuration dans Paramètres → Assistant IA.");
      return openAiGenerate({ provider: "compatible", service: cfg.name || "ce service", baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, model: cfg.model, local: isLocalUrl(cfg.baseUrl) }, input);
    }
    case "none":
      throw new AppError("UNAVAILABLE", "Aucun assistant n'est connecté : choisis-en un dans Paramètres → Assistant IA.");
  }
}

/** The active assistant, as an object with a name and a structured call (used by the CV import). */
export function currentProvider() {
  const name = activeProviderId();
  return {
    name,
    call: async (input: ProviderCall) => providerGenerate(name, { ...input, model: await structuredModel(name, input.model) }),
  };
}

const schemaCache = new WeakMap<z.ZodType, Record<string, unknown>>();

/** Runs a versioned prompt and returns validated structured data. */
export async function generateStructured<T>(request: StructuredRequest<T>): Promise<{ data: T; meta: StructuredMeta }> {
  const id = activeProviderId();
  const settings = await getSettings();
  let jsonSchema = schemaCache.get(request.schema);
  if (!jsonSchema) {
    jsonSchema = toStructuredOutputSchema(request.schema);
    schemaCache.set(request.schema, jsonSchema);
  }
  const started = Date.now();
  const result = await providerGenerate(id, {
    system: request.system,
    prompt: request.prompt,
    jsonSchema,
    task: request.task,
    model: await structuredModel(id, request.model),
    effort: isClaude(id) ? settings.ai.effort || env("AI_EFFORT") || null : null,
    timeoutMs: request.timeoutMs ?? 240_000,
    webTools: request.webTools ?? false,
  });
  if (result.value == null) throw new AppError("UNAVAILABLE", "L'assistant n'a renvoyé aucun résultat exploitable. Réessaie.");
  const data = request.parse(result.value);
  return {
    data,
    meta: { provider: id, model: result.model, promptId: request.task, promptVersion: request.promptVersion, durationMs: Date.now() - started, costUsd: result.costUsd },
  };
}

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

/** How the in-app chat runs with the active assistant, or null (with the reason in `status`) when it cannot. */
export async function chatEngine(): Promise<{ status: AIStatus; engine: ChatEngine | null }> {
  const status = await aiStatus({ fresh: true });
  if (!status.available) return { status, engine: null };
  const settings = await getSettings();
  switch (status.provider) {
    case "claude-code":
      return { status, engine: { kind: "claude-cli" } };
    case "codex":
      return { status, engine: { kind: "codex-cli" } };
    case "anthropic": {
      const model = settings.ai.chatModel === "opus" ? ANTHROPIC_CHAT_MODELS.opus : ANTHROPIC_CHAT_MODELS.sonnet;
      return { status, engine: { kind: "agent", model: anthropicChatModel({ apiKey: anthropicKey() ?? "", model, effort: settings.ai.effort || null }) } };
    }
    case "openai": {
      const key = openaiKey();
      return { status, engine: { kind: "agent", model: openAiChatModel({ provider: "openai", service: "OpenAI", baseUrl: env("OPENAI_BASE_URL") || OPENAI_BASE_URL, apiKey: key?.key ?? null, model: status.model || DEFAULT_OPENAI_MODEL, local: false }) } };
    }
    case "ollama": {
      const { state, name, info } = await ollamaPick();
      return { status, engine: name ? { kind: "agent", model: ollamaChatModel({ baseUrl: state.baseUrl, model: name }, info) } : null };
    }
    case "compatible": {
      const cfg = compatibleConfig();
      if (!cfg?.model) return { status, engine: null };
      return { status, engine: { kind: "agent", model: openAiChatModel({ provider: "compatible", service: cfg.name || "ce service", baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, model: cfg.model, local: isLocalUrl(cfg.baseUrl) }) } };
    }
    default:
      return { status, engine: null };
  }
}

/** Model of the Claude Code chat: Settings → « Qualité du chat », then CHAT_MODEL, then Sonnet. */
export async function claudeChatModel() {
  return (await getSettings()).ai.chatModel || env("CHAT_MODEL") || "sonnet";
}

/** Model of the Codex chat (empty: Codex's default). */
export function codexChatModel() {
  return chosenModel("codex");
}
