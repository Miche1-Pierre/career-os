#!/usr/bin/env node
/**
 * Starts Career OS without Docker: the local database (when CAREER_OS_DB_DIR is set in .env), the migrations,
 * then the app. Ctrl+C or closing the window stops the app and closes the database cleanly.
 *
 *   npm run build:local     once, and after each update
 *   npm run local           production server (fast)
 *   npm run local -- --dev  development server (hot reload)
 *   --open                  open the browser once the app answers (or right away if it already runs)
 *   --idle-exit             stop once no Career OS page has been open for a while (app without a window of its own)
 *
 * The Windows install (install.ps1) ships a prebuilt, self-contained server (server.js at the root): it is used
 * when present, with no build step and no node_modules to install.
 *
 * CAREER_OS_HOME (Microsoft Store install, whose app folder is read-only): the user's files, %USERPROFILE%\CareerOS
 * by default. The settings live in <home>\data\app\settings.env, written at the first launch, instead of a `.env` next
 * to the app. Its database lives on this computer, in %USERPROFILE%\.careeros\db (CAREER_OS_LOCAL_DIR), see app-home.mjs.
 *
 * CAREER_OS_DATA_DIR (install command, in its `.env`): the folder of the user's files, which DOCUMENTS_ROOT,
 * APP_DATA_DIR and BACKUPS_DIR are in.
 *
 * CAREER_OS_PREVIOUS_HOME (given by the Store launcher; written by the install command): where the user's files lived
 * before (Documents\CareerOS, OneDrive included). They are moved once to the home, Career OS closed and the lock held
 * (moveHome); until that went through, the old folder stays in use.
 *
 * CAREER_OS_DB_PREVIOUS_DIR (install command; <old home>\data\db for the Store): where the database lived before. It is
 * moved once to CAREER_OS_DB_DIR, Career OS closed, before the database opens.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { startLocalDb } from "./local-db.mjs";
import { acquireLock, ensureFreePorts, localDir, lockFile, moveDatabase, moveHome, moveStateFile, parseEnv, prepareHome, processAlive, readLock, settingsFile, writeLock } from "./app-home.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const home = process.env.CAREER_OS_HOME?.trim() ? path.resolve(process.env.CAREER_OS_HOME) : null;
if (!home) {
  try {
    process.loadEnvFile(path.join(root, ".env"));
  } catch {
    // No .env: defaults below.
  }
}
const envDir = (name) => (process.env[name]?.trim() ? path.resolve(process.env[name]) : null);
// The folder of the user's files, and the one they lived in before (moved once, below).
const filesHome = home ?? envDir("CAREER_OS_DATA_DIR");
const previousHome = filesHome ? envDir("CAREER_OS_PREVIOUS_HOME") : null;
// Store install: the address of a running Career OS, as its settings say (only the instance holding the lock writes
// them, see below), in the new folder or, before the move, in the old one.
const homeUrl = () => {
  for (const dir of [home, previousHome]) {
    if (!dir) continue;
    try {
      const url = parseEnv(fs.readFileSync(settingsFile(dir), "utf8")).APP_URL;
      if (url) return url;
    } catch {
      // no settings there
    }
  }
  return null;
};

const dev = process.argv.includes("--dev");
const open = process.argv.includes("--open");
const idleExit = process.argv.includes("--idle-exit");
// Started again by Windows after a Microsoft Store update (packaging/windows/StoreUpdate.cs): the page that asked for
// the update reloads by itself, so the browser opens only if no Career OS page comes back.
const afterUpdate = process.argv.includes("--after-update");
const startedAt = Date.now();
let port = process.env.APP_PORT || "3000";
let host = process.env.APP_BIND || "127.0.0.1";
let url = (home ? homeUrl() : process.env.APP_URL) || `http://localhost:${port}`;
const log = (m) => console.log(`[career-os] ${m}`);
process.title = idleExit ? "Career OS" : "Career OS (fermer cette fenêtre arrête l'application)";

// node:http rather than fetch: on Windows, exiting right after a fetch can abort Node.js
// ("Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)"), which a second launch does when the app already runs.
function healthy() {
  return new Promise((resolve) => {
    const req = http.get(`${url.replace(/\/$/, "")}/api/health`, { agent: false, timeout: 2000 }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode === 200));
      res.on("error", () => resolve(false));
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(false));
  });
}

function openBrowser() {
  if (process.env.CAREER_OS_NO_BROWSER) return; // automated tests
  const [cmd, args] =
    process.platform === "win32" ? ["cmd.exe", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try {
    spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true }).unref();
  } catch {
    log(`ouvre ${url} dans ton navigateur`);
  }
}

// Double-click on the shortcut while Career OS already runs: just show it. (Store install never launched yet: no
// address of its own, so another Career OS on the default port must not be taken for it.)
if (open && (!home || homeUrl()) && (await healthy())) {
  openBrowser();
  process.exit(0);
}

// Where the local database lives, and where it lived before (moved once, below).
const local = home ? localDir() : null;
let dbDir = home ? path.join(local, "db") : envDir("CAREER_OS_DB_DIR");
const previousDbDir = home ? path.join(previousHome ?? home, "data", "db") : envDir("CAREER_OS_DB_PREVIOUS_DIR");

// One process owns the database folder, whichever install starts it (the Store app and the install command use the
// same one). A second launch while the first one is still starting waits for it and shows it. Only the lock holder
// moves the database and the user's files, writes the settings and checks the ports, so two launches never race.
let lockPath = null;
process.on("exit", () => {
  if (lockPath) fs.rmSync(lockPath, { force: true });
});
/** Another launch owns the database: show it once it answers (at the address its lock gives), then leave. */
async function showRunning(lock) {
  log("Career OS démarre déjà : ouverture dès qu'il répond");
  // Three minutes, not counting the time the other launch spends moving the user's files (a big library, OneDrive
  // downloading files kept online only), up to an hour.
  for (let waited = 0, total = 0; waited < 180 && total < 3600; total++) {
    const owner = lock ? readLock(lock) : null;
    url = owner?.url || (home && homeUrl()) || url; // the holder may have moved to another port
    if (await healthy()) {
      if (open) openBrowser();
      process.exit(0);
    }
    await new Promise((r) => setTimeout(r, 1000));
    if (!(owner?.moving && processAlive(owner.pid))) waited++;
  }
  console.error("[career-os] une autre ouverture de Career OS ne répond pas : ferme-la ou redémarre l'ordinateur.");
  process.exit(1);
}
if (dbDir) {
  if (home) {
    // Store versions up to 0.1.7 kept their lock in <home>\data\app (Documents): one may still run on the old database.
    for (const dir of new Set([previousHome, home].filter(Boolean))) {
      const legacy = path.join(dir, "data", "app", "career-os.lock");
      const owner = readLock(legacy);
      const running = Boolean(owner?.pid && owner.pid !== process.pid && processAlive(owner.pid));
      if (running && fs.existsSync(previousDbDir)) await showRunning(null);
      if (owner && !running) fs.rmSync(legacy, { force: true });
    }
  }
  const lock = lockFile(dbDir);
  const taken = acquireLock(lock);
  if (!taken.held) await showRunning(lock);
  lockPath = lock;
}

