import { describe, expect, it, vi } from "vitest";
import { AppError } from "@/server/context";
import { runAgent, type AgentTool } from "@/server/chat/agent";
import type { AgentMessage, ChatModel, ModelTurn } from "@/server/ai/providers/types";
import { serverT } from "@/server/i18n";

vi.mock("@/server/i18n", async (importOriginal) => (await import("./helpers/locale")).frenchByDefault(importOriginal));

/** A model that plays a script: each call returns the next turn (and records what it was sent). */
function scripted(turns: (ModelTurn | Error)[], options: Partial<ChatModel> = {}) {
  const seen: AgentMessage[][] = [];
  let i = 0;
  const model: ChatModel = {
    provider: "ollama",
    model: "test-model",
    local: false,
    serverWebTools: false,
    async turn({ messages, onText }) {
      seen.push(JSON.parse(JSON.stringify(messages)));
      const next = turns[Math.min(i++, turns.length - 1)];
      if (next instanceof Error) throw next;
      if (next.text) for (let k = 0; k < next.text.length; k += 5) onText(next.text.slice(k, k + 5));
      return next;
    },
    ...options,
  };
  return { model, seen, calls: () => i };
}

const turn = (t: Partial<ModelTurn>): ModelTurn => ({ text: "", toolCalls: [], stop: "end", model: "test-model", ...t });

function tool(name: string, run: AgentTool["run"]): AgentTool {
  return { name, description: name, parameters: { type: "object", properties: {} }, run };
}

describe("in-app agent loop", () => {
  it("calls a tool, gives the result back, then streams the final answer", async () => {
    const ran: unknown[] = [];
    const { model, seen } = scripted([
      turn({ text: "Je regarde.", toolCalls: [{ id: "c1", name: "get_analytics", arguments: { segment: "ALL" } }], stop: "tool_use" }),
      turn({ text: "Tu as **3 candidatures** en cours." }),
    ]);
    const events: { type: string; delta?: string; name?: string }[] = [];
    const result = await runAgent({
      model,
      system: "sys",
      history: [{ role: "user", content: "Combien de candidatures en cours ?" }],
      tools: [tool("get_analytics", async (args) => (ran.push(args), { text: '{"active":3}', isError: false }))],
      onEvent: (e) => events.push(e as never),
    });
    expect(ran).toEqual([{ segment: "ALL" }]);
    expect(result.stopped).toBe("done");
    expect(result.text).toBe("Je regarde.\n\nTu as **3 candidatures** en cours.");
    expect(events.filter((e) => e.type === "tool").map((e) => e.name)).toEqual(["get_analytics"]);
    expect(events.filter((e) => e.type === "text").map((e) => e.delta).join("")).toBe(result.text);
    // Second call: the assistant's tool request and the tool result are in the conversation.
    expect(seen[1].slice(-2)).toEqual([
      { role: "assistant", content: "Je regarde.", toolCalls: [{ id: "c1", name: "get_analytics", arguments: { segment: "ALL" } }] },
      { role: "tool", toolCallId: "c1", name: "get_analytics", content: '{"active":3}', isError: false },
    ]);
  });

  it("stops after the step limit and says so", async () => {
    const { model, calls } = scripted([turn({ toolCalls: [{ id: "x", name: "search", arguments: { q: "a" } }], stop: "tool_use" })]);
    let runs = 0;
    const result = await runAgent({ model, system: "", history: [{ role: "user", content: "boucle" }], tools: [tool("search", async () => (runs++, { text: "[]", isError: false }))], onEvent: () => {}, maxSteps: 3 });
    expect(result.stopped).toBe("max_steps");
    expect(runs).toBe(3);
    expect(calls()).toBe(4);
    expect(result.text).toContain((await serverT("server.chat", "fr"))("agent.maxSteps"));
  });

  it("reports unknown tools, invalid arguments and tool errors to the model instead of failing", async () => {
    const { model, seen } = scripted([
      turn({
        toolCalls: [
          { id: "a", name: "send_email", arguments: {} },
          { id: "b", name: "set_status", arguments: "{not json" },
          { id: "c", name: "set_status", arguments: { id: "x" } },
        ],
        stop: "tool_use",
      }),
      turn({ text: "Désolé." }),
    ]);
    await runAgent({
      model,
      system: "",
      history: [{ role: "user", content: "go" }],
      tools: [tool("set_status", async () => Promise.reject(new Error("boom")))],
      onEvent: () => {},
    });
    const results = seen[1].filter((m) => m.role === "tool") as Extract<AgentMessage, { role: "tool" }>[];
    expect(results.map((r) => [r.toolCallId, r.isError])).toEqual([
      ["a", true],
      ["b", true],
      ["c", true],
    ]);
    expect(results[0].content).toMatch(/Unknown tool/);
    expect(results[1].content).toMatch(/not valid JSON/);
    expect(results[2].content).toMatch(/boom/);
  });

  it("cuts long tool results", async () => {
    const { model, seen } = scripted([turn({ toolCalls: [{ id: "a", name: "list_opportunities", arguments: {} }], stop: "tool_use" }), turn({ text: "ok" })]);
    await runAgent({ model, system: "", history: [{ role: "user", content: "liste" }], tools: [tool("list_opportunities", async () => ({ text: "x".repeat(5000), isError: false }))], onEvent: () => {}, maxToolResultChars: 1000 });
    const result = seen[1].find((m) => m.role === "tool") as { content: string };
    expect(result.content.length).toBeLessThan(1200);
    expect(result.content).toMatch(/résultat coupé/);
  });

  it("passes plain-French model errors through, and refuses to go on after a refusal", async () => {
    const { model } = scripted([new AppError("UNAVAILABLE", "OpenAI refuse la clé : vérifie-la.")]);
    await expect(runAgent({ model, system: "", history: [{ role: "user", content: "x" }], tools: [], onEvent: () => {} })).rejects.toThrow("OpenAI refuse la clé");
    const refused = scripted([turn({ stop: "refusal" })]);
    await expect(runAgent({ model: refused.model, system: "", history: [{ role: "user", content: "x" }], tools: [], onEvent: () => {} })).rejects.toThrow(/refusé/);
  });

  it("stops at the deadline with a clear message", async () => {
    const slow: ChatModel = {
      provider: "ollama",
      model: "slow",
      local: true,
      serverWebTools: false,
      turn: ({ signal }) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")))),
    };
    await expect(runAgent({ model: slow, system: "", history: [{ role: "user", content: "x" }], tools: [], onEvent: () => {}, timeoutMs: 50 })).rejects.toThrow(/trop de temps/);
  });

  it("keeps going after a paused server-side tool turn (Anthropic web search), in a new paragraph", async () => {
    const { model, calls } = scripted([turn({ text: "Je cherche…", stop: "pause", serverTools: [{ name: "WebSearch", input: { query: "VIE Bruxelles" } }] }), turn({ text: "Voilà." })]);
    const names: string[] = [];
    const result = await runAgent({ model, system: "", history: [{ role: "user", content: "cherche" }], tools: [], onEvent: (e) => e.type === "tool" && names.push(e.name) });
    expect(calls()).toBe(2);
    expect(names).toEqual(["WebSearch"]);
    expect(result.text).toBe("Je cherche…\n\nVoilà.");
  });
});
