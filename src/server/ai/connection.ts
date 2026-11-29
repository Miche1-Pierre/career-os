/**
 * Which assistant Career OS uses on this computer, and its settings (model, address of a local or compatible service).
 *
 * Stored in `<APP_DATA_DIR>/ai-connection.json`, next to the keys (secrets.json) and outside the database: the
 * connection belongs to this computer (Claude Code signed in here, Ollama running here), so it does not travel with
 * exports or backups. Read on every call (cached on the file's modification time): switching assistant needs no restart.
 *
 * Without a choice made in the app, the installation defaults apply (AI_PROVIDER in `.env`, or a Claude key pasted
 * with an earlier version).
 */
import fs from "node:fs";
import path from "node:path";
import { storageConfig } from "@/server/storage";
import { storedAnthropicKey, storedSecret } from "./credentials";
import type { AiT } from "./text";

export const PROVIDER_IDS = ["claude-code", "anthropic", "codex", "openai", "ollama", "compatible", "none"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

const BRAND: Partial<Record<ProviderId, string>> = {
  "claude-code": "Claude",
  anthropic: "Claude",
  codex: "ChatGPT",
  openai: "ChatGPT",
  ollama: "Ollama",
};

/** « Claude », « ChatGPT », « Ollama », or « Service compatible » / « Aucun assistant » in the user's language. */
export function providerLabel(id: ProviderId, t: AiT): string {
  return BRAND[id] ?? (id === "compatible" ? t("labels.compatible") : t("labels.none"));
}

export interface ConnectionFile {
  provider?: ProviderId | null;
  /** Model chosen per assistant (empty = the assistant's default). */
  models?: Partial<Record<ProviderId, string>>;
  ollama?: { baseUrl?: string | null };
  compatible?: { baseUrl?: string | null; name?: string | null };
  updatedAt?: string;
}

const FILE = "ai-connection.json";
const cache = globalThis as unknown as { __careerOsAiConnection?: { file: string; mtimeMs: number; value: ConnectionFile } };

function connectionPath() {
  return path.join(storageConfig.dataDir, FILE);
}

export function readConnection(): ConnectionFile {
  const file = connectionPath();
  try {
    const { mtimeMs } = fs.statSync(file);
    const hit = cache.__careerOsAiConnection;
    if (hit && hit.file === file && hit.mtimeMs === mtimeMs) return hit.value;
    const value = JSON.parse(fs.readFileSync(file, "utf8")) as ConnectionFile;
    cache.__careerOsAiConnection = { file, mtimeMs, value };
    return value;
  } catch {
    return {};
  }
}

export function writeConnection(patch: Partial<ConnectionFile>) {
  const file = connectionPath();
  const current = readConnection();
  const next: ConnectionFile = {
    ...current,
    ...patch,
    models: { ...current.models, ...patch.models },
    ollama: { ...current.ollama, ...patch.ollama },
    compatible: { ...current.compatible, ...patch.compatible },
    updatedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
  fs.renameSync(tmp, file);
  delete cache.__careerOsAiConnection;
  return next;
}

const env = (key: string) => process.env[key]?.trim() || "";

export const OPENAI_BASE_URL = "https://api.openai.com/v1";
const isOpenAiBase = (url: string) => /^https:\/\/api\.openai\.com(\/|$)/i.test(url);

/** Assistant set at install time, when none was chosen in the app. */
export function defaultProvider(): ProviderId {
  // A Claude key pasted with an earlier version turned the assistant on: keep it on, now through the API directly.
  if (storedAnthropicKey()) return "anthropic";
  switch (env("AI_PROVIDER")) {
    case "anthropic":
      return "anthropic";
    case "openai":
      return !env("OPENAI_BASE_URL") || isOpenAiBase(env("OPENAI_BASE_URL")) ? "openai" : "compatible";
    case "ollama":
      return "ollama";
    case "codex":
      return "codex";
    case "none":
      return "none";
    default:
      return "claude-code";
  }
}

export function activeProviderId(): ProviderId {
  const chosen = readConnection().provider;
  return chosen && (PROVIDER_IDS as readonly string[]).includes(chosen) ? chosen : defaultProvider();
}

export function providerChosen(): boolean {
  return Boolean(readConnection().provider);
}

/** Model picked for an assistant in the app, then the install defaults. */
export function chosenModel(id: ProviderId): string | null {
  const picked = readConnection().models?.[id]?.trim();
  if (picked) return picked;
  if (id === "compatible" && !readConnection().compatible?.baseUrl) return env("OPENAI_MODEL") || env("AI_MODEL") || null;
  if (id === "openai") return env("OPENAI_MODEL") || null;
  return null;
}

// ---------------------------------------------------------------------------
// Addresses and keys
// ---------------------------------------------------------------------------

/** Turns « localhost:11434 », « http://127.0.0.1:11434/ » or an OLLAMA_HOST value into a base URL. */
export function normalizeBaseUrl(raw: string): string {
  let url = raw.trim().replace(/\s+/g, "");
  if (!url) return "";
  if (!/^https?:\/\//i.test(url)) url = `${/^(localhost|127\.|0\.0\.0\.0|\[::1\]|host\.docker\.internal)/i.test(url) ? "http" : "https"}://${url}`;
  url = url.replace(/\/+$/, "").replace(/\/chat\/completions$/i, "").replace(/\/models$/i, "");
  return url.replace(/:\/\/0\.0\.0\.0/, "://127.0.0.1");
}

export function isLocalUrl(url: string) {
  return /^https?:\/\/(localhost|127\.|\[::1\]|host\.docker\.internal|192\.168\.|10\.)/i.test(url);
}

export function ollamaBaseUrl(inDocker: boolean): string {
  const picked = readConnection().ollama?.baseUrl?.trim();
  if (picked) return normalizeBaseUrl(picked).replace(/\/(api|v1)$/i, "");
  if (env("OLLAMA_HOST")) return normalizeBaseUrl(env("OLLAMA_HOST")).replace(/\/(api|v1)$/i, "");
  return inDocker ? "http://host.docker.internal:11434" : "http://127.0.0.1:11434";
}

export function openaiKey(): { key: string; source: "app" | "env" } | null {
  const stored = storedSecret("openaiApiKey");
  if (stored) return { key: stored, source: "app" };
  const fromEnv = env("OPENAI_API_KEY");
  return fromEnv && (!env("OPENAI_BASE_URL") || isOpenAiBase(env("OPENAI_BASE_URL"))) ? { key: fromEnv, source: "env" } : null;
}

export interface CompatibleConfig {
  baseUrl: string;
  name: string | null;
  apiKey: string | null;
  keySource: "app" | "env" | null;
  model: string | null;
}

/** The compatible service set in the app, or the one configured at install time (AI_PROVIDER=openai + OPENAI_BASE_URL). */
export function compatibleConfig(): CompatibleConfig | null {
  const c = readConnection().compatible;
  if (c?.baseUrl) {
    const key = storedSecret("compatibleApiKey");
    return { baseUrl: normalizeBaseUrl(c.baseUrl), name: c.name ?? null, apiKey: key, keySource: key ? "app" : null, model: chosenModel("compatible") };
  }
  const base = env("OPENAI_BASE_URL");
  if (base && !isOpenAiBase(base)) {
    const key = env("OPENAI_API_KEY") || null;
    return { baseUrl: normalizeBaseUrl(base), name: null, apiKey: key, keySource: key ? "env" : null, model: chosenModel("compatible") };
  }
  return null;
}
