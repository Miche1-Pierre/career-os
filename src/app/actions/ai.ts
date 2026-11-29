"use server";

import { AppError } from "@/server/context";
import { runAction } from "@/server/action-utils";
import { PROVIDER_IDS, type ProviderId } from "@/server/ai/connection";
import { connectCompatible, connectOllama, connectWithKey, disconnect, listServiceModels, setProviderModel, testProvider, activateProvider } from "@/server/ai/connect";
import { aiOverview } from "@/server/ai/overview";
import { invalidateAiStatus } from "@/server/ai";
import { cliSetupUrl, startCliInstall, type InstallableCli } from "@/server/ai/install-claude";
import { startClaudeLogin } from "@/server/ai/providers/claude-code";
import { startCodexLogin } from "@/server/ai/providers/codex";

function providerId(value: unknown): ProviderId {
  if (typeof value === "string" && (PROVIDER_IDS as readonly string[]).includes(value)) return value as ProviderId;
  throw new AppError("VALIDATION", "Assistant inconnu.");
}

const cli = (value: unknown): InstallableCli => {
  if (value === "claude-code" || value === "codex") return value;
  throw new AppError("VALIDATION", "Programme inconnu.");
};

/** Fresh state of every assistant (« Vérifier », and while a sign-in window is open). */
export async function aiOverviewAction() {
  return runAction(
    async () => {
      invalidateAiStatus();
      return aiOverview();
    },
    { revalidate: false },
  );
}

export async function connectKeyAction(provider: "anthropic" | "openai", key: string) {
  return runAction(async () => {
    if (provider !== "anthropic" && provider !== "openai") throw new AppError("VALIDATION", "Assistant inconnu.");
    await connectWithKey(provider, String(key ?? ""));
    return aiOverview();
  });
}

export async function connectOllamaAction(model: string | null) {
  return runAction(async () => {
    await connectOllama(model ? String(model) : null);
    return aiOverview();
  });
}

export async function listServiceModelsAction(input: { baseUrl: string; apiKey?: string | null; name?: string | null }) {
  return runAction(() => listServiceModels({ baseUrl: String(input?.baseUrl ?? ""), apiKey: input?.apiKey ? String(input.apiKey) : null, name: input?.name ? String(input.name) : null }), { revalidate: false });
}

export async function connectServiceAction(input: { name?: string | null; baseUrl: string; apiKey?: string | null; model: string }) {
  return runAction(async () => {
    await connectCompatible({ name: input?.name ? String(input.name) : null, baseUrl: String(input?.baseUrl ?? ""), apiKey: input?.apiKey ? String(input.apiKey) : null, model: String(input?.model ?? "") });
    return aiOverview();
  });
}

export async function activateProviderAction(provider: string) {
  return runAction(async () => {
    await activateProvider(providerId(provider));
    return aiOverview();
  });
}

export async function disconnectProviderAction(provider: string) {
  return runAction(async () => {
    disconnect(providerId(provider));
    return aiOverview();
  });
}

export async function setProviderModelAction(provider: string, model: string) {
  return runAction(async () => {
    setProviderModel(providerId(provider), String(model ?? ""));
    return aiOverview();
  });
}

export async function testProviderAction(provider: string) {
  return runAction(() => testProvider(providerId(provider)), { revalidate: false });
}

/** Opens the window that installs Claude Code or Codex (winget shows the terms and asks for consent itself). */
export async function installCliAction(program: string) {
  return runAction(async () => ({ started: await startCliInstall(cli(program)), url: cliSetupUrl(cli(program)) }), { revalidate: false });
}

/** Opens the sign-in window of Claude Code or Codex (it opens the browser on the publisher's sign-in page). */
export async function loginCliAction(program: string) {
  return runAction(async () => ({ started: await (cli(program) === "codex" ? startCodexLogin() : startClaudeLogin()) }), { revalidate: false });
}
