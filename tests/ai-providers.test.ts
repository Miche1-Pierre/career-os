import { describe, expect, it, vi } from "vitest";
import { openAiChatModel, openAiGenerate, pickOpenAiModel, openAiChatModels, listOpenAiModels } from "@/server/ai/providers/openai";
import { listOllamaModels, ollamaChatModel, ollamaGenerate, pickOllamaModel } from "@/server/ai/providers/ollama";
import { anthropicChatModel, toAnthropicMessages } from "@/server/ai/providers/anthropic";
import { explainHttpError } from "@/server/ai/providers/http";
import type { ProviderCall } from "@/server/ai/providers/types";
import { aiT } from "@/server/ai/text";

vi.mock("@/server/i18n", async (importOriginal) => (await import("./helpers/locale")).frenchByDefault(importOriginal));

interface Call {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
  headers: Record<string, string>;
}

/** fetch stand-in: records each request and answers with the next scripted response. */
function fakeFetch(responses: (() => Response)[]) {
  const calls: Call[] = [];
  let i = 0;
  const fn = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers: Record<string, string> = {};
    new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined)).forEach((v, k) => (headers[k] = v));
    const raw = init.body ?? (input instanceof Request ? await input.text() : undefined);
    calls.push({ url, init, headers, body: typeof raw === "string" && raw ? JSON.parse(raw) : {} });
    return responses[Math.min(i++, responses.length - 1)]();
  };
  return { fetch: fn as unknown as typeof fetch, calls };
}

const stream = (chunks: string[], type = "text/event-stream") => () =>
  new Response(
    new ReadableStream({
      start(c) {
        for (const chunk of chunks) c.enqueue(new TextEncoder().encode(chunk));
        c.close();
      },
    }),
    { status: 200, headers: { "content-type": type } },
  );
const json = (value: unknown, status = 200) => () => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

const tools = [{ name: "get_analytics", description: "Stats", parameters: { type: "object", properties: { segment: { type: "string" } } } }];
const call: ProviderCall = { system: "Extract.", prompt: "Texte", jsonSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false }, task: "capture_analysis", model: null, effort: null, timeoutMs: 5000 };