// Older installs kept the database in Documents, which OneDrive & co. sync: move it, once, to this computer.
if (lockPath && (previousDbDir || previousHome)) writeLock(lockPath, { pid: process.pid, moving: true });
let dbStillInOldHome = false;
if (dbDir && previousDbDir) {
  const moved = moveDatabase({ from: previousDbDir, to: dbDir });
  if (moved.status === "moved") log(`base déplacée sur cet ordinateur : ${previousDbDir} → ${moved.dir}${moved.detail ? ` (${moved.detail})` : ""}`);
  else if (moved.status === "kept-both") log(moved.detail);
  else if (moved.status === "failed") log(`la base n'a pas pu être déplacée (${moved.detail}) : elle reste dans ${moved.dir} cette fois, nouvel essai au prochain lancement`);
  dbStillInOldHome = moved.status === "failed";
  dbDir = moved.dir;
  process.env.CAREER_OS_DB_DIR = dbDir;
}

// Then the user's files: versions up to 0.1 kept them in Documents\CareerOS, which OneDrive often syncs. Moved once to
// the home (%USERPROFILE%\CareerOS); until that went through, the old folder stays in use.
let activeHome = filesHome;
if (filesHome && previousHome) {
  if (!lockPath) log(`tes fichiers sont encore dans ${previousHome} : sans base locale, Career OS ne les déplace pas lui-même`);
  else if (dbStillInOldHome) {
    activeHome = previousHome; // the database first: the files follow at the launch that moves it
    log(`tes fichiers restent dans ${previousHome} cette fois : la base doit d'abord en sortir`);
  } else {
    let moved;
    try {
      moved = moveHome({ from: previousHome, to: filesHome, state: moveStateFile(path.dirname(lockPath)) });
    } catch (error) {
      moved = { home: previousHome, status: "failed", detail: error instanceof Error ? error.message : String(error) };
    }
    const left = moved.left?.length ? ` ; ${moved.left.length} ancien(s) fichier(s) pas encore retiré(s) de ${previousHome}` : "";
    if (moved.status === "moved") {
      const cloud = moved.cloudOnly ? `, dont ${moved.cloudOnly} téléchargé(s) depuis OneDrive` : "";
      log(`tes fichiers sont maintenant dans ${moved.home} : ${moved.files} fichier(s) copié(s) et vérifié(s)${cloud}, ancien dossier ${previousHome}${left}${moved.detail ? ` (${moved.detail})` : ""}`);
    } else if (moved.status === "conflict") {
      log(`tes fichiers restent dans ${previousHome} : ${moved.detail}. Rien n'a été supprimé ni remplacé ; voir « Career OS - déplacement en attente.txt » dans ${filesHome}`);
    } else if (moved.status === "failed") {
      log(`tes fichiers n'ont pas pu être déplacés (${moved.detail}) : ils restent dans ${previousHome} cette fois, nouvel essai au prochain lancement`);
    } else if (left) log(left.slice(3));
    activeHome = moved.home;
  }
}
if (home) {
  const values = await ensureFreePorts(activeHome, (await prepareHome(activeHome, local)).values, local);
  Object.assign(process.env, values);
  port = values.APP_PORT;
  host = values.APP_BIND;
  url = values.APP_URL;
} else if (activeHome && filesHome && activeHome !== filesHome) {
  // Install command, files not moved yet: its settings already name the new folders, this run uses the old ones.
  for (const name of ["DOCUMENTS_ROOT", "DOCUMENTS_DIR", "APP_DATA_DIR", "BACKUPS_DIR"]) {
    const value = envDir(name);
    const rel = value ? path.relative(filesHome, value) : null;
    if (value && rel !== null && !rel.startsWith("..") && !path.isAbsolute(rel)) process.env[name] = path.join(activeHome, rel).replace(/\\/g, "/");
  }
}
if (lockPath) writeLock(lockPath, { pid: process.pid, url });

