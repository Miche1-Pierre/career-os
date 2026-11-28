/**
 * ChatGPT with the user's subscription (Plus, Pro…), through Codex, OpenAI's command-line agent, on this computer.
 *
 *  - Detection: `codex --version`, then `codex login status` (exit code 0 when signed in).
 *  - Sign-in without a terminal: « Se connecter » opens a window that runs `codex login`, which opens the browser on
 *    OpenAI's sign-in page.
 *  - Chat: `codex exec --json` with the Career OS MCP server passed on the command line (`-c mcp_servers.…`), the
 *    user's own Codex configuration ignored, no shell, read-only sandbox; resumed with `codex exec resume <id>`.
 *  - Structured answers: `codex exec --output-schema`.
 * Written from Codex's documentation and source (github.com/openai/codex, exec events and config); Codex was not
 * installed on the development computer, so the live behaviour is not verified.
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AppError } from "@/server/context";
import { cliInstallOffered } from "../install-claude";
import { env, inDocker, openConsoleWindow, PARENT_SESSION_ENV, quoteArg, runCommand } from "../runtime";
import { parseJsonLoose } from "./http";
import type { AIStatus, CliChatEvent, CliChatOptions, ProviderCall, ProviderResult } from "./types";

export interface CodexBin {
  command: string;
  /** Arguments before Codex's own (npm install: node + the package's launcher script). */
  prefix: string[];
}

/** Where Codex is installed: winget, OpenAI's installer, npm, Homebrew… then the PATH. */
export function resolveCodexBin(): CodexBin {
  if (env("CODEX_BIN")) return { command: env("CODEX_BIN"), prefix: [] };
  const home = os.homedir();
  const exists = (p: string) => {
    try {
      return Boolean(p) && fs.existsSync(/*turbopackIgnore: true*/ p);
    } catch {
      return false;
    }
  };
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA ?? "";
    for (const candidate of [
      path.join(local, "Microsoft", "WinGet", "Links", "codex.exe"),
      path.join(local, "Programs", "OpenAI", "Codex", "bin", "codex.exe"),
    ]) {
      if (exists(candidate)) return { command: candidate, prefix: [] };
    }
    // npm install -g @openai/codex: the shim is a .cmd (cannot be started without a shell); run its launcher with node.
    const launcher = path.join(process.env.APPDATA ?? "", "npm", "node_modules", "@openai", "codex", "bin", "codex.js");
    if (exists(launcher)) return { command: process.execPath, prefix: [launcher] };
    return { command: "codex.exe", prefix: [] };
  }
  for (const candidate of [path.join(home, ".local", "bin", "codex"), path.join(home, ".codex", "bin", "codex"), "/opt/homebrew/bin/codex", "/usr/local/bin/codex", path.join(home, ".npm-global", "bin", "codex")]) {
    if (exists(candidate)) return { command: candidate, prefix: [] };
  }
  return { command: "codex", prefix: [] };
}

const run = (args: string[], options: Parameters<typeof runCommand>[2] = {}) => {
  const bin = resolveCodexBin();
  return runCommand(bin.command, [...bin.prefix, ...args], options);
};

const cache = globalThis as unknown as { __careerOsCodex?: { at: number; version: string | null; login: CodexLogin | null } };

export function invalidateCodexCache() {
  delete cache.__careerOsCodex;
}

export interface CodexLogin {
  loggedIn: boolean;
  method: "chatgpt" | "api-key" | "other" | null;
}

/** `codex login status`: exit code 0 and « Logged in using ChatGPT » / « API key configured », or « Not logged in ». */
export function parseCodexLoginStatus(code: number | null, output: string): CodexLogin | null {
  if (code === null) return null;
  if (code !== 0) return { loggedIn: false, method: null };
  return { loggedIn: true, method: /chatgpt/i.test(output) ? "chatgpt" : /api key/i.test(output) ? "api-key" : "other" };
}

async function codexState() {
  const c = cache.__careerOsCodex;
  if (c && Date.now() - c.at < (c.login?.loggedIn ? 5 * 60_000 : 20_000)) return c;
  const versionRun = await run(["--version"], { timeoutMs: 10_000 });
  const version = versionRun.code === 0 ? versionRun.stdout.replace(/^codex(-cli)?\s*/i, "").trim() || "?" : null;
  let login: CodexLogin | null = null;
  if (version) {
    const status = await run(["login", "status"], { timeoutMs: 15_000 });
    login = parseCodexLoginStatus(status.code, `${status.stdout}\n${status.stderr}`);
  }
  const value = { at: Date.now(), version, login };
  cache.__careerOsCodex = value;
  return value;
}

