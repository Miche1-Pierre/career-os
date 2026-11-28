import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/server/db/schema";
import { startChat } from "@/server/chat/chat";
import { seedDemoData } from "@/server/services/demo";
import { USER } from "@/server/context";
import type { AgentMessage, ChatEngine, ChatModel, ModelTurn } from "@/server/ai/providers/types";
import { createTestDb, useTempStorage } from "./helpers/db";

// The model of the in-app agent loop is scripted; the Career OS tools are the real ones, on a test database.
let engine: ChatEngine;
vi.mock("@/server/ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/ai")>()),
  chatEngine: async () => ({ status: { provider: "ollama", label: "Ollama", available: true, mode: "local", model: "m", detail: "", setup: null }, engine }),
}));

const claudeRuns: { sessionId: string | null; prompt: string }[] = [];
vi.mock("../bridge/claude-runner.mjs", () => ({
  streamClaude: (options: { sessionId?: string | null; prompt: string }, onEvent: (event: Record<string, unknown>) => void) => {
    claudeRuns.push({ sessionId: options.sessionId ?? null, prompt: options.prompt });
    onEvent({ type: "session", sessionId: "claude-2" });
    onEvent({ type: "done", text: "Suite avec Claude.", sessionId: "claude-2", model: "sonnet", costUsd: 0, durationMs: 1 });
    return { done: Promise.resolve(), cancel: () => {} };
  },
}));

function scripted(turns: ModelTurn[]) {
  const seen: AgentMessage[][] = [];
  let i = 0;
  const model: ChatModel = {
    provider: "ollama",
    model: "qwen-test",
    local: true,
    serverWebTools: false,
    async turn({ messages, tools, onText }) {
      seen.push(JSON.parse(JSON.stringify(messages)));
      expect(tools.map((t) => t.name)).toContain("search");
      expect(tools.map((t) => t.name)).toContain("read_web_page");
      const next = turns[Math.min(i++, turns.length - 1)];
      if (next.text) onText(next.text);
      return next;
    },
  };
  return { model, seen };
}

const saved = { ...process.env };
afterAll(() => {
  process.env = { ...saved };
});

async function chat(body: Record<string, unknown>) {
  const stream = await startChat(body, "http://localhost:3000");
  return (await new Response(stream).text())
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { type: string; [k: string]: unknown });
}

describe("chat with an assistant reached over an API (agent loop)", () => {
  beforeEach(() => {
    useTempStorage();
    claudeRuns.length = 0;
  });

  it("uses the Career OS tools, streams the answer and keeps the conversation", async () => {
    const { db } = await createTestDb();
    await seedDemoData(USER);
    const { model, seen } = scripted([
      { text: "", toolCalls: [{ id: "c1", name: "search", arguments: { query: "Zefir" } }], stop: "tool_use", model: "qwen-test" },
      { text: "Zefir est en **entretien technique**.", toolCalls: [], stop: "end", model: "qwen-test" },
    ]);
    engine = { kind: "agent", model };
    const events = await chat({ message: "Où en est Zefir ?" });
    expect(events.map((e) => e.type)).toEqual(["thread", "tool", "text", "done"]);
    expect(events[1]).toMatchObject({ name: "search", summary: "Recherche dans Career OS · Zefir" });
    expect(events.at(-1)).toMatchObject({ text: "Zefir est en **entretien technique**.", model: "qwen-test", wrote: false });
    const toolResult = seen[1].find((m) => m.role === "tool") as { content: string; isError: boolean };
    expect(toolResult.isError).toBe(false);
    expect(toolResult.content).toContain("Zefir");

    const threadId = String(events[0].threadId);
    const stored = await db.select().from(s.chatMessages).where(eq(s.chatMessages.threadId, threadId)).orderBy(s.chatMessages.createdAt);
    expect(stored.map((m) => [m.role, m.content])).toEqual([
      ["user", "Où en est Zefir ?"],
      ["assistant", "Zefir est en **entretien technique**."],
    ]);
    expect(stored[1].tools).toEqual([{ name: "search", summary: "Recherche dans Career OS · Zefir" }]);

    // Next message: the model gets the conversation so far.
    const next = scripted([{ text: "Mardi.", toolCalls: [], stop: "end", model: "qwen-test" }]);
    engine = { kind: "agent", model: next.model };
    await chat({ threadId, message: "C'est quand ?" });
    expect(next.seen[0].map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(next.seen[0][1]).toMatchObject({ content: "Zefir est en **entretien technique**." });
  });

  it("shows a plain error and keeps it in the conversation when the model fails", async () => {
    const { db } = await createTestDb();
    engine = {
      kind: "agent",
      model: { provider: "ollama", model: "m", local: true, serverWebTools: false, turn: async () => Promise.reject(new Error("Ollama ne répond pas sur cet ordinateur : lance-le.")) },
    };
    const events = await chat({ message: "Bonjour" });
    expect(events.at(-1)).toEqual({ type: "error", message: "Ollama ne répond pas sur cet ordinateur : lance-le." });
    const [msg] = await db.select().from(s.chatMessages).where(eq(s.chatMessages.role, "assistant"));
    expect(msg.error).toMatch(/Ollama ne répond pas/);
  });

  it("gives Claude Code the conversation so far when another assistant answered in between", async () => {
    const { db } = await createTestDb();
    const [thread] = await db.insert(s.chatThreads).values({ title: "Relance", sessionId: "claude-1" }).returning();
    const agent = scripted([{ text: "Brouillon prêt.", toolCalls: [], stop: "end", model: "m" }]);
    engine = { kind: "agent", model: agent.model };
    await chat({ threadId: thread.id, message: "Rédige la relance" });
    // The Claude session no longer has the whole conversation.
    expect((await db.select().from(s.chatThreads).where(eq(s.chatThreads.id, thread.id)))[0].sessionId).toBeNull();

    engine = { kind: "claude-cli" };
    process.env.CLAUDE_CODE_MODE = "cli";
    const events = await chat({ threadId: thread.id, message: "Plus court" });
    expect(events.at(-1)).toMatchObject({ type: "done", text: "Suite avec Claude." });
    expect(claudeRuns).toHaveLength(1);
    expect(claudeRuns[0].sessionId).toBeNull();
    expect(claudeRuns[0].prompt).toContain("[Conversation précédente, pour le contexte]");
    expect(claudeRuns[0].prompt).toContain("Assistant : Brouillon prêt.");
    expect(claudeRuns[0].prompt.endsWith("Plus court")).toBe(true);
    expect((await db.select().from(s.chatThreads).where(eq(s.chatThreads.id, thread.id)))[0].sessionId).toBe("claude-2");
  });
});
