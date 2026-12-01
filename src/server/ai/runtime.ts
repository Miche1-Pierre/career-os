/** Where Career OS runs (Docker or this computer) and small helpers to start programs installed on it. */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { Worker } from "node:worker_threads";

export const env = (key: string) => process.env[key]?.trim() || "";

/**
 * Folder the programs started by the app run in: the user's home, which exists for every process. The app's own folder
 * does not: in the Microsoft Store version it lives in the package's private storage, and Windows refuses to start a
 * program outside the package from there (Â« The current directory is invalid Â»).
 */
export const programCwd = () => os.homedir();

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

export interface RunOptions {
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
  input?: string;
}

interface CommandJob {
  id: number;
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  input: string;
  timeoutMs: number;
}

/** The environment of a started program: this process' one, without the variables of a parent Claude Code session. */
function childEnv(extra?: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const merged: Record<string, string | undefined> = { ...process.env, ...PARENT_SESSION_ENV, ...extra };
  return Object.fromEntries(Object.entries(merged).filter((entry): entry is [string, string] => entry[1] !== undefined)) as NodeJS.ProcessEnv;
}

/**
 * Runs in a worker thread. Starting a program is synchronous in Node.js, and on Windows it can take seconds (about 3 s
 * for Claude Code, a 300 MB program): on the main thread that froze the whole app, and the other checks running at the
 * same time (Ollama's) gave up waiting.
 */
const RUNNER_SOURCE = `
const { parentPort } = require("node:worker_threads");
const { spawn } = require("node:child_process");
parentPort.on("message", (job) => {
  const out = [];
  const err = [];
  let settled = false;
  let timer = null;
  const done = (code) => {
    if (settled) return;
    settled = true;
    if (timer) clearTimeout(timer);
    parentPort.postMessage({ id: job.id, code, stdout: Buffer.concat(out).toString("utf8").trim(), stderr: Buffer.concat(err).toString("utf8").trim() });
  };
  let child;
  try {
    child = spawn(job.command, job.args, { cwd: job.cwd, env: job.env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  } catch {
    done(null);
    return;
  }
  timer = setTimeout(() => {
    try { child.kill("SIGKILL"); } catch {}
    done(null);
  }, job.timeoutMs);
  child.stdout.on("data", (d) => out.push(d));
  child.stderr.on("data", (d) => err.push(d));
  child.on("error", () => done(null));
  child.on("close", (code) => done(code));
  child.stdin.on("error", () => {});
  child.stdin.end(job.input);
});
`;

interface CommandRunner {
  worker: Worker;
  jobs: Map<number, (result: CommandResult) => void>;
  next: number;
}

const runnerSlot = globalThis as unknown as { __careerOsCommandRunner?: CommandRunner | null };

function commandRunner(): CommandRunner | null {
  if (runnerSlot.__careerOsCommandRunner) return runnerSlot.__careerOsCommandRunner;
  let worker: Worker;
  try {
    worker = new Worker(/*turbopackIgnore: true*/ RUNNER_SOURCE, { eval: true });
  } catch {
    return null;
  }
  const runner: CommandRunner = { worker, jobs: new Map(), next: 0 };
  // Does not keep the app alive (it stops on its own 10 minutes after the last tab is closed).
  worker.unref();
  worker.on("message", (result: CommandResult & { id: number }) => {
    const resolve = runner.jobs.get(result.id);
    runner.jobs.delete(result.id);
    resolve?.({ code: result.code, stdout: result.stdout, stderr: result.stderr });
  });
  const stop = () => {
    if (runnerSlot.__careerOsCommandRunner === runner) runnerSlot.__careerOsCommandRunner = null;
    for (const resolve of runner.jobs.values()) resolve({ code: null, stdout: "", stderr: "" });
    runner.jobs.clear();
  };
  worker.on("error", stop);
  worker.on("exit", stop);
  runnerSlot.__careerOsCommandRunner = runner;
  return runner;
}

/**
 * Runs a program without a shell and collects its output (null code: it could not start or timed out). The program
 * starts in a worker thread, so a slow start never freezes the app.
 */
export function runCommand(command: string, args: string[], options: RunOptions = {}): Promise<CommandResult> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const runner = commandRunner();
  if (!runner) return runCommandHere(command, args, options);
  return new Promise((resolve) => {
    const id = ++runner.next;
    // Last resort if the worker itself stops answering.
    const guard = setTimeout(() => {
      runner.jobs.delete(id);
      resolve({ code: null, stdout: "", stderr: "" });
    }, timeoutMs + 10_000);
    guard.unref();
    runner.jobs.set(id, (result) => {
      clearTimeout(guard);
      resolve(result);
    });
    const job: CommandJob = { id, command, args, cwd: programCwd(), env: childEnv(options.env), input: options.input ?? "", timeoutMs };
    try {
      runner.worker.postMessage(job);
    } catch {
      runner.jobs.delete(id);
      clearTimeout(guard);
      resolve(runCommandHere(command, args, options));
    }
  });
}

/** Same as runCommand, on this thread: only when a worker thread cannot be started. */
function runCommandHere(command: string, args: string[], options: RunOptions = {}): Promise<CommandResult> {
  return new Promise((resolve) => {
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(/*turbopackIgnore: true*/ command, args, { cwd: programCwd(), windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env: childEnv(options.env) });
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
      const home = programCwd();
      const child = spawn("cmd.exe", ["/d", "/c", windowsConsoleCommand(title, commandLine, doneMessage, home)], {
        cwd: home,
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

/**
 * The `start` line that opens the console. /D: the console starts in the user's home (see programCwd); without it, the
 * Store version's console opened in the package's private folder and could not start Claude Code. /s: cmd keeps the
 * inner quotes of the command line (program paths with spaces).
 */
export function windowsConsoleCommand(title: string, commandLine: string, doneMessage: string, cwd: string) {
  return `start "${title}" /D "${cwd}" cmd.exe /d /s /k "${commandLine} && (echo. & echo ${doneMessage})"`;
}

/** Quotes a program path for a Windows command line (cmd.exe) or a shell. */
export function quoteArg(value: string) {
  if (!/[\s"&|<>^()]/.test(value)) return value;
  return process.platform === "win32" ? `"${value.replace(/"/g, '""')}"` : `'${value.replace(/'/g, "'\\''")}'`;
}
