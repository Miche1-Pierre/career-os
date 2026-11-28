/**
 * Everything Settings → Assistant IA (and the welcome wizard) shows: the state of every assistant, the active one,
 * Ollama's installed models, the compatible service. Only hints of keys, never the keys.
 */
import { activeProviderId, compatibleConfig, providerChosen, readConnection, type ProviderId } from "./connection";
import { allProviderStatuses, ollamaState } from "./index";
import { cliInstallOffered } from "./install-claude";
import type { AIStatus } from "./providers/types";

export type ConnectableProvider = Exclude<ProviderId, "none">;

export interface AiOverview {
  active: ProviderId;
  chosen: boolean;
  providers: Record<ConnectableProvider, AIStatus>;
  ollama: { running: boolean; models: { name: string; tools: boolean; parameterSize: string | null; size: number | null }[] };
  compatible: { baseUrl: string | null; name: string | null; model: string | null; hasKey: boolean };
  models: Partial<Record<ProviderId, string>>;
  installOffered: boolean;
}

export async function aiOverview(): Promise<AiOverview> {
  const [providers, ollama] = await Promise.all([allProviderStatuses(), ollamaState()]);
  const compatible = compatibleConfig();
  return {
    active: activeProviderId(),
    chosen: providerChosen(),
    providers,
    ollama: { running: ollama.version !== null, models: ollama.models.map((m) => ({ name: m.name, tools: m.tools, parameterSize: m.parameterSize, size: m.size })) },
    compatible: { baseUrl: compatible?.baseUrl ?? null, name: compatible?.name ?? null, model: compatible?.model ?? null, hasKey: Boolean(compatible?.apiKey) },
    models: readConnection().models ?? {},
    installOffered: cliInstallOffered(),
  };
}
