/**
 * Connecting, switching, testing and disconnecting assistants (Settings → Assistant IA and the welcome wizard).
 * Every « Connecter » checks first that the assistant really answers, then makes it the active one: nothing to restart.
 */
import { AppError } from "@/server/context";
import { normalizeApiKey, removeAnthropicKey, removeSecret, saveAnthropicKey, saveSecret, storedSecret } from "./credentials";
import { activeProviderId, chosenModel, isLocalUrl, normalizeBaseUrl, OPENAI_BASE_URL, PROVIDER_LABEL, readConnection, writeConnection, type ProviderId } from "./connection";
import { invalidateAiStatus, ollamaState, providerGenerate, providerStatus } from "./index";
import { checkAnthropicAccess } from "./providers/anthropic";
import { listOpenAiModels, openAiChatModels, pickOpenAiModel } from "./providers/openai";
import { pickOllamaModel } from "./providers/ollama";
import type { FetchLike } from "./providers/http";

/** Cleans what people paste for an OpenAI key and checks its shape. */
export function normalizeOpenAiKey(raw: string): string {
  const key = raw
    .trim()
    .replace(/^OPENAI_API_KEY\s*=\s*/i, "")
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/\s+/g, "");
  if (key.startsWith("sk-ant-")) throw new AppError("VALIDATION", "C'est une clé Claude : colle-la dans la carte Claude, option « Avec une clé ».");
  if (!/^sk-[A-Za-z0-9_-]{20,400}$/.test(key)) throw new AppError("VALIDATION", "Ce n'est pas une clé OpenAI : elle commence par « sk- ». Copie-la depuis platform.openai.com, rubrique API keys.");
  return key;
}

