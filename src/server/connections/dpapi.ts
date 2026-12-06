/**
 * Encryption of the connections' secrets with Windows DPAPI (current user): only this Windows account, on this
 * computer, can read them back. Node.js has no DPAPI binding, so a Windows PowerShell child process calls
 * System.Security.Cryptography.ProtectedData (AES-256 under the user's DPAPI master key), started through the app's
 * worker-thread runner (`runCommand`) so the app never waits on it. The data goes through stdin, never the command
 * line; the script itself holds nothing secret.
 *
 * Elsewhere (macOS, Linux, Docker) or when PowerShell cannot run, `secretsProtection()` says « none »: the secrets file
 * stays readable by its owner only (store.ts).
 */
import path from "node:path";
import { inDocker, runCommand } from "@/server/ai/runtime";

/** Ties the encrypted data to Career OS: another program of the same user needs this value too. */
const ENTROPY = "career-os/connections-secrets/v1"; // i18n-ignore: not shown

// i18n-ignore-start: PowerShell script
const SCRIPT = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Security
$text = [Console]::In.ReadToEnd().Trim()
$entropy = [Text.Encoding]::UTF8.GetBytes('${ENTROPY}')
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
try {
  $bytes = [Convert]::FromBase64String($text.Substring(2))
  if ($text.StartsWith('P:')) { $out = [Security.Cryptography.ProtectedData]::Protect($bytes, $entropy, $scope) }
  else { $out = [Security.Cryptography.ProtectedData]::Unprotect($bytes, $entropy, $scope) }
  [Console]::Out.Write('OK:' + [Convert]::ToBase64String($out))
} catch [Security.Cryptography.CryptographicException] {
  [Console]::Out.Write('ERR:crypto')
  exit 3
}
`;
// i18n-ignore-end

const ENCODED = Buffer.from(SCRIPT, "utf16le").toString("base64");

/** The data could not be decrypted with this Windows account (another computer or user, or damaged data). */
export class DpapiDecryptError extends Error {
  constructor() {
    super("These secrets were encrypted by another Windows account or computer");
    this.name = "DpapiDecryptError";
  }
}

/** PowerShell could not run or did not answer: nothing is known about the data. */
export class DpapiUnavailableError extends Error {
  constructor(detail: string) {
    super(`Windows data protection is not available (${detail})`);
    this.name = "DpapiUnavailableError";
  }
}

/** Whether the secrets are encrypted here: « dpapi » on Windows (outside Docker), « none » elsewhere. */
export function secretsProtection(): "dpapi" | "none" {
  const forced = process.env.CAREER_OS_SECRETS_PROTECTION?.trim().toLowerCase();
  if (forced === "none") return "none";
  if (forced === "dpapi") return "dpapi";
  return process.platform === "win32" && !inDocker() ? "dpapi" : "none";
}

function powershell() {
  // The system copy (never one found on the PATH); also reachable from the Microsoft Store package.
  return path.join(process.env.SystemRoot || process.env.windir || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

async function call(mode: "P" | "U", data: Buffer): Promise<Buffer> {
  const result = await runCommand(powershell(), ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", ENCODED], {
    input: `${mode}:${data.toString("base64")}`,
    timeoutMs: 30_000,
  });
  const out = result.stdout.trim();
  if (result.code === 0 && out.startsWith("OK:")) return Buffer.from(out.slice(3), "base64");
  if (result.code === 3 && out.startsWith("ERR:crypto")) {
    if (mode === "U") throw new DpapiDecryptError();
    throw new DpapiUnavailableError("encryption refused");
  }
  throw new DpapiUnavailableError(result.code === null ? "did not start or timed out" : `exit code ${result.code}`);
}

export const dpapiProtect = (data: Buffer) => call("P", data);
export const dpapiUnprotect = (data: Buffer) => call("U", data);