describe("OpenAI and compatible services", () => {
  it("streams text and tool calls from Chat Completions, with the tools as functions", async () => {
    const { fetch, calls } = fakeFetch([
      stream([
        'data: {"model":"gpt-x","choices":[{"delta":{"content":"Je "}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"regarde."}}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"get_analytics","arguments":"{\\"seg"}}]}}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"ment\\":\\"ALL\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
        "data: [DONE]\n\n",
      ]),
    ]);
    const model = openAiChatModel({ provider: "openai", service: "OpenAI", baseUrl: "https://api.openai.com/v1", apiKey: "sk-test", model: "gpt-x", local: false, fetch });
    let streamed = "";
    const turn = await model.turn({
      system: "Tu es l'assistant.",
      messages: [
        { role: "user", content: "Combien ?" },
        { role: "assistant", content: "", toolCalls: [{ id: "c0", name: "search", arguments: { q: "x" } }] },
        { role: "tool", toolCallId: "c0", name: "search", content: "[]" },
      ],
      tools,
      signal: new AbortController().signal,
      onText: (d) => (streamed += d),
    });
    expect(calls[0].url).toBe("https://api.openai.com/v1/chat/completions");
    expect(calls[0].headers.authorization).toBe("Bearer sk-test");
    expect(calls[0].body).toMatchObject({
      model: "gpt-x",
      stream: true,
      tools: [{ type: "function", function: { name: "get_analytics", description: "Stats", parameters: tools[0].parameters } }],
      messages: [
        { role: "system", content: "Tu es l'assistant." },
        { role: "user", content: "Combien ?" },
        { role: "assistant", content: null, tool_calls: [{ id: "c0", type: "function", function: { name: "search", arguments: '{"q":"x"}' } }] },
        { role: "tool", tool_call_id: "c0", content: "[]" },
      ],
    });
    expect(streamed).toBe("Je regarde.");
    expect(turn).toMatchObject({ text: "Je regarde.", stop: "tool_use", toolCalls: [{ id: "call_1", name: "get_analytics", arguments: { segment: "ALL" } }] });
  });

  it("sends no key and no tools field when there are none (local servers)", async () => {
    const { fetch, calls } = fakeFetch([stream(['data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\n'])]);
    const model = openAiChatModel({ provider: "compatible", service: "LM Studio", baseUrl: "http://127.0.0.1:1234/v1", apiKey: null, model: "qwen", local: true, fetch });
    const turn = await model.turn({ system: "s", messages: [{ role: "user", content: "x" }], tools: [], signal: new AbortController().signal, onText: () => {} });
    expect(calls[0].headers.authorization).toBeUndefined();
    expect("tools" in calls[0].body).toBe(false);
    expect(turn.stop).toBe("end");
  });

  it("asks for a strict JSON schema, then falls back to JSON mode when the service does not know it", async () => {
    const { fetch, calls } = fakeFetch([json({ error: { message: "response_format json_schema not supported" } }, 400), json({ model: "m", choices: [{ message: { content: '```json\n{"ok": true}\n```' } }] })]);
    const result = await openAiGenerate({ provider: "compatible", service: "Groq", baseUrl: "https://api.groq.com/openai/v1", apiKey: "gsk_x", model: "m", local: false, fetch }, call);
    expect(calls[0].body.response_format).toMatchObject({ type: "json_schema", json_schema: { name: "capture_analysis", strict: true, schema: call.jsonSchema } });
    expect(calls[1].body.response_format).toEqual({ type: "json_object" });
    expect(String((calls[1].body.messages as { content: string }[])[0].content)).toContain("JSON Schema");
    expect(result.value).toEqual({ ok: true });
  });

  it("refuses web research and explains which assistants can do it", async () => {
    await expect(openAiGenerate({ provider: "openai", service: "OpenAI", baseUrl: "x", apiKey: "k", model: "m", local: false }, { ...call, webTools: true })).rejects.toThrow(/internet/);
  });

  it("lists models and picks a sensible default", async () => {
    const { fetch, calls } = fakeFetch([json({ data: [{ id: "gpt-4.1" }, { id: "gpt-5-mini" }, { id: "gpt-5" }, { id: "text-embedding-3-small" }, { id: "gpt-4o-audio-preview" }] })]);
    const ids = await listOpenAiModels({ baseUrl: "https://api.openai.com/v1", apiKey: "sk-x", service: "OpenAI", local: false, fetch });
    expect(calls[0].url).toBe("https://api.openai.com/v1/models");
    expect(openAiChatModels(ids)).toEqual(["gpt-4.1", "gpt-5", "gpt-5-mini"]);
    expect(pickOpenAiModel(openAiChatModels(ids))).toBe("gpt-5-mini");
    expect(pickOpenAiModel(["gpt-4.1", "gpt-4o"])).toBe("gpt-4.1");
    expect(pickOpenAiModel([])).toBe("gpt-4.1-mini");
  });

  it("turns HTTP failures into plain words, in the user's language", async () => {
    const t = await aiT("fr");
    expect(explainHttpError(t, "OpenAI", 401, '{"error":{"message":"Incorrect API key provided"}}').message).toMatch(/refuse la clé/);
    expect(explainHttpError(t, "OpenAI", 429, '{"error":{"code":"insufficient_quota","message":"You exceeded your current quota"}}').message).toMatch(/Plus de crédit/);
    expect(explainHttpError(t, "Mistral", 429, '{"message":"Rate limit exceeded"}').message).toMatch(/très sollicité/);
    expect(explainHttpError(t, "Ollama", 404, '{"error":"model \\"llama9\\" not found, try pulling it first"}', "llama9").message).toMatch(/« llama9 » n'est pas disponible/);
    expect(explainHttpError(t, "Ollama", 400, '{"error":"registry.ollama.ai/library/gemma:2b does not support tools"}').message).toBe(t("errors.http.toolsUnsupported"));
    expect(explainHttpError(t, "Groq", 503, "").message).toMatch(/souci de son côté/);
    const en = await aiT("en");
    expect(explainHttpError(en, "OpenAI", 401, "").message).toBe("OpenAI refuses the key: check that it's complete and still active, then paste it again in Settings → AI assistant.");
    expect(explainHttpError(en, "Groq", 418, '{"error":{"message":"teapot"}}').message).toBe("Groq refused the request (error 418): teapot");
  });
});

describe("Ollama", () => {
  it("lists the installed chat models with what they can do, tool-capable first, without embedding models", async () => {
    const { fetch } = fakeFetch([
      json({ models: [{ name: "gemma3:4b", size: 3e9 }, { name: "qwen3.5:9b", size: 6.6e9, details: { parameter_size: "9.7B" } }, { name: "bge-m3:latest", size: 1e9 }] }),
      json({ capabilities: ["completion", "vision"], model_info: { "gemma3.context_length": 131072 } }),
      json({ capabilities: ["completion", "tools", "thinking"], model_info: { "qwen35.context_length": 262144 } }),
      json({ capabilities: ["embedding"] }),
    ]);
    const models = await listOllamaModels("http://127.0.0.1:11434", fetch);
    expect(models.map((m) => [m.name, m.tools])).toEqual([
      ["qwen3.5:9b", true],
      ["gemma3:4b", false],
    ]);
    expect(models[0]).toMatchObject({ parameterSize: "9.7B", thinking: true, contextLength: 262144 });
    expect(pickOllamaModel(models)).toBe("qwen3.5:9b");
  });

  it("chats through /api/chat with tools, a fixed context window and no thinking pass", async () => {
    const { fetch, calls } = fakeFetch([
      stream(
        [
          '{"message":{"role":"assistant","content":""}, "done":false}\n',
          '{"message":{"role":"assistant","content":"","tool_calls":[{"function":{"name":"get_analytics","arguments":{"segment":"ALL"}}}]},"done":false}\n',
          '{"message":{"role":"assistant","content":""},"done":true,"done_reason":"stop"}\n',
        ],
        "application/x-ndjson",
      ),
    ]);
    const info = { name: "qwen3.5:9b", size: null, parameterSize: null, family: null, capabilities: ["completion", "tools", "thinking"], tools: true, thinking: true, contextLength: 262144 };
    const model = ollamaChatModel({ baseUrl: "http://127.0.0.1:11434", model: "qwen3.5:9b", fetch }, info);
    const turn = await model.turn({
      system: "s",
      messages: [
        { role: "user", content: "Combien ?" },
        { role: "assistant", content: "", toolCalls: [{ id: "a", name: "search", arguments: { q: "x" } }] },
        { role: "tool", toolCallId: "a", name: "search", content: "[]" },
      ],
      tools,
      signal: new AbortController().signal,
      onText: () => {},
    });
    expect(calls[0].url).toBe("http://127.0.0.1:11434/api/chat");
    expect(calls[0].body).toMatchObject({
      model: "qwen3.5:9b",
      stream: true,
      think: false,
      options: { num_ctx: 32768 },
      tools: [{ type: "function", function: { name: "get_analytics" } }],
      messages: [
        { role: "system", content: "s" },
        { role: "user", content: "Combien ?" },
        { role: "assistant", content: "", tool_calls: [{ function: { name: "search", arguments: { q: "x" } } }] },
        { role: "tool", content: "[]", tool_name: "search" },
      ],
    });
    expect(turn).toMatchObject({ stop: "tool_use", toolCalls: [{ name: "get_analytics", arguments: { segment: "ALL" } }] });
  });

  it("says when the chosen model cannot use tools, before calling it", async () => {
    const { fetch, calls } = fakeFetch([json({})]);
    const info = { name: "gemma3:4b", size: null, parameterSize: null, family: null, capabilities: ["completion"], tools: false, thinking: false, contextLength: null };
    const model = ollamaChatModel({ baseUrl: "http://127.0.0.1:11434", model: "gemma3:4b", fetch }, info);
    await expect(model.turn({ system: "s", messages: [{ role: "user", content: "x" }], tools, signal: new AbortController().signal, onText: () => {} })).rejects.toThrow(/ne sait pas utiliser les outils/);
    expect(calls).toHaveLength(0);
  });

  it("asks for structured answers with the JSON schema as format", async () => {
    const { fetch, calls } = fakeFetch([json({ model: "qwen3.5:9b", message: { content: '{"ok":true}' } })]);
    const result = await ollamaGenerate({ baseUrl: "http://127.0.0.1:11434", model: "qwen3.5:9b", fetch }, call);
    expect(calls[0].body).toMatchObject({ model: "qwen3.5:9b", stream: false, format: call.jsonSchema, options: { temperature: 0 } });
    expect(result.value).toEqual({ ok: true });
  });

  it("explains that Ollama is not running", async () => {
    const failing = (async () => {
      throw new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED 127.0.0.1:11434") });
    }) as unknown as typeof fetch;
    await expect(listOllamaModels("http://127.0.0.1:11434", failing)).rejects.toThrow(/ne répond pas/);
  });
});

describe("Claude with a key (Anthropic Messages API)", () => {
  const sse = (events: [string, unknown][]) => stream(events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  const message = { id: "msg_1", type: "message", role: "assistant", model: "claude-sonnet-5-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } };

  it("streams with the Career OS tools, Anthropic's web tools, a cached system prompt and the refusal fallback", async () => {
    const { fetch, calls } = fakeFetch([
      sse([
        ["message_start", { type: "message_start", message }],
        ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
        ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Je regarde." } }],
        ["content_block_stop", { type: "content_block_stop", index: 0 }],
        ["content_block_start", { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "toolu_1", name: "get_analytics", input: {} } }],
        ["content_block_delta", { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"segment":"ALL"}' } }],
        ["content_block_stop", { type: "content_block_stop", index: 1 }],
        ["message_delta", { type: "message_delta", delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 12 } }],
        ["message_stop", { type: "message_stop" }],
      ]),
    ]);
    const model = anthropicChatModel({ apiKey: "sk-ant-test", model: "sonnet", fetch });
    let streamed = "";
    const turn = await model.turn({ system: "Tu es l'assistant.", messages: [{ role: "user", content: "Combien ?" }], tools, signal: new AbortController().signal, onText: (d) => (streamed += d) });
    const req = calls[0];
    expect(req.url).toContain("/v1/messages");
    expect(req.headers["x-api-key"]).toBe("sk-ant-test");
    expect(req.headers["anthropic-beta"]).toContain("server-side-fallback-2026-07-01");
    expect(req.body).toMatchObject({
      model: "claude-sonnet-5-5",
      stream: true,
      fallbacks: "default",
      system: [{ type: "text", text: "Tu es l'assistant.", cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: "Combien ?" }],
      output_config: { effort: "medium" },
    });
    const sent = req.body.tools as { name: string; type?: string; input_schema?: unknown }[];
    expect(sent.map((t) => t.type ?? t.name)).toEqual(["get_analytics", "web_search_20260209", "web_fetch_20260209"]);
    expect(sent[0].input_schema).toEqual(tools[0].parameters);
    expect(streamed).toBe("Je regarde.");
    expect(turn).toMatchObject({ stop: "tool_use", model: "claude-sonnet-5-5", toolCalls: [{ id: "toolu_1", name: "get_analytics", arguments: { segment: "ALL" } }] });
    expect(Array.isArray(turn.raw)).toBe(true);
  });

  it("sends tool results back together in one user message, and the assistant's blocks unchanged", () => {
    const raw = [{ type: "text", text: "Je regarde." }, { type: "tool_use", id: "t1", name: "a", input: {} }, { type: "tool_use", id: "t2", name: "b", input: {} }];
    expect(
      toAnthropicMessages([
        { role: "assistant", content: "Bonjour" },
        { role: "user", content: "Q" },
        { role: "assistant", content: "Je regarde.", raw },
        { role: "tool", toolCallId: "t1", name: "a", content: "1" },
        { role: "tool", toolCallId: "t2", name: "b", content: "Error: x", isError: true },
      ]),
    ).toEqual([
      { role: "user", content: "Q" },
      { role: "assistant", content: raw },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "t1", content: "1" },
          { type: "tool_result", tool_use_id: "t2", content: "Error: x", is_error: true },
        ],
      },
    ]);
  });

  it("explains a refused key in plain French", async () => {
    const { fetch } = fakeFetch([json({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }, 401)]);
    const model = anthropicChatModel({ apiKey: "sk-ant-bad", model: "sonnet", fetch });
    await expect(model.turn({ system: "s", messages: [{ role: "user", content: "x" }], tools: [], signal: new AbortController().signal, onText: () => {} })).rejects.toThrow(/refuse ta clé/);
  });
});
