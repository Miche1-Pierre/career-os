import os from "node:os";
import { describe, expect, it, vi } from "vitest";
import { programCwd, runCommand, windowsConsoleCommand } from "@/server/ai/runtime";
import { parseClaudeVersion } from "@/server/ai/providers/claude-code";
import { ollamaVersion } from "@/server/ai/providers/ollama";

const node = process.execPath;

describe("Programs started by the app", () => {
  it("runs a program in a worker thread and collects its output, in the user's home", async () => {
    const result = await runCommand(node, ["-e", "process.stdout.write(process.cwd()); process.stderr.write('warn')"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(os.homedir());
    expect(result.stderr).toBe("warn");
    expect(programCwd()).toBe(os.homedir());
  });

  it("passes the input and the variables, without those of a parent Claude Code session", async () => {
    vi.stubEnv("CLAUDECODE", "1");
    try {
      const script = "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.stringify({s,extra:process.env.CAREER_OS_TEST,parent:process.env.CLAUDECODE??null})))";
      const result = await runCommand(node, ["-e", script], { input: "hello", env: { CAREER_OS_TEST: "yes" } });
      expect(JSON.parse(result.stdout)).toEqual({ s: "hello", extra: "yes", parent: null });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("gives a null code when the program is missing or too slow", async () => {
    expect((await runCommand("career-os-missing-program-xyz", ["--version"])).code).toBeNull();
    const started = Date.now();
    const slow = await runCommand(node, ["-e", "setTimeout(() => {}, 10000)"], { timeoutMs: 300 });
    expect(slow.code).toBeNull();
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("keeps answering while several programs run", async () => {
    const results = await Promise.all([1, 2, 3].map((n) => runCommand(node, ["-e", `console.log(${n})`])));
    expect(results.map((r) => r.stdout)).toEqual(["1", "2", "3"]);
  });

  it("opens the sign-in console in the user's home (the Store package's folder made Claude Code fail to start)", () => {
    const line = windowsConsoleCommand("Sign in to Claude", "claude.exe auth login", "Done.", "C:\\Users\\Camille Martin");
    expect(line).toBe('start "Sign in to Claude" /D "C:\\Users\\Camille Martin" cmd.exe /d /s /k "claude.exe auth login && (echo. & echo Done.)"');
  });
});

describe("Assistant checks", () => {
  it("reads Claude Code's version", () => {
    expect(parseClaudeVersion(0, "2.1.312 (Claude Code)\n")).toBe("2.1.312");
    expect(parseClaudeVersion(1, "2.1.312 (Claude Code)")).toBeNull();
    expect(parseClaudeVersion(null, "")).toBeNull();
  });

  it("tries Ollama once more after a timeout (a busy app is not a missing Ollama)", async () => {
    const timeout = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    const doFetch = vi.fn().mockRejectedValueOnce(timeout).mockResolvedValueOnce(new Response(JSON.stringify({ version: "0.40.19" })));
    expect(await ollamaVersion("http://127.0.0.1:11434", doFetch)).toBe("0.40.19");
    expect(doFetch).toHaveBeenCalledTimes(2);
  });

  it("does not insist when Ollama is not running", async () => {
    const refused = Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    const doFetch = vi.fn().mockRejectedValue(refused);
    expect(await ollamaVersion("http://127.0.0.1:11434", doFetch)).toBeNull();
    expect(doFetch).toHaveBeenCalledTimes(1);
  });
});
