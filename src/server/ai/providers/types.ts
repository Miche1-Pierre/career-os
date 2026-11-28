/**
 * One interface for every assistant Career OS can use. A provider answers three questions:
 *  - status():   is it ready on this computer, and what should the user do next (plain French)?
 *  - generate(): one structured answer (JSON matching a schema) for extraction and analysis features;
 *  - chat:       how the in-app chat runs: a CLI agent (Claude Code, Codex) that reaches the Career OS tools through the
 *                app's MCP server, or a ChatModel driven by the in-app agent loop (src/server/chat/agent.ts) that calls
 *                the same tools directly.
 */
import type { ProviderId } from "../connection";

export type { ProviderId };

export interface ProviderCall {
  system: string;
  prompt: string;
  jsonSchema: Record<string, unknown>;
  task: string;
  model: string | null;
  effort: string | null;
  timeoutMs: number;
  /** Research task: the assistant may search and read the web (only providers with `webSearch`). */
  webTools?: boolean;
}

export interface ProviderResult {
  value: unknown;
  model: string | null;
  costUsd: number | null;
}

export interface AIStatus {
  provider: ProviderId;
  /** « Claude », « ChatGPT », « Ollama »… */
  label: string;
  /** Ready to use right now. */
  available: boolean;
  /** The user picked this assistant in the app (otherwise it comes from the installation defaults). */
  chosen?: boolean;
  /** Technical route, for developers only (cli, bridge, api, local…). */
  mode: string | null;
  model: string | null;
  /** One plain sentence about the state. */
  detail: string;
  /** What to do next, in plain words (null when ready). */
  setup: string | null;
  /** API key in use, if any: pasted in the app or set at install time (only a hint, never the key). */
  apiKey?: { source: "app" | "env"; hint: string | null } | null;
  /** A program is missing and the app can install it (Windows). */
  install?: "claude-code" | "codex" | null;
  /** The program is installed but not signed in, and the app can open its sign-in window. */
  login?: boolean;
  /** The program is installed (CLI providers) / the local server answers (Ollama). */
  installed?: boolean;
  signedIn?: boolean;
  /** A subscription usage meter can be shown (Claude subscription only). */
  usage?: boolean;
  /** Research tasks (search the web) work with this assistant. */
  webSearch?: boolean;
}

// ---------------------------------------------------------------------------
// In-app agent loop: provider-neutral messages and tools
// ---------------------------------------------------------------------------

export interface ToolCall {
  id: string;
  name: string;
  /** Parsed arguments, or the raw text when the model produced invalid JSON. */
  arguments: Record<string, unknown> | string;
}

export type AgentMessage =
  | { role: "user"; content: string }
  /** `raw`: the provider's own content blocks, sent back unchanged on the next call (Anthropic thinking / server tools). */
  | { role: "assistant"; content: string; toolCalls?: ToolCall[]; raw?: unknown }
  | { role: "tool"; toolCallId: string; name: string; content: string; isError?: boolean };

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ModelTurn {
  text: string;
  toolCalls: ToolCall[];
  raw?: unknown;
  /** end: final answer · tool_use: run the tools · pause: server-side tools paused, call again · max_tokens · refusal */
  stop: "end" | "tool_use" | "pause" | "max_tokens" | "refusal";
  model: string | null;
  /** Server-side tools the provider ran itself during this call (Anthropic web search), for the tool list shown. */
  serverTools?: { name: string; input: unknown }[];
}

export interface ChatModel {
  provider: ProviderId;
  model: string;
  /** Local model (Ollama, LM Studio): fewer tools, shorter results, longer timeouts. */
  local: boolean;
  /** The provider searches and reads the web itself (Anthropic server tools). */
  serverWebTools: boolean;
  /** One model call: streams text through onText and resolves with the complete turn. */
  turn(input: { system: string; messages: AgentMessage[]; tools: ToolSpec[]; signal: AbortSignal; onText: (delta: string) => void }): Promise<ModelTurn>;
}

/** Events of a CLI chat run (Claude Code, Codex), normalized. */
export type CliChatEvent =
  | { type: "session"; sessionId: string }
  | { type: "text"; delta: string }
  | { type: "tool"; name: string; input: unknown }
  | { type: "done"; text: string; sessionId?: string | null; model?: string | null; costUsd?: number | null; durationMs?: number }
  | { type: "error"; message: string; sessionId?: string | null };

export interface CliChatOptions {
  system: string;
  prompt: string;
  mcpUrl: string;
  mcpHeaders?: Record<string, string>;
  model?: string | null;
  sessionId?: string | null;
  env?: Record<string, string | undefined>;
}

export type ChatEngine =
  | { kind: "claude-cli" }
  | { kind: "codex-cli" }
  | { kind: "agent"; model: ChatModel };
