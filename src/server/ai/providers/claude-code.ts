/**
 * Claude with the user's subscription (Pro or Max), through Claude Code (Anthropic's program) on this computer.
 *
 * Reached as a CLI in this process' environment (desktop install, or a container with CLAUDE_CODE_OAUTH_TOKEN), or
 * through the host bridge (Docker). Signing in without a terminal: « Se connecter » opens a window that runs
 * `claude auth login`, which opens the browser on Anthropic's sign-in page; the app then reads `claude auth status`.
 */
import fs from "node:fs";
import path from "node:path";
import { resolveClaudeBin, runClaude } from "../../../../bridge/claude-runner.mjs";
import { AppError } from "@/server/context";
import { explainClaudeError } from "../credentials";
import { cliInstallOffered } from "../install-claude";
import { env, inDocker, openConsoleWindow, quoteArg, runCommand } from "../runtime";
import { aiT } from "../text";
import type { AIStatus, ProviderCall, ProviderResult } from "./types";

type ClaudeMode = "cli" | "bridge" | null;

/** How Claude Code is reached: CLI in this process' environment (container with token, or this computer) or host bridge. */
export function claudeMode(): ClaudeMode {
  const forced = env("CLAUDE_CODE_MODE");
  if (forced === "cli" || forced === "bridge") return forced;
  const keyForCli = Boolean(env("ANTHROPIC_API_KEY") && env("AI_PROVIDER") === "claude-code");
  if (env("CLAUDE_CODE_OAUTH_TOKEN") || (keyForCli && inDocker())) return "cli";
  if (!inDocker()) return "cli"; // this computer: Claude Code signs in with the user's account
  if (env("CLAUDE_BRIDGE_URL")) return "bridge";
  return null;
}

const cache = globalThis as unknown as {
  __careerOsClaudeVersion?: { value: string | null; at: number };
  __careerOsClaudeAuth?: { value: ClaudeAuth | null; at: number };
};

/**
 * Forgets the sign-in state (checked again at the next status). A version already found is kept for its 5 minutes:
 * each check starts Claude Code, which takes seconds on Windows, and « Vérifier » / the sign-in wait ask every 4 s.
 */
export function invalidateClaudeCache() {
  if (!cache.__careerOsClaudeVersion?.value) delete cache.__careerOsClaudeVersion;
  delete cache.__careerOsClaudeAuth;
}

/** `claude --version` → « 2.1.312 » (null: not installed or it would not start). */
export function parseClaudeVersion(code: number | null, stdout: string): string | null {
  if (code !== 0) return null;
  return stdout.trim().replace(/\s*\(Claude Code\)\s*$/i, "") || null;
}

async function cachedVersion() {
  const c = cache.__careerOsClaudeVersion;
  if (c && Date.now() - c.at < 5 * 60_000) return c.value;
  const result = await runCommand(resolveClaudeBin(), ["--version"], { timeoutMs: 15_000 });
  const value = parseClaudeVersion(result.code, result.stdout);
  cache.__careerOsClaudeVersion = { value, at: Date.now() };
  return value;
}

export interface ClaudeAuth {
  loggedIn: boolean;
  method: string | null;
}

/** `claude auth status --json`; null when this version of Claude Code cannot tell. */
export function parseClaudeAuthStatus(stdout: string): ClaudeAuth | null {
  try {
    const body = JSON.parse(stdout) as { loggedIn?: unknown; authMethod?: unknown };
    if (typeof body.loggedIn !== "boolean") return null;
    return { loggedIn: body.loggedIn, method: typeof body.authMethod === "string" ? body.authMethod : null };
  } catch {
    return null;
  }
}

async function claudeAuth(): Promise<ClaudeAuth | null> {
  const c = cache.__careerOsClaudeAuth;
  // Signed in: checked again every 5 minutes (each check starts Claude Code). Not signed in: every 20 s, to notice the sign-in.
  if (c && Date.now() - c.at < (c.value?.loggedIn ? 5 * 60_000 : 20_000)) return c.value;
  const result = await runCommand(resolveClaudeBin(), ["auth", "status", "--json"], { timeoutMs: 15_000 });
  let value = parseClaudeAuthStatus(result.stdout);
  if (!value) {
    // Older Claude Code: the sign-in leaves a credentials file (on Windows and Linux).
    const home = process.env.USERPROFILE || process.env.HOME || "";
    value = home && fs.existsSync(path.join(home, ".claude", ".credentials.json")) ? { loggedIn: true, method: null } : null;
  }
  cache.__careerOsClaudeAuth = { value, at: Date.now() };
  return value;
}

const base = (model: string | null): Omit<AIStatus, "available" | "detail" | "setup"> => ({ provider: "claude-code", label: "Claude", mode: claudeMode(), model, webSearch: true });