const base = (model: string | null): Omit<AIStatus, "available" | "detail" | "setup"> => ({ provider: "codex", label: "ChatGPT", mode: "cli", model, webSearch: true });

export async function codexStatus(model: string | null): Promise<AIStatus> {
  if (inDocker()) return { ...base(model), available: false, detail: "L'abonnement ChatGPT n'est pas disponible dans un conteneur Docker.", setup: "Utilise une clé OpenAI, Ollama ou un service compatible." };
  const { version, login } = await codexState();
  if (!version) {
    return {
      ...base(model),
      available: false,
      installed: false,
      install: cliInstallOffered() ? "codex" : null,
      detail: "Codex n'est pas installé sur cet ordinateur. C'est le programme gratuit d'OpenAI qui utilise ton abonnement ChatGPT.",
      setup: cliInstallOffered() ? "Clique sur « Installer Codex » : une fenêtre s'ouvre, accepte les conditions, puis reviens ici." : "Installe Codex depuis le site d'OpenAI, puis reviens ici.",
    };
  }
  if (login && !login.loggedIn) {
    return {
      ...base(model),
      available: false,
      installed: true,
      signedIn: false,
      login: process.platform === "win32" || process.platform === "darwin",
      detail: "Codex est installé, mais pas connecté à ton compte ChatGPT.",
      setup: "Clique sur « Se connecter » : une fenêtre s'ouvre, puis ton navigateur pour te connecter avec ton compte ChatGPT.",
    };
  }
  return { ...base(model), available: true, installed: true, signedIn: true, detail: login?.method === "api-key" ? "Codex est connecté avec une clé OpenAI." : "Connecté à ton compte ChatGPT.", setup: null };
}

/** Opens the sign-in window (`codex login`, which opens the browser). */
export function startCodexLogin(): boolean {
  invalidateCodexCache();
  const bin = resolveCodexBin();
  return openConsoleWindow("Connexion à ChatGPT", [bin.command, ...bin.prefix].map(quoteArg).join(" ") + " login", "C'est fait : tu peux fermer cette fenêtre et revenir dans Career OS.");
}

/** A string as a TOML value for `-c key=value` (TOML basic strings use JSON's escapes). */
export const tomlString = (value: string) => JSON.stringify(value).replace(/\\u(d[89a-f][0-9a-f]{2})/gi, "");

/** Everything Codex may do on its own is switched off: no shell, no file edits, no plugins or connectors. */
const LOCKED_DOWN = [
  `sandbox_mode="read-only"`,
  `approval_policy="never"`,
  "features.shell_tool=false",
  "features.unified_exec=false",
  "features.view_image=false",
  "features.apps=false",
  "features.plugins=false",
  "features.browser_use=false",
  "features.computer_use=false",
  "features.image_generation=false",
  "features.multi_agent=false",
];

export interface CodexArgsInput {
  system: string;
  model?: string | null;
  webSearch: boolean;
  /** Chat: the Career OS MCP server. */
  mcpUrl?: string;
  /** Name of the environment variable holding the MCP bearer token (APP_ACCESS_TOKEN), if any. */
  bearerEnv?: string | null;
  sessionId?: string | null;
  /** Structured answer: JSON Schema file. */
  outputSchemaFile?: string;
}

