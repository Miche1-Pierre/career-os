/** Where Career OS runs (Docker or this computer) and small helpers to start programs installed on it. */
import { spawn } from "node:child_process";
import fs from "node:fs";

export const env = (key: string) => process.env[key]?.trim() || "";

export const inDocker = () => {
  try {
    return fs.existsSync("/.dockerenv");
  } catch {
    return false;
  }
};

/**
 * Variables of a Claude Code session the app itself may have been started from (a developer running `npm run dev` in
 * Claude Code): they would make the app's own Claude Code runs reuse that session's settings (bare mode, no login).
 */
export const PARENT_SESSION_ENV: Record<string, undefined> = {
  CLAUDECODE: undefined,
  CLAUDE_CODE_SIMPLE: undefined,
  CLAUDE_CODE_ENTRYPOINT: undefined,
  CLAUDE_CODE_SESSION_ID: undefined,
  CLAUDE_CODE_CHILD_SESSION: undefined,
  CLAUDE_CODE_HOST_SESSION_ID: undefined,
  CLAUDE_CODE_MESSAGING_SOCKET: undefined,
  CLAUDE_CODE_MESSAGING_TOKEN: undefined,
  CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH: undefined,
  CLAUDE_AGENT_SDK_VERSION: undefined,
  CLAUDE_AGENT_SDK_MCP_NO_PREFIX: undefined,
};

export interface CommandResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Runs a program without a shell and collects its output (null code: it could not start or timed out). */
export function runCommand(command: string, args: string[], options: { timeoutMs?: number; env?: Record<string, string | undefined>; input?: string } = {}): Promise<CommandResult> {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(/*turbopackIgnore: true*/ command, args, { windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...PARENT_SESSION_ENV, ...options.env } });
    } catch {
      resolve({ code: null, stdout: "", stderr: "" });
      return;
    }
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let settled = false;
    const done = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout: Buffer.concat(out).toString("utf8").trim(), stderr: Buffer.concat(err).toString("utf8").trim() });
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      done(null);
    }, options.timeoutMs ?? 15_000);
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => err.push(d));
    child.on("error", () => done(null));
    child.on("close", (code) => done(code));
    child.stdin.on("error", () => {});
    child.stdin.end(options.input ?? "");
  });
}

/**
 * Opens a visible window that runs a command line (Windows: a console; macOS: Terminal). Used for the sign-in and the
 * installation of Claude Code / Codex, whose own screens ask the user for consent. Returns false when not possible.
 */
export function openConsoleWindow(title: string, commandLine: string, doneMessage: string): boolean {
  if (inDocker()) return false;
  try {
    if (process.platform === "win32") {
      // /s: cmd keeps the inner quotes of the command line (program paths with spaces).
      const child = spawn("cmd.exe", ["/d", "/c", `start "${title}" cmd.exe /d /s /k "${commandLine} && (echo. & echo ${doneMessage})"`], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
        windowsVerbatimArguments: true,
      });
      child.unref();
      return true;
    }
    if (process.platform === "darwin") {
      const script = `tell application "Terminal" to do script "${commandLine.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
      const child = spawn("osascript", ["-e", script, "-e", 'tell application "Terminal" to activate'], { detached: true, stdio: "ignore" });
      child.unref();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/** Quotes a program path for a Windows command line (cmd.exe) or a shell. */
export function quoteArg(value: string) {
  if (!/[\s"&|<>^()]/.test(value)) return value;
  return process.platform === "win32" ? `"${value.replace(/"/g, '""')}"` : `'${value.replace(/'/g, "'\\''")}'`;
}