export async function claudeCodeStatus(model: string | null): Promise<AIStatus> {
  const t = await aiT();
  const mode = claudeMode();
  if (mode === "cli") {
    const version = await cachedVersion();
    if (!version) {
      return {
        ...base(model),
        available: false,
        installed: false,
        detail: t("status.claude.notInstalled"),
        install: cliInstallOffered() ? "claude-code" : null,
        setup: inDocker() ? t("status.claude.setupDocker") : cliInstallOffered() ? t("status.claude.setupInstall") : t("status.claude.setupManual"),
      };
    }
    // A token or key given to the container is the account.
    if (env("CLAUDE_CODE_OAUTH_TOKEN") || (inDocker() && env("ANTHROPIC_API_KEY"))) {
      return { ...base(model), available: true, installed: true, signedIn: true, usage: false, detail: t("status.claude.connected"), setup: null };
    }
    const auth = await claudeAuth();
    if (auth && !auth.loggedIn) {
      return {
        ...base(model),
        available: false,
        installed: true,
        signedIn: false,
        login: !inDocker() && (process.platform === "win32" || process.platform === "darwin"),
        detail: t("status.claude.notSignedIn"),
        setup: t("status.claude.notSignedInSetup"),
      };
    }
    const apiBilling = auth?.method ? /api|console/i.test(auth.method) : false;
    return { ...base(model), available: true, installed: true, signedIn: true, usage: !inDocker() && !apiBilling, detail: t("status.claude.connected"), setup: null };
  }
  if (mode === "bridge") {
    const url = env("CLAUDE_BRIDGE_URL").replace(/\/$/, "");
    try {
      const res = await fetch(`${url}/health`, { headers: { authorization: `Bearer ${env("CLAUDE_BRIDGE_TOKEN")}` }, signal: AbortSignal.timeout(2500) });
      const body = (await res.json()) as { ok?: boolean; authorized?: boolean; claude?: string | null };
      if (!body.ok) throw new Error("bridge not ready");
      if (!body.authorized) return { ...base(model), available: false, detail: t("status.claude.bridgeToken"), setup: t("status.claude.bridgeTokenSetup") };
      if (!body.claude) return { ...base(model), available: false, detail: t("status.claude.bridgeNoClaude"), setup: t("status.claude.bridgeNoClaudeSetup") };
      const version = String(body.claude ?? "").replace(/\s*\(Claude Code\)\s*$/i, "");
      return { ...base(model), available: true, installed: true, signedIn: true, usage: true, detail: t("status.claude.bridgeReady", { version }), setup: null };
    } catch {
      return { ...base(model), available: false, detail: t("status.claude.bridgeDown"), setup: t("status.claude.bridgeDownSetup") };
    }
  }
  return { ...base(model), available: false, detail: t("status.claude.notConfigured"), setup: t("status.claude.notConfiguredSetup") };
}

/** Opens the sign-in window (`claude auth login`, which opens the browser). */
export async function startClaudeLogin(): Promise<boolean> {
  if (claudeMode() !== "cli" || inDocker()) return false;
  invalidateClaudeCache();
  const t = await aiT();
  return openConsoleWindow(t("window.claudeLogin"), `${quoteArg(resolveClaudeBin())} auth login`, t("window.loginDone"));
}

export async function claudeCodeGenerate(input: ProviderCall, model: string): Promise<ProviderResult> {
  const t = await aiT();
  const mode = claudeMode();
  const fallbackModel = model === "opus" ? "sonnet" : null;
  if (mode === "bridge") {
    const url = env("CLAUDE_BRIDGE_URL").replace(/\/$/, "");
    const res = await fetch(`${url}/v1/run`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${env("CLAUDE_BRIDGE_TOKEN")}` },
      body: JSON.stringify({ system: input.system, prompt: input.prompt, schema: input.jsonSchema, model, fallbackModel, effort: input.effort, timeoutMs: input.timeoutMs, webTools: input.webTools }),
      signal: AbortSignal.timeout(input.timeoutMs + 15_000),
    }).catch((error: unknown) => {
      throw new AppError("UNAVAILABLE", t("errors.claude.bridgeDown", { error: error instanceof Error ? error.message : String(error) }));
    });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; structured?: unknown; model?: string | null; costUsd?: number | null };
    if (!res.ok || !body.ok) throw new AppError("UNAVAILABLE", explainClaudeError(body.error ?? t("errors.claude.bridgeError", { status: res.status }), t));
    return { value: body.structured, model: body.model ?? model, costUsd: body.costUsd ?? null };
  }
  if (mode === "cli") {
    const result = await runClaude({ system: input.system, prompt: input.prompt, schema: input.jsonSchema, model, fallbackModel, effort: input.effort, timeoutMs: input.timeoutMs, webTools: input.webTools }).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      const explained = explainClaudeError(message, t);
      throw explained === message ? error : new AppError("UNAVAILABLE", explained);
    });
    return { value: result.structured, model: result.model ?? model, costUsd: result.costUsd };
  }
  throw new AppError("UNAVAILABLE", t("errors.claude.notConfigured"));
}
