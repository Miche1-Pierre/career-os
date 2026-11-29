import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { providerStatus } from "@/server/ai";
import { connectCompatible, testProvider } from "@/server/ai/connect";
import { getClaudeUsage } from "@/server/ai/usage";
import { aiOutputLanguage } from "@/server/ai/text";
import { writeConnection } from "@/server/ai/connection";
import { summarizeTool } from "@/server/chat/chat";
import { serverT } from "@/server/i18n";
import { DEFAULT_SETTINGS } from "@/lib/settings-schema";
import { setTestLocale } from "./helpers/locale";

vi.mock("@/server/i18n", async (importOriginal) => (await import("./helpers/locale")).frenchByDefault(importOriginal));

const saved = { ...process.env };
beforeEach(() => {
  process.env.APP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "career-os-ai-lang-"));
  for (const k of ["AI_PROVIDER", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "OPENAI_BASE_URL", "OPENAI_MODEL", "OLLAMA_HOST", "AI_MODEL"]) delete process.env[k];
});
afterEach(() => {
  process.env = { ...saved };
  setTestLocale("fr");
});

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

describe("the assistant speaks the user's language", () => {
  it("states of the assistants, in French and in English", async () => {
    expect(await providerStatus("none")).toMatchObject({ label: "Aucun assistant", detail: "Aucun assistant n'est connecté." });
    expect(await providerStatus("anthropic")).toMatchObject({ detail: "Aucune clé Claude n'est enregistrée." });
    setTestLocale("en");
    expect(await providerStatus("none")).toMatchObject({ label: "No assistant", detail: "No assistant is connected.", setup: "Choose an assistant in Settings → AI assistant. Everything else in Career OS works without one." });
    expect(await providerStatus("anthropic")).toMatchObject({ available: false, detail: "No Claude key is saved.", setup: "Paste your Claude key (it starts with “sk-ant-”)." });
    expect(await providerStatus("compatible")).toMatchObject({ label: "Compatible service", detail: "No service is set up." });
  });

  it("errors and the « Tester » result in English", async () => {
    setTestLocale("en");
    const models = (async () => json({ data: [{ id: "mistral-small-latest" }] })) as unknown as typeof fetch;
    await expect(connectCompatible({ name: "Mistral", baseUrl: "https://api.mistral.ai/v1", apiKey: "mk-1234567890", model: "gpt-9" }, { fetch: models })).rejects.toThrow("This service doesn't offer the model “gpt-9”. Choose one from the list.");
    await expect(connectCompatible({ name: "Mistral", baseUrl: "   ", model: "x" }, { fetch: models })).rejects.toThrow(/This address isn't valid/);
    expect(await testProvider("anthropic")).toEqual({ ok: false, message: "No Claude key is saved. Paste your Claude key (it starts with “sk-ant-”)." });
  });

  it("the quota reason follows the language", async () => {
    writeConnection({ provider: "openai" });
    expect((await getClaudeUsage()) as { reason: string }).toMatchObject({ available: false, reason: "Le suivi de consommation n'existe que pour l'abonnement Claude." });
    setTestLocale("en");
    expect((await getClaudeUsage()) as { reason: string }).toMatchObject({ reason: "Usage tracking only exists for the Claude subscription." });
  });

  it("tool lines of the chat are written in the user's language", async () => {
    const fr = await serverT("server.chat", "fr");
    const en = await serverT("server.chat", "en");
    expect(summarizeTool("mcp__career-os__search", { query: "Zefir" }, fr)).toEqual({ name: "search", summary: "Recherche dans Career OS · Zefir" });
    expect(summarizeTool("mcp__career-os__search", { query: "Zefir" }, en)).toEqual({ name: "search", summary: "Searching Career OS · Zefir" });
    expect(summarizeTool("list_inbox", {}, en).summary).toBe("Reading “To sort”");
    expect(summarizeTool("some_new_tool", {}, en).summary).toBe("some new tool");
  });

  it("answers in the interface language until the person picks one, then in the assistant setting", async () => {
    setTestLocale("en");
    const base = { general: DEFAULT_SETTINGS.general, ai: DEFAULT_SETTINGS.ai };
    expect(await aiOutputLanguage(base)).toBe("en");
    expect(await aiOutputLanguage({ ...base, general: { ...base.general, language: "fr" } })).toBe("fr");
    expect(await aiOutputLanguage({ general: { ...base.general, language: "fr" }, ai: { ...base.ai, outputLanguage: "en" } })).toBe("en");
    expect(await aiOutputLanguage({ ...base, ai: { ...base.ai, outputLanguage: "auto" } })).toBe("auto");
  });
});