/** Command-line arguments of `codex exec` (the prompt is sent on stdin: « - »). */
export function codexExecArgs(input: CodexArgsInput): string[] {
  const args = ["exec"];
  if (input.sessionId) args.push("resume", input.sessionId);
  args.push("--json", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules");
  if (!input.mcpUrl) args.push("--ephemeral");
  for (const c of LOCKED_DOWN) args.push("-c", c);
  args.push("-c", `web_search="${input.webSearch ? "live" : "disabled"}"`);
  args.push("-c", `developer_instructions=${tomlString(input.system)}`);
  if (input.mcpUrl) {
    args.push(
      "-c",
      `mcp_servers.careeros.url=${tomlString(input.mcpUrl)}`,
      "-c",
      `mcp_servers.careeros.default_tools_approval_mode="approve"`,
      "-c",
      "mcp_servers.careeros.required=true",
      "-c",
      "mcp_servers.careeros.tool_timeout_sec=900",
      "-c",
      `mcp_servers.careeros.http_headers={ "x-career-os-actor" = "AI" }`,
    );
    if (input.bearerEnv) args.push("-c", `mcp_servers.careeros.bearer_token_env_var=${tomlString(input.bearerEnv)}`);
  }
  if (input.outputSchemaFile) args.push("--output-schema", input.outputSchemaFile);
  if (input.model) args.push("-m", input.model);
  args.push("-");
  return args;
}

/** Plain French for what Codex reports. */
export function explainCodexError(message: string): string {
  if (/ENOENT|not recognized|no such file/i.test(message)) return "Codex n'est pas installé sur cet ordinateur : installe-le depuis Paramètres → Assistant IA.";
  if (/not logged in|login required|unauthorized|\b401\b|sign in again|token.{0,20}(expired|invalid)|refresh token/i.test(message)) {
    return "ChatGPT n'est plus connecté sur cet ordinateur. Dans Paramètres → Assistant IA, clique sur « Se connecter » dans la carte ChatGPT.";
  }
  if (/usage limit|rate.?limit|\b429\b|quota|too many requests/i.test(message)) return "Tu as atteint la limite d'utilisation de ton abonnement ChatGPT pour le moment : réessaie plus tard.";
  if (/mcp/i.test(message) && /(fail|error|connect|start)/i.test(message)) return "Codex n'a pas pu joindre Career OS. Réessaie ; si ça continue, redémarre Career OS.";
  return message.slice(0, 600);
}

function workDir(sub: string) {
  const dir = path.join(os.tmpdir(), "career-os-codex", sub);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export interface CodexEventState {
  text: string;
  sessionId: string | null;
  announced: Set<string>;
  finished: boolean;
}

/** Turns one JSONL line of `codex exec --json` into chat events. */
export function codexLineEvents(line: string, state: CodexEventState): CliChatEvent[] {
  let msg: { type?: string; thread_id?: string; message?: string; error?: { message?: string }; item?: Record<string, unknown> & { id?: string; type?: string } };
  try {
    msg = JSON.parse(line);
  } catch {
    return [];
  }
  const out: CliChatEvent[] = [];
  const item = msg.item;
  switch (msg.type) {
    case "thread.started":
      if (msg.thread_id && msg.thread_id !== state.sessionId) {
        state.sessionId = msg.thread_id;
        out.push({ type: "session", sessionId: msg.thread_id });
      }
      break;
    case "item.started":
    case "item.completed": {
      if (!item) break;
      const id = String(item.id ?? "");
      if ((item.type === "mcp_tool_call" || item.type === "web_search") && !state.announced.has(id)) {
        state.announced.add(id);
        if (item.type === "mcp_tool_call") out.push({ type: "tool", name: String(item.tool ?? ""), input: item.arguments ?? null });
        else out.push({ type: "tool", name: "WebSearch", input: { query: item.query ?? "" } });
      }
      if (msg.type === "item.completed" && item.type === "agent_message" && typeof item.text === "string" && item.text) {
        const delta = state.text ? `\n\n${item.text}` : item.text;
        state.text += delta;
        out.push({ type: "text", delta });
      }
      break;
    }
    case "turn.completed":
      state.finished = true;
      out.push({ type: "done", text: state.text, sessionId: state.sessionId, model: null, costUsd: null });
      break;
    case "turn.failed":
      state.finished = true;
      out.push({ type: "error", message: explainCodexError(msg.error?.message ?? "Codex s'est arrêté."), sessionId: state.sessionId });
      break;
    case "error":
      state.finished = true;
      out.push({ type: "error", message: explainCodexError(msg.message ?? "Codex s'est arrêté."), sessionId: state.sessionId });
      break;
  }
  return out;
}

function spawnCodex(args: string[], extraEnv: Record<string, string | undefined>, cwd: string) {
  const bin = resolveCodexBin();
  return spawn(/*turbopackIgnore: true*/ bin.command, [...bin.prefix, ...args], { cwd, env: { ...process.env, ...PARENT_SESSION_ENV, ...extraEnv }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
}

/** In-app chat turn with Codex. Same events as streamClaude (bridge/claude-runner.mjs). */
export function streamCodex(options: CliChatOptions & { webSearch?: boolean; timeoutMs?: number }, onEvent: (event: CliChatEvent) => void): { done: Promise<void>; cancel: () => void } {
  const started = Date.now();
  const token = options.mcpHeaders?.Authorization?.replace(/^Bearer\s+/i, "") ?? null;
  const args = codexExecArgs({ system: options.system, model: options.model, webSearch: options.webSearch ?? true, mcpUrl: options.mcpUrl, bearerEnv: token ? "CAREER_OS_MCP_TOKEN" : null, sessionId: options.sessionId });
  let child: ReturnType<typeof spawn> | null = null;
  let cancelled = false;
  const done = new Promise<void>((resolve) => {
    const state: CodexEventState = { text: "", sessionId: options.sessionId ?? null, announced: new Set(), finished: false };
    let settled = false;
    const finish = (event?: CliChatEvent) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (event) onEvent(event.type === "done" ? { ...event, durationMs: Date.now() - started } : event);
      resolve();
    };
    try {
      child = spawnCodex(args, { ...options.env, ...(token ? { CAREER_OS_MCP_TOKEN: token } : {}) }, workDir("chat"));
    } catch (error) {
      finish({ type: "error", message: explainCodexError(error instanceof Error ? error.message : String(error)) });
      return;
    }
    const timer = setTimeout(() => {
      child?.kill("SIGKILL");
      finish({ type: "error", message: "Codex a mis trop de temps à répondre (15 minutes) : la demande a été arrêtée." });
    }, options.timeoutMs ?? 900_000);
    const err: Buffer[] = [];
    let buffer = "";
    child.stderr?.on("data", (d: Buffer) => err.push(d));
    child.stdout?.on("data", (d: Buffer) => {
      buffer += d.toString("utf8");
      let nl;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        for (const event of codexLineEvents(line, state)) {
          if (event.type === "done" || event.type === "error") finish(event);
          else onEvent(event);
        }
      }
    });
    child.on("error", (error) => finish({ type: "error", message: explainCodexError(`${(error as NodeJS.ErrnoException).code ?? ""} ${error.message}`) }));
    child.on("close", (code) => {
      if (cancelled) return finish({ type: "error", message: "Arrêté." });
      const stderr = Buffer.concat(err).toString("utf8").trim();
      finish({ type: "error", message: explainCodexError(stderr.slice(-600) || `Codex s'est arrêté (code ${code}).`), sessionId: state.sessionId });
    });
    child.stdin?.on("error", () => {});
    child.stdin?.end(options.prompt, "utf8");
  });
  return {
    done,
    cancel: () => {
      cancelled = true;
      try {
        child?.kill("SIGKILL");
      } catch {
        /* ignore */
      }
    },
  };
}

/** Structured answer with Codex (`--output-schema`). */
export async function codexGenerate(input: ProviderCall, model: string | null): Promise<ProviderResult> {
  const dir = workDir("run");
  const schemaFile = path.join(dir, `schema-${crypto.randomUUID()}.json`);
  fs.writeFileSync(schemaFile, JSON.stringify(input.jsonSchema), "utf8");
  try {
    const result = await run(codexExecArgs({ system: input.system, model, webSearch: Boolean(input.webTools), outputSchemaFile: schemaFile }), { input: input.prompt, timeoutMs: input.timeoutMs });
    if (result.code === null) throw new AppError("UNAVAILABLE", "Codex a mis trop de temps à répondre. Réessaie.");
    const state: CodexEventState = { text: "", sessionId: null, announced: new Set(), finished: false };
    let failure: string | null = null;
    let last = "";
    for (const line of result.stdout.split("\n")) {
      for (const event of codexLineEvents(line.trim(), state)) {
        if (event.type === "error") failure = event.message;
        if (event.type === "text") last = event.delta.replace(/^\n\n/, "");
      }
    }
    if (failure) throw new AppError("UNAVAILABLE", failure);
    if (!last) throw new AppError("UNAVAILABLE", explainCodexError(result.stderr.slice(-600) || "Codex n'a renvoyé aucun résultat."));
    return { value: parseJsonLoose(last), model, costUsd: null };
  } finally {
    fs.rm(schemaFile, { force: true }, () => {});
  }
}