/** Key of a compatible service: anything without spaces (some local servers need none). */
export function normalizeServiceKey(raw: string | null | undefined): string | null {
  const key = (raw ?? "").trim().replace(/^Bearer\s+/i, "").replace(/^["'`]+|["'`]+$/g, "").replace(/\s+/g, "");
  if (!key) return null;
  if (key.length > 500) throw new AppError("VALIDATION", "Cette clé est trop longue : vérifie ce que tu as collé.");
  return key;
}

function activate(provider: ProviderId, model?: string | null) {
  writeConnection({ provider, ...(model !== undefined ? { models: { [provider]: model ?? "" } } : {}) });
  invalidateAiStatus();
}

/** Claude or OpenAI key: checked with the provider (and its credit), stored on this computer, then used right away. */
export async function connectWithKey(provider: "anthropic" | "openai", raw: string, deps: { fetch?: FetchLike } = {}) {
  if (provider === "anthropic") {
    await saveAnthropicKey(raw, { check: (key) => checkAnthropicAccess(key, deps.fetch) });
    activate("anthropic");
    return;
  }
  const key = normalizeOpenAiKey(raw);
  const models = openAiChatModels(await listOpenAiModels({ baseUrl: OPENAI_BASE_URL, apiKey: key, service: "OpenAI", local: false, fetch: deps.fetch }));
  saveSecret("openaiApiKey", key);
  activate("openai", chosenModel("openai") && models.includes(chosenModel("openai")!) ? chosenModel("openai") : pickOpenAiModel(models));
}

/** Models of an OpenAI-compatible service (also checks its address and key). */
export async function listServiceModels(input: { baseUrl: string; apiKey?: string | null; name?: string | null }, deps: { fetch?: FetchLike } = {}) {
  const baseUrl = normalizeBaseUrl(input.baseUrl);
  if (!/^https?:\/\/[^/]+/.test(baseUrl)) throw new AppError("VALIDATION", "Cette adresse n'est pas valide : elle ressemble à https://api.exemple.com/v1.");
  const apiKey = normalizeServiceKey(input.apiKey) ?? savedServiceKey(baseUrl);
  return listOpenAiModels({ baseUrl, apiKey, service: input.name || "Ce service", local: isLocalUrl(baseUrl), fetch: deps.fetch });
}

/** The key already stored for this same service, so changing the model does not need the key again. */
function savedServiceKey(baseUrl: string) {
  const saved = readConnection().compatible?.baseUrl;
  return saved && normalizeBaseUrl(saved) === baseUrl ? storedSecret("compatibleApiKey") : null;
}

export async function connectCompatible(input: { name?: string | null; baseUrl: string; apiKey?: string | null; model: string }, deps: { fetch?: FetchLike } = {}) {
  const baseUrl = normalizeBaseUrl(input.baseUrl);
  const model = input.model.trim();
  if (!model) throw new AppError("VALIDATION", "Choisis un modèle.");
  const apiKey = normalizeServiceKey(input.apiKey) ?? savedServiceKey(baseUrl);
  const models = await listServiceModels({ baseUrl, apiKey, name: input.name }, deps);
  if (models.length && !models.includes(model)) throw new AppError("VALIDATION", `Ce service ne propose pas le modèle « ${model} ». Choisis-en un dans la liste.`);
  if (apiKey) saveSecret("compatibleApiKey", apiKey);
  else removeSecret("compatibleApiKey");
  writeConnection({ compatible: { baseUrl, name: input.name?.trim() || null } });
  activate("compatible", model);
}

export async function connectOllama(model?: string | null) {
  const state = await ollamaState({ fresh: true });
  if (state.version === null) throw new AppError("UNAVAILABLE", "Ollama ne répond pas sur cet ordinateur : lance-le, puis réessaie.");
  if (!state.models.length) throw new AppError("UNAVAILABLE", "Aucun modèle n'est installé dans Ollama : télécharges-en un dans Ollama, puis réessaie.");
  const name = model?.trim() || pickOllamaModel(state.models);
  if (!name || !state.models.some((m) => m.name === name)) throw new AppError("VALIDATION", "Ce modèle n'est pas installé dans Ollama.");
  activate("ollama", name);
}

/** Makes an assistant that is already set up the active one (Claude Code / Codex signed in, a key already stored…). */
export async function activateProvider(provider: ProviderId) {
  if (provider === "none") return disconnect();
  invalidateAiStatus();
  const status = await providerStatus(provider);
  if (!status.available) throw new AppError("UNAVAILABLE", [status.detail, status.setup].filter(Boolean).join(" "));
  activate(provider);
}

/** Stops using the active assistant. Keys are forgotten (they stay on this computer otherwise); programs stay signed in. */
export function disconnect(provider: ProviderId = activeProviderId()) {
  if (provider === "anthropic") removeAnthropicKey();
  if (provider === "openai") removeSecret("openaiApiKey");
  if (provider === "compatible") removeSecret("compatibleApiKey");
  if (activeProviderId() === provider || provider === "none") writeConnection({ provider: "none" });
  invalidateAiStatus();
}

export function setProviderModel(provider: ProviderId, model: string) {
  writeConnection({ models: { [provider]: model.trim().slice(0, 120) } });
  invalidateAiStatus();
}

const TEST_SCHEMA = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false };

/** Asks the assistant a tiny question: the answer (or the error, in plain words) is what the user sees. */
export async function testProvider(provider: ProviderId): Promise<{ ok: boolean; message: string }> {
  invalidateAiStatus();
  const status = await providerStatus(provider);
  if (!status.available) return { ok: false, message: [status.detail, status.setup].filter(Boolean).join(" ") };
  const started = Date.now();
  const model = provider === "claude-code" ? "haiku" : provider === "anthropic" ? "claude-haiku-5-5" : provider === "openai" || provider === "codex" ? chosenModel(provider) || status.model : null;
  try {
    const result = await providerGenerate(provider, {
      system: "Connection test. Answer with the JSON object requested, nothing else.",
      prompt: 'Return {"ok": true}.',
      jsonSchema: TEST_SCHEMA,
      task: "connection_test",
      model,
      effort: null,
      timeoutMs: provider === "ollama" || isLocalUrl(String(readConnection().compatible?.baseUrl ?? "")) ? 240_000 : 120_000,
    });
    if (!result.value || typeof result.value !== "object") return { ok: false, message: "L'assistant a répondu, mais pas comme prévu. Réessaie, ou choisis un autre modèle." };
    const seconds = Math.max(1, Math.round((Date.now() - started) / 1000));
    return { ok: true, message: `Ça marche : ${status.label || PROVIDER_LABEL[provider]} a répondu en ${seconds} s.` };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

export { normalizeApiKey };
