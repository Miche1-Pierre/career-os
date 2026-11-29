/**
 * One-click installation of the programs that run a subscription assistant: Claude Code (Anthropic) and Codex
 * (OpenAI). On Windows a window opens with Windows' own package manager (winget), which shows the publisher's terms and
 * asks for consent before installing; Career OS never installs anything silently. Elsewhere (Docker, macOS, Linux)
 * the user gets the publisher's install page.
 */
import { spawnSync } from "node:child_process";
import { inDocker, openConsoleWindow } from "./runtime";
import { aiT } from "./text";

export type InstallableCli = "claude-code" | "codex";

export const CLAUDE_CODE_SETUP_URL = "https://code.claude.com/docs/en/setup";
export const CODEX_SETUP_URL = "https://github.com/openai/codex#installing-and-running-codex-cli";
export const WINGET_ID = "Anthropic.ClaudeCode";

const CLI = {
  "claude-code": { wingetId: "Anthropic.ClaudeCode", name: "Claude Code", url: CLAUDE_CODE_SETUP_URL },
  // Published to winget by OpenAI's release workflow (see github.com/openai/codex releases).
  codex: { wingetId: "OpenAI.Codex", name: "Codex", url: CODEX_SETUP_URL },
} as const;

export const cliSetupUrl = (cli: InstallableCli) => CLI[cli].url;

/** Windows, outside Docker: the app can open the install window. */
export function cliInstallOffered(): boolean {
  return process.platform === "win32" && !inDocker();
}

/** Kept for the Microsoft Store wording (the Store version does not ship Claude Code). */
export function claudeInstallOffered(): boolean {
  return cliInstallOffered();
}

function wingetAvailable(): boolean {
  try {
    return spawnSync("where.exe", ["winget"], { windowsHide: true, stdio: "ignore" }).status === 0;
  } catch {
    return false;
  }
}

/** Opens the install window; false when winget is missing (the caller then shows the publisher's install page). */
export async function startCliInstall(cli: InstallableCli): Promise<boolean> {
  if (!cliInstallOffered() || !wingetAvailable()) return false;
  const { wingetId, name } = CLI[cli];
  const t = await aiT();
  return openConsoleWindow(t("window.install", { name }), `winget install --id ${wingetId} --exact --source winget`, t("window.installDone", { name }));
}

export function startClaudeCodeInstall(): Promise<boolean> {
  return startCliInstall("claude-code");
}
