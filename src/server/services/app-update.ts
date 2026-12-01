/**
 * Updates of the Microsoft Store version from inside the app.
 *
 * Only the launcher (CareerOS.exe) can talk to the Store: it carries the package identity. So Career OS asks it:
 *  - `CareerOS.exe --check-update`: is a newer version published? (Windows.Services.Store, nothing is installed);
 *  - `CareerOS.exe --update`: its own window downloads and installs the update through the Store, then Windows starts
 *    Career OS again. The app stops itself first, so the database closes cleanly before the update replaces it.
 * Elsewhere (Docker, the install command, development) there is no launcher and nothing is offered.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AppError } from "@/server/context";
import { runCommand } from "@/server/ai/runtime";
import { storageConfig } from "@/server/storage";

/** Microsoft asks for one check every 30 minutes at most and ten a day: the app checks every 6 hours. */
export const CHECK_EVERY_MS = 6 * 60 * 60_000;
/** After a failed check (offline, Store busy), wait an hour. */
export const RETRY_AFTER_MS = 60 * 60_000;

export interface AppUpdateCheck {
  /** This install can update itself (Microsoft Store version on Windows). */
  supported: boolean;
  /** A newer version is published on the Store. */
  available: boolean;
  checkedAt: string | null;
}

export interface UpdateCache {
  /** Installed package version the check was made for (a new version makes it stale). */
  version: string | null;
  checkedAt: string;
  available: boolean;
  error: string | null;
}

/** CareerOS.exe of the Store package, or null when this install is not the Store version. */
export function storeLauncher(): string | null {
  const forced = process.env.CAREER_OS_LAUNCHER?.trim(); // tests
  if (forced) return fs.existsSync(forced) ? forced : null;
  if (process.env.CAREER_OS_DISTRIBUTION?.trim() !== "store" || process.platform !== "win32") return null;
  // The package: CareerOS.exe, node\node.exe (this process), app.zip…
  const exe = path.join(path.dirname(path.dirname(process.execPath)), "CareerOS.exe");
  return fs.existsSync(exe) ? exe : null;
}

/** « …\WindowsApps\TaskForceProject.CareerOS_0.1.14.0_x64__9bkwj5xgjqyyy\node\node.exe » → « 0.1.14.0 ». */
export function packageVersionFromPath(file: string): string | null {
  return file.match(/[\\/][^\\/]+_(\d+\.\d+\.\d+\.\d+)_[^\\/]*__[^\\/]+[\\/]/)?.[1] ?? null;
}

/** Output of `CareerOS.exe --check-update`: one JSON line. */
export function parseUpdateCheck(stdout: string): { ok: boolean; updates: number; error: string | null } {
  const line = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .reverse()
    .find((l) => l.startsWith("{"));
  if (!line) return { ok: false, updates: 0, error: stdout.trim().slice(0, 200) || "no answer" };
  try {
    const body = JSON.parse(line) as { ok?: unknown; updates?: unknown; error?: unknown };
    if (body.ok !== true) return { ok: false, updates: 0, error: typeof body.error === "string" ? body.error : "check failed" };
    return { ok: true, updates: typeof body.updates === "number" ? body.updates : 0, error: null };
  } catch {
    return { ok: false, updates: 0, error: "unreadable answer" };
  }
}

/** Whether the saved answer can be reused instead of asking the Store again. */
export function cacheIsFresh(cache: UpdateCache | null, version: string | null, now = Date.now()): boolean {
  if (!cache || cache.version !== version) return false;
  const age = now - Date.parse(cache.checkedAt);
  if (!Number.isFinite(age) || age < 0) return false;
  return age < (cache.error ? RETRY_AFTER_MS : CHECK_EVERY_MS);
}

const cacheFile = () => path.join(storageConfig.dataDir, "store-update.json");

function readCache(): UpdateCache | null {
  try {
    return JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ cacheFile(), "utf8")) as UpdateCache;
  } catch {
    return null;
  }
}

function writeCache(value: UpdateCache) {
  try {
    fs.mkdirSync(path.dirname(cacheFile()), { recursive: true });
    fs.writeFileSync(/*turbopackIgnore: true*/ cacheFile(), JSON.stringify(value, null, 2));
  } catch {
    // Read-only data folder: the next page load asks again (still within Microsoft's limits thanks to the 30 s delay).
  }
}

const pending = globalThis as unknown as { __careerOsUpdateCheck?: Promise<AppUpdateCheck> };

/** Asks the Store whether a newer version is published (answer kept 6 hours, per installed version). */
export async function checkAppUpdate(): Promise<AppUpdateCheck> {
  const exe = storeLauncher();
  if (!exe) return { supported: false, available: false, checkedAt: null };
  const version = packageVersionFromPath(exe);
  const cached = readCache();
  if (cacheIsFresh(cached, version)) return { supported: true, available: Boolean(cached?.available && !cached.error), checkedAt: cached?.checkedAt ?? null };
  if (pending.__careerOsUpdateCheck) return pending.__careerOsUpdateCheck;
  const run = (async () => {
    const result = await runCommand(exe, ["--check-update"], { timeoutMs: 60_000 });
    const parsed = parseUpdateCheck(result.stdout);
    const value: UpdateCache = { version, checkedAt: new Date().toISOString(), available: parsed.ok && parsed.updates > 0, error: parsed.ok ? null : parsed.error ?? `exit ${result.code}` };
    writeCache(value);
    return { supported: true, available: value.available, checkedAt: value.checkedAt };
  })();
  pending.__careerOsUpdateCheck = run;
  try {
    return await run;
  } finally {
    delete pending.__careerOsUpdateCheck;
  }
}

/**
 * Opens the launcher's update window, then stops this app (the database closes cleanly: scripts/start-local.mjs stops
 * it when the server exits). The window downloads and installs the update, and Windows starts Career OS again; if
 * there is nothing to install or something fails, the window starts Career OS again itself.
 */
export function startAppUpdate(locale: string, options: { stopApp?: boolean } = {}): { started: true } {
  const exe = storeLauncher();
  if (!exe) throw new AppError("UNAVAILABLE", "Updates from the app are only available in the Microsoft Store version.");
  const child = spawn(/*turbopackIgnore: true*/ exe, ["--update", `--lang=${locale === "en" ? "en" : "fr"}`], { cwd: os.homedir(), detached: true, stdio: "ignore" });
  child.on("error", () => {});
  child.unref();
  // The saved answer would offer the update again after the restart if the install did not go through: ask again.
  try {
    fs.rmSync(/*turbopackIgnore: true*/ cacheFile(), { force: true });
  } catch {
    // ignore
  }
  if (options.stopApp !== false) {
    // Time to answer the page, then stop.
    setTimeout(() => process.exit(0), 1500).unref();
  }
  return { started: true };
}
