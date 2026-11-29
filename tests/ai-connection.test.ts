import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { activeProviderId, chosenModel, compatibleConfig, normalizeBaseUrl, ollamaBaseUrl, providerChosen, readConnection, writeConnection } from "@/server/ai/connection";
import { saveAnthropicKey, storedSecret } from "@/server/ai/credentials";
import { connectCompatible, connectWithKey, disconnect, normalizeOpenAiKey, normalizeServiceKey, activateProvider } from "@/server/ai/connect";
import { providerStatus } from "@/server/ai";
import { codexExecArgs, codexLineEvents, explainCodexError, parseCodexLoginStatus, tomlString, type CodexEventState } from "@/server/ai/providers/codex";
import { parseClaudeAuthStatus } from "@/server/ai/providers/claude-code";
import { claudeChatArgs } from "../bridge/claude-runner.mjs";
import { aiT, type AiT } from "@/server/ai/text";

vi.mock("@/server/i18n", async (importOriginal) => (await import("./helpers/locale")).frenchByDefault(importOriginal));

const KEY = "sk-ant-api03-" + "a".repeat(40) + "WXYZ";
const OPENAI_KEY = "sk-proj-" + "b".repeat(40);
const saved = { ...process.env };
let dir = "";
let t: AiT;
beforeAll(async () => {
  t = await aiT("fr");
});

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "career-os-ai-"));
  process.env.APP_DATA_DIR = dir;
  for (const k of ["AI_PROVIDER", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "OPENAI_BASE_URL", "OPENAI_MODEL", "OLLAMA_HOST", "AI_MODEL"]) delete process.env[k];
});
afterEach(() => {
  process.env = { ...saved };
});

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

describe("which assistant is active", () => {
  it("follows the installation until one is chosen in the app, then keeps that choice", () => {
    expect(activeProviderId()).toBe("claude-code");
    process.env.AI_PROVIDER = "none";
    expect(activeProviderId()).toBe("none");
    process.env.AI_PROVIDER = "openai";
    expect(activeProviderId()).toBe("openai");
    process.env.OPENAI_BASE_URL = "http://host.docker.internal:11434/v1";
    expect(activeProviderId()).toBe("compatible");
    expect(providerChosen()).toBe(false);
    writeConnection({ provider: "ollama", models: { ollama: "qwen3.5:9b" } });
    expect(activeProviderId()).toBe("ollama");
    expect(providerChosen()).toBe(true);
    expect(chosenModel("ollama")).toBe("qwen3.5:9b");
    // The connection lives next to the keys, outside the database (never exported).
    expect(JSON.parse(fs.readFileSync(path.join(dir, "ai-connection.json"), "utf8")).provider).toBe("ollama");
  });

  it("keeps a Claude key pasted with an earlier version working, now through the API directly", async () => {
    process.env.AI_PROVIDER = "none";
    await saveAnthropicKey(KEY, { check: async () => {} });
    expect(activeProviderId()).toBe("anthropic");
    expect((await providerStatus("anthropic")).available).toBe(true);
  });

  it("reads a compatible service set at install time, and one set in the app", () => {
    process.env.AI_PROVIDER = "openai";
    process.env.OPENAI_BASE_URL = "http://localhost:1234/v1/";
    process.env.OPENAI_MODEL = "qwen3";
    expect(compatibleConfig()).toMatchObject({ baseUrl: "http://localhost:1234/v1", model: "qwen3", apiKey: null });
    writeConnection({ compatible: { baseUrl: "api.mistral.ai/v1", name: "Mistral" }, models: { compatible: "mistral-large-latest" } });
    expect(compatibleConfig()).toMatchObject({ baseUrl: "https://api.mistral.ai/v1", name: "Mistral", model: "mistral-large-latest" });
  });

  it("finds Ollama on this computer, in Docker, or where OLLAMA_HOST says", () => {
    expect(ollamaBaseUrl(false)).toBe("http://127.0.0.1:11434");
    expect(ollamaBaseUrl(true)).toBe("http://host.docker.internal:11434");
    process.env.OLLAMA_HOST = "0.0.0.0:11500";
    expect(ollamaBaseUrl(false)).toBe("http://127.0.0.1:11500");
    expect(normalizeBaseUrl(" https://openrouter.ai/api/v1/chat/completions ")).toBe("https://openrouter.ai/api/v1");
    expect(normalizeBaseUrl("localhost:1234/v1")).toBe("http://localhost:1234/v1");
  });
});