let db = null;
if (dbDir) {
  const dir = dbDir;
  const dbPort = Number(process.env.DB_PORT || 5433);
  try {
    db = await startLocalDb({ dir, port: dbPort });
    log(`base locale prête (127.0.0.1:${dbPort}, ${dir})`);
  } catch (error) {
    console.error(`[career-os] ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}

const stopDb = async () => {
  if (db) await db.stop();
  db = null;
};

// Migrations and first-run defaults (bundled script after build:local, TypeScript source otherwise). Never run
// them synchronously: the local database lives in this process and must keep answering meanwhile.
const run = (args) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, args, { stdio: "inherit", env: process.env, windowsHide: true });
    child.on("exit", (code) => resolve(code ?? 1));
    child.on("error", () => resolve(1));
  });
const bundled = path.join(root, "dist", "migrate.mjs");
const migrateCode = await run(fs.existsSync(bundled) ? [bundled] : [path.join(root, "node_modules", "tsx", "dist", "cli.mjs"), "src/server/db/migrate.ts"]);
if (migrateCode !== 0) {
  await stopDb();
  console.error("[career-os] les migrations ont échoué, l'application n'est pas lancée.");
  process.exit(1);
}

// Prebuilt self-contained server (Windows install) or a regular build (`npm run build:local`).
const standalone = path.join(root, "server.js");
const prebuilt = !dev && fs.existsSync(standalone);
if (!dev && !prebuilt && !fs.existsSync(path.join(root, ".next", "BUILD_ID"))) {
  await stopDb();
  console.error("[career-os] l'application n'est pas construite : lance d'abord « npm run build:local ».");
  process.exit(1);
}

// --idle-exit: each open Career OS page touches this file every minute (/api/health?beat=1).
const beatFile = idleExit ? path.join(path.resolve(process.env.APP_DATA_DIR || path.join(root, "data")), ".heartbeat") : null;
if (beatFile) {
  fs.mkdirSync(path.dirname(beatFile), { recursive: true });
  process.env.CAREER_OS_HEARTBEAT_FILE = beatFile;
}

const next = prebuilt
  ? spawn(process.execPath, [standalone], { stdio: "inherit", env: { ...process.env, NODE_ENV: "production", PORT: port, HOSTNAME: host }, windowsHide: true })
  : spawn(process.execPath, [path.join(root, "node_modules", "next", "dist", "bin", "next"), dev ? "dev" : "start", "-p", port, "-H", host], { stdio: "inherit", env: process.env, windowsHide: true });
log(`Career OS démarre sur ${url}`);

/** A Career OS page checked in (/api/health?beat=1) since this launch, within `ms`. */
async function pageCameBack(ms) {
  for (const until = Date.now() + ms; Date.now() < until; ) {
    try {
      if (beatFile && fs.statSync(beatFile).mtimeMs > startedAt) return true;
    } catch {
      // no page yet
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

if (open) {
  void (async () => {
    for (let i = 0; i < 120; i++) {
      if (await healthy()) {
        if (afterUpdate && beatFile && (await pageCameBack(20_000))) return log("mise à jour terminée : la page ouverte s'est rechargée");
        return openBrowser();
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    log(`Career OS ne répond pas encore : ouvre ${url} dans ton navigateur.`);
  })();
}

let quitting = false;
const quit = async (code = 0) => {
  if (quitting) return;
  quitting = true;
  if (next.exitCode === null) next.kill();
  await stopDb();
  log("arrêté, base fermée proprement");
  process.exit(code);
};
next.on("exit", (code) => void quit(code ?? 0));

// No page open for IDLE_MINUTES (tab or browser closed): stop, the database closes cleanly. A long pause between two
// checks means the computer slept: the pages get a fresh delay to check in again.
if (beatFile) {
  const idleMs = Number(process.env.CAREER_OS_IDLE_MINUTES || 10) * 60_000;
  let graceFrom = Date.now();
  let lastTick = Date.now();
  setInterval(() => {
    const now = Date.now();
    if (now - lastTick > 90_000) graceFrom = now;
    lastTick = now;
    let beat = 0;
    try {
      beat = fs.statSync(beatFile).mtimeMs;
    } catch {
      // no page yet
    }
    if (now - Math.max(beat, graceFrom) > idleMs) {
      log("plus aucune page Career OS ouverte : arrêt");
      void quit(0);
    }
  }, 30_000).unref();
}
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) process.on(sig, () => void quit(0));