describe("connecting an assistant", () => {
  it("checks an OpenAI key, keeps it on this computer, picks a model and switches to it", async () => {
    const fetchFn = (async (url: string, init?: RequestInit) => {
      expect(url).toBe("https://api.openai.com/v1/models");
      expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${OPENAI_KEY}`);
      return json({ data: [{ id: "gpt-5" }, { id: "gpt-5-mini" }, { id: "whisper-1" }] });
    }) as unknown as typeof fetch;
    await connectWithKey("openai", `OPENAI_API_KEY="${OPENAI_KEY}"`, { fetch: fetchFn });
    expect(storedSecret("openaiApiKey")).toBe(OPENAI_KEY);
    expect(readConnection()).toMatchObject({ provider: "openai", models: { openai: "gpt-5-mini" } });
    const status = await providerStatus("openai");
    expect(status).toMatchObject({ available: true, model: "gpt-5-mini", webSearch: false, apiKey: { source: "app" } });
    expect(JSON.stringify(status)).not.toContain(OPENAI_KEY);
  });

  it("does not keep a key the provider refuses", async () => {
    const refused = (async () => json({ error: { message: "Incorrect API key provided" } }, 401)) as unknown as typeof fetch;
    await expect(connectWithKey("openai", OPENAI_KEY, { fetch: refused })).rejects.toThrow(/refuse la clé/);
    expect(storedSecret("openaiApiKey")).toBeNull();
    expect(readConnection().provider).toBeUndefined();
  });

  it("recognizes keys pasted in the wrong place", () => {
    expect(() => normalizeOpenAiKey(KEY, t)).toThrow(/clé Claude/);
    expect(() => normalizeOpenAiKey("bonjour", t)).toThrow(/sk-/);
    expect(normalizeServiceKey("  Bearer gsk_123  ", t)).toBe("gsk_123");
    expect(normalizeServiceKey("", t)).toBeNull();
  });

  it("connects a compatible service with the model the user picked, then forgets its key on disconnect", async () => {
    const fetchFn = (async () => json({ data: [{ id: "mistral-small-latest" }, { id: "mistral-large-latest" }] })) as unknown as typeof fetch;
    await expect(connectCompatible({ name: "Mistral", baseUrl: "https://api.mistral.ai/v1", apiKey: "mk-1234567890", model: "gpt-9" }, { fetch: fetchFn })).rejects.toThrow(/ne propose pas/);
    await connectCompatible({ name: "Mistral", baseUrl: "https://api.mistral.ai/v1", apiKey: "mk-1234567890", model: "mistral-large-latest" }, { fetch: fetchFn });
    expect(activeProviderId()).toBe("compatible");
    expect(await providerStatus("compatible")).toMatchObject({ available: true, label: "Mistral", model: "mistral-large-latest" });
    // Changing the model later reuses the stored key.
    await connectCompatible({ name: "Mistral", baseUrl: "https://api.mistral.ai/v1", model: "mistral-small-latest" }, { fetch: fetchFn });
    expect(storedSecret("compatibleApiKey")).toBe("mk-1234567890");
    disconnect("compatible");
    expect(activeProviderId()).toBe("none");
    expect(storedSecret("compatibleApiKey")).toBeNull();
  });

  it("refuses to switch to an assistant that is not ready, and says why", async () => {
    await expect(activateProvider("anthropic")).rejects.toThrow(/Aucune clé Claude/);
    expect(readConnection().provider).toBeUndefined();
  });
});

describe("Claude Code and Codex on this computer", () => {
  it("reads Claude Code's sign-in state", () => {
    expect(parseClaudeAuthStatus('{"loggedIn": false, "authMethod": "none"}')).toEqual({ loggedIn: false, method: "none" });
    expect(parseClaudeAuthStatus('{"loggedIn": true, "authMethod": "claude.ai"}')).toEqual({ loggedIn: true, method: "claude.ai" });
    expect(parseClaudeAuthStatus("Usage: claude [options]")).toBeNull();
  });

  it("runs the Claude Code chat with only the Career OS tools and web search, resuming the session", () => {
    const args = claudeChatArgs({ mcpUrl: "http://localhost:3000/api/mcp", mcpHeaders: { Authorization: "Bearer t" }, model: "sonnet", sessionId: "s-1", systemFile: "sys.txt" });
    expect(args).toEqual(expect.arrayContaining(["--strict-mcp-config", "--setting-sources", "project", "--tools", "WebSearch,WebFetch", "--allowedTools", "mcp__career-os,WebSearch,WebFetch", "--model", "sonnet", "--resume", "s-1", "--system-prompt-file", "sys.txt"]));
    expect(JSON.parse(args[args.indexOf("--mcp-config") + 1])).toEqual({ mcpServers: { "career-os": { type: "http", url: "http://localhost:3000/api/mcp", headers: { Authorization: "Bearer t" } } } });
    expect(claudeChatArgs({ mcpUrl: "u", systemFile: "f" })).not.toContain("--resume");
  });

  it("runs Codex locked down, with the Career OS MCP server, and resumes its session", () => {
    const fresh = codexExecArgs({ system: 'Tu es "l\'assistant".\nRègles…', webSearch: true, mcpUrl: "http://127.0.0.1:3000/api/mcp", bearerEnv: "CAREER_OS_MCP_TOKEN" });
    expect(fresh.slice(0, 2)).toEqual(["exec", "--json"]);
    expect(fresh.at(-1)).toBe("-");
    const config = fresh.filter((_, i) => fresh[i - 1] === "-c");
    expect(config).toEqual(
      expect.arrayContaining([
        'sandbox_mode="read-only"',
        'approval_policy="never"',
        "features.shell_tool=false",
        'web_search="live"',
        'mcp_servers.careeros.url="http://127.0.0.1:3000/api/mcp"',
        'mcp_servers.careeros.default_tools_approval_mode="approve"',
        "mcp_servers.careeros.required=true",
        'mcp_servers.careeros.bearer_token_env_var="CAREER_OS_MCP_TOKEN"',
      ]),
    );
    expect(config).toContain(`developer_instructions=${JSON.stringify('Tu es "l\'assistant".\nRègles…')}`);
    expect(fresh).toEqual(expect.arrayContaining(["--skip-git-repo-check", "--ignore-user-config", "--ignore-rules"]));
    expect(fresh).not.toContain("--ephemeral");

    const resumed = codexExecArgs({ system: "s", webSearch: true, mcpUrl: "u", sessionId: "0199-thread", model: "gpt-5-codex" });
    expect(resumed.slice(0, 3)).toEqual(["exec", "resume", "0199-thread"]);
    expect(resumed).toEqual(expect.arrayContaining(["-m", "gpt-5-codex"]));

    const structured = codexExecArgs({ system: "s", webSearch: false, outputSchemaFile: "schema.json" });
    expect(structured).toEqual(expect.arrayContaining(["--ephemeral", "--output-schema", "schema.json"]));
    expect(structured.some((a) => a.startsWith("mcp_servers"))).toBe(false);
    expect(tomlString("a\ud800b")).toBe('"ab"');
  });

  it("turns Codex's JSON events into chat events", () => {
    const state: CodexEventState = { t, text: "", sessionId: null, announced: new Set(), finished: false };
    const lines = [
      '{"type":"thread.started","thread_id":"0199-a"}',
      '{"type":"turn.started"}',
      '{"type":"item.started","item":{"id":"item_0","type":"mcp_tool_call","server":"careeros","tool":"list_opportunities","arguments":{"status":"APPLIED"},"status":"in_progress"}}',
      '{"type":"item.completed","item":{"id":"item_0","type":"mcp_tool_call","server":"careeros","tool":"list_opportunities","arguments":{},"status":"completed"}}',
      '{"type":"item.completed","item":{"id":"item_1","type":"web_search","query":"VIE Bruxelles"}}',
      '{"type":"item.completed","item":{"id":"item_2","type":"agent_message","text":"Tu as 3 candidatures."}}',
      '{"type":"item.completed","item":{"id":"item_3","type":"agent_message","text":"Autre chose ?"}}',
      '{"type":"turn.completed","usage":{"input_tokens":10,"cached_input_tokens":0,"output_tokens":5}}',
    ];
    const events = lines.flatMap((l) => codexLineEvents(l, state));
    expect(events).toEqual([
      { type: "session", sessionId: "0199-a" },
      { type: "tool", name: "list_opportunities", input: { status: "APPLIED" } },
      { type: "tool", name: "WebSearch", input: { query: "VIE Bruxelles" } },
      { type: "text", delta: "Tu as 3 candidatures." },
      { type: "text", delta: "\n\nAutre chose ?" },
      { type: "done", text: "Tu as 3 candidatures.\n\nAutre chose ?", sessionId: "0199-a", model: null, costUsd: null },
    ]);
    expect(codexLineEvents('{"type":"turn.failed","error":{"message":"You\'ve hit your usage limit."}}', state)).toEqual([{ type: "error", message: expect.stringMatching(/limite d'utilisation/), sessionId: "0199-a" }]);
  });

  it("reads Codex's sign-in state and explains its errors", () => {
    expect(parseCodexLoginStatus(0, "Logged in using ChatGPT")).toEqual({ loggedIn: true, method: "chatgpt" });
    expect(parseCodexLoginStatus(1, "Not logged in")).toEqual({ loggedIn: false, method: null });
    expect(parseCodexLoginStatus(null, "")).toBeNull();
    expect(explainCodexError("401 Unauthorized: token expired", t)).toMatch(/Se connecter/);
    expect(explainCodexError("spawn codex.exe ENOENT", t)).toMatch(/pas installé/);
    expect(explainCodexError("", t)).toBe("Codex s'est arrêté.");
  });
});
