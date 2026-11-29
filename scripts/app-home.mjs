/**
 * Where an install keeps the user's data, and the settings of an install whose app folder is read-only (Microsoft
 * Store): they live with the user's data, in the home (%USERPROFILE%\CareerOS, see defaultHome), and the first launch
 * writes them, as the install command does for its `.env`.
 *
 *   <home>\documents\…        the library (CV, letters, diplomas…)
 *   <home>\data\app\          app files, the pasted Claude key, settings.env
 *   <home>\backups\           daily backups
 *   <local>\db\               the live database, on this computer only (%USERPROFILE%\.careeros, see localDir)
 *
 * Not in Documents, where versions up to 0.1 kept them (moveHome moves them out once): Documents is often synced
 * (OneDrive "Documents backup", the default on many Windows 11 PCs; iCloud, Dropbox…), which turns files into
 * online-only placeholders and copies everything to the cloud, and a database whose hundreds of small files are
 * rewritten while it runs can be damaged by it. Not under %LOCALAPPDATA% either: Windows redirects a Store app's writes
 * there into the package's private storage, deleted on uninstall.
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export const LIBRARY_FOLDERS = ["Academic", "Admin", "CV", "Certificates", "Contracts", "Cover Letters", "Other", "Portfolio", "Presentations", "Recommendations"];

/** Ports tried for a Store install: away from the usual development ports (3000, 5432/5433) so both can coexist. */
export const APP_PORTS = [3300, 3399];
export const DB_PORTS = [5500, 5599];

/**
 * The folder of this computer that holds the live database (and the lock that guards it): %USERPROFILE%\.careeros.
 * Outside Documents, which sync tools take; outside AppData, which a Store app cannot keep after uninstall.
 * CAREER_OS_LOCAL_DIR overrides it (tests).
 * @param {Record<string, string | undefined>} [env]
 */
export function localDir(env = process.env) {
  return path.resolve(env.CAREER_OS_LOCAL_DIR?.trim() || path.join(os.homedir(), ".careeros"));
}

/**
 * The folder of the user's files, for everyone: CareerOS in the user's own folder (Windows: %USERPROFILE%\CareerOS,
 * macOS: /Users/<name>/CareerOS, Linux: /home/<name>/CareerOS), never in Documents. CAREER_OS_HOME overrides it.
 * Same rule as the Microsoft Store launcher (packaging/windows/CareerOS.cs) and the install command (site/install.ps1).
 * @param {{ env?: Record<string, string | undefined>, platform?: NodeJS.Platform, homedir?: string }} [options]
 */
export function defaultHome({ env = process.env, platform = process.platform, homedir = os.homedir() } = {}) {
  const p = platform === "win32" ? path.win32 : path.posix;
  const override = env.CAREER_OS_HOME?.trim();
  return override ? p.resolve(override) : p.join(homedir, "CareerOS");
}

/**
 * Where versions up to 0.1 kept the user's files: CareerOS in the real Documents folder, wherever Windows puts it
 * (OneDrive\Documents when OneDrive backs it up). Windows: the launcher and the install command ask Windows for it
 * (known folder "Documents") and pass it as CAREER_OS_PREVIOUS_HOME; this function only joins the name.
 * @param {string | null | undefined} documents
 */
export const legacyHome = (documents) => (documents?.trim() ? path.join(documents.trim(), "CareerOS") : null);

/** @param {string} local */
const homeReadme = (local) => [
  "Career OS : tes données",
  "",
  "documents\\  tes CV, lettres, diplômes, contrats… rangés par type (Career OS y range aussi ce que tu ajoutes).",
  "data\\app\\   réglages et fichiers de l'application (dont ta clé Claude si tu l'as collée).",
  "backups\\    une sauvegarde complète automatique chaque jour (les 14 dernières).",
  "",
  "Ce dossier est sur ton ordinateur, hors de Documents : OneDrive ne le synchronise pas.",
  `Ta base (candidatures, entretiens, logements…) est dans ${path.join(local, "db")}, sur cet ordinateur seulement.`,
  "",
  `Désinstaller Career OS ne supprime ni ce dossier ni ${local}.`,
  "",
  "Changer d'ordinateur :",
  "1. Dans Career OS : Paramètres > Données et sauvegardes > Sauvegarder maintenant.",
  "2. Copie ce dossier CareerOS (clé USB, disque externe…) dans ton dossier personnel sur le nouvel ordinateur",
  "   (C:\\Users\\ton nom\\CareerOS).",
  "3. Installe Career OS sur le nouvel ordinateur, puis Paramètres > Données et sauvegardes > Restaurer la",
  "   sauvegarde la plus récente : tes candidatures, tes documents et tes conversations avec l'assistant reviennent.",
];

/** @param {string} home */
const localReadme = (home) => [
  "Career OS : ta base de données",
  "",
  "db\\  tes candidatures, entretiens, logements… Ne supprime pas ce dossier.",
  "dossier-careeros.txt  le dossier de tes fichiers, noté par Career OS.",
  "",
  "Elle reste sur cet ordinateur exprès, hors de Documents : OneDrive ou un autre outil de synchronisation pourrait",
  "l'abîmer pendant qu'elle tourne. Ne la déplace pas dans un dossier synchronisé.",
  `Tes documents et tes sauvegardes quotidiennes sont dans ${home} (voir son LISEZ-MOI.txt).`,
  "Désinstaller Career OS ne supprime pas ce dossier.",
];

/**
 * Notepad-friendly text file (BOM, Windows line endings), rewritten only when its text changed.
 * @param {string} file
 * @param {string[]} lines
 */
function writeText(file, lines) {
  const text = `﻿${lines.join("\r\n")}\r\n`;
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === text) return;
  fs.writeFileSync(file, text);
}

/** @param {string} home */
export const settingsFile = (home) => path.join(home, "data", "app", "settings.env");

/** @param {string} p */
const slash = (p) => p.replace(/\\/g, "/");

/**
 * Settings owned by the install (rewritten at each launch); anything else in the file is kept.
 * @param {{ home: string, local: string, appPort: number, dbPort: number }} options
 * @returns {Record<string, string>}
 */
export function homeSettings({ home, local, appPort, dbPort }) {
  return {
    APP_PORT: String(appPort),
    APP_BIND: "127.0.0.1",
    APP_URL: `http://localhost:${appPort}`,
    CAREER_OS_DB_DIR: slash(path.join(local, "db")),
    DB_PORT: String(dbPort),
    DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${dbPort}/postgres`,
    DATABASE_POOL_SIZE: "1",
    DOCUMENTS_DIR: slash(path.join(home, "documents")),
    DOCUMENTS_ROOT: slash(path.join(home, "documents")),
    APP_DATA_DIR: slash(path.join(home, "data", "app")),
    BACKUPS_DIR: slash(path.join(home, "backups")),
    AI_PROVIDER: "claude-code",
    CLAUDE_REQUIRES_KEY: "true",
    CAREER_OS_DISTRIBUTION: "store",
    NEXT_TELEMETRY_DISABLED: "1",
  };
}

/** Defaults the user may change in settings.env (kept when present). */
const USER_DEFAULTS = { AI_OUTPUT_LANGUAGE: "fr", TZ: "Europe/Paris" };

/**
 * @param {string} text
 * @returns {Record<string, string>}
 */
export function parseEnv(text) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const i = line.indexOf("=");
    if (i <= 0) continue;
    let value = line.slice(i + 1).trim();
    if (value.length >= 2 && value[0] === value.at(-1) && (value[0] === '"' || value[0] === "'")) value = value.slice(1, -1);
    out[line.slice(0, i).trim()] = value;
  }
  return out;
}

/** @param {Record<string, string>} values */
export function serializeEnv(values) {
  const lines = ["# Career OS : réglages (les ports et dossiers sont réécrits à chaque lancement)."];
  for (const [k, v] of Object.entries(values)) lines.push(`${k}=${v}`);
  return `${lines.join("\n")}\n`;
}

/**
 * Merges what the user set before, the user defaults and the settings the install owns.
 * @param {Record<string, string>} previous
 * @param {Record<string, string>} owned
 * @returns {Record<string, string>}
 */
export function mergeSettings(previous, owned) {
  return { ...USER_DEFAULTS, ...previous, ...owned };
}

/**
 * @param {number} port
 * @returns {Promise<boolean>}
 */
export function portFree(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(port, host, () => server.close(() => resolve(true)));
  });
}

/**
 * @param {number[]} range
 * @param {number[]} [skip]
 */
export async function findPort([from, to], skip = []) {
  for (let port = from; port <= to; port++) if (!skip.includes(port) && (await portFree(port))) return port;
  throw new Error(`aucun port libre entre ${from} et ${to}`);
}

/**
 * Folders and read-mes of the library (Documents) and of the database's folder (this computer); settings are read (or
 * created) and returned, not yet applied. The database folder itself is created when the database first opens.
 * @param {string} home
 * @param {string} [local]
 * @returns {Promise<{ file: string, values: Record<string, string> }>}
 */
export async function prepareHome(home, local = localDir()) {
  for (const f of LIBRARY_FOLDERS) fs.mkdirSync(path.join(home, "documents", f), { recursive: true });
  for (const d of [["data", "app"], ["backups"]]) fs.mkdirSync(path.join(home, ...d), { recursive: true });
  fs.mkdirSync(local, { recursive: true });
  writeText(path.join(home, "LISEZ-MOI.txt"), homeReadme(local));
  writeText(path.join(local, "LISEZ-MOI.txt"), localReadme(home));

  const file = settingsFile(home);
  const previous = fs.existsSync(file) ? parseEnv(fs.readFileSync(file, "utf8")) : {};
  const appPort = Number(previous.APP_PORT) || (await findPort(APP_PORTS));
  const dbPort = Number(previous.DB_PORT) || (await findPort(DB_PORTS, [appPort]));
  const values = mergeSettings(previous, homeSettings({ home, local, appPort, dbPort }));
  fs.writeFileSync(file, serializeEnv(values));
  return { file, values };
}

/**
 * Before starting (the app is not running): moves to free ports if another program took ours meanwhile.
 * @param {string} home
 * @param {Record<string, string>} values
 * @param {string} [local]
 * @returns {Promise<Record<string, string>>}
 */
export async function ensureFreePorts(home, values, local = localDir()) {
  let appPort = Number(values.APP_PORT);
  let dbPort = Number(values.DB_PORT);
  if (!(await portFree(appPort))) appPort = await findPort(APP_PORTS, [dbPort]);
  if (!(await portFree(dbPort))) dbPort = await findPort(DB_PORTS, [appPort]);
  if (appPort === Number(values.APP_PORT) && dbPort === Number(values.DB_PORT)) return values;
  const next = mergeSettings(values, homeSettings({ home, local, appPort, dbPort }));
  fs.writeFileSync(settingsFile(home), serializeEnv(next));
  return next;
}

/**
 * The lock that keeps a second launch (of this install or another one) from opening the database twice: next to the
 * database folder, so on this computer, never synced to another one. It holds the owner's process id, then its address
 * once known, then "moving" while it moves the user's files (a second launch then waits longer for it).
 * @param {string} dbDir
 */
export const lockFile = (dbDir) => path.join(path.dirname(path.resolve(dbDir)), "career-os.lock");

/**
 * @param {string} file
 * @returns {{ pid: number, url: string | null, moving: boolean } | null}
 */
export function readLock(file) {
  try {
    const [pid, url, state] = fs.readFileSync(file, "utf8").split(/\r?\n/);
    return { pid: Number(pid) || 0, url: url?.trim() || null, moving: state?.trim() === "moving" };
  } catch {
    return null;
  }
}

/**
 * @param {string} file
 * @param {{ pid: number, url?: string | null, moving?: boolean }} state
 */
export function writeLock(file, { pid, url = null, moving = false }) {
  fs.writeFileSync(file, `${pid}\n${url ?? ""}\n${moving ? "moving\n" : ""}`);
}

/** @param {number} pid */
export const processAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return /** @type {NodeJS.ErrnoException} */ (error)?.code === "EPERM";
  }
};

/**
 * Takes the lock, or names the launch that holds it. A lock left by a run that did not stop cleanly (its process is
 * gone) is taken over.
 * @param {string} file
 * @param {{ pid?: number, alive?: (pid: number) => boolean }} [options]
 * @returns {{ held: true } | { held: false, owner: { pid: number, url: string | null, moving: boolean } }}
 */
export function acquireLock(file, { pid = process.pid, alive = processAlive } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let attempt = 0; ; attempt++) {
    try {
      fs.writeFileSync(file, `${pid}\n`, { flag: "wx" });
      return { held: true };
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error)?.code !== "EEXIST" || attempt > 2) throw error;
      const owner = readLock(file);
      if (owner?.pid && owner.pid !== pid && alive(owner.pid)) return { held: false, owner };
      fs.rmSync(file, { force: true });
    }
  }
}

// ── Moving the database folder ───────────────────────────────────────────────────────────────────────────────────

/** @param {string} dir */
const isDatabase = (dir) => fs.existsSync(path.join(dir, "PG_VERSION"));

/** @param {string} p */
const comparable = (p) => {
  const resolved = path.resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
};

/**
 * Same folder, whatever the spelling (Windows ignores case) or the link that leads to it.
 * @param {string} a
 * @param {string} b
 */
function samePlace(a, b) {
  if (comparable(a) === comparable(b)) return true;
  try {
    const x = fs.statSync(a, { bigint: true });
    const y = fs.statSync(b, { bigint: true });
    return x.ino !== 0n && x.ino === y.ino && x.dev === y.dev;
  } catch {
    return false;
  }
}

/**
 * @param {string} inner
 * @param {string} outer
 */
const inside = (inner, outer) => comparable(inner).startsWith(comparable(outer) + path.sep);

/**
 * Everything in a folder, relative and sorted; folders end with "/" (empty ones matter: PostgreSQL needs them).
 * @param {string} dir
 * @returns {string[]}
 */
function listTree(dir) {
  /** @type {string[]} */
  const out = [];
  /** @param {string} rel */
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const item = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        out.push(`${item}/`);
        walk(item);
      } else out.push(item);
    }
  };
  walk("");
  return out.sort();
}

/**
 * SHA-256 of a file, read in chunks (a downloaded speech model can weigh hundreds of megabytes).
 * @param {string} file
 */
function digest(file) {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(file, "r");
  try {
    const chunk = Buffer.allocUnsafe(1 << 20);
    for (let n; (n = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0; ) hash.update(chunk.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

/**
 * null when both folders hold the same files with the same bytes, otherwise what differs.
 * @param {string} a
 * @param {string} b
 * @returns {string | null}
 */
function treeDifference(a, b) {
  const left = listTree(a);
  const right = listTree(b);
  if (left.join("\n") !== right.join("\n")) return `${left.length} éléments d'un côté, ${right.length} de l'autre`;
  for (const item of left) {
    if (item.endsWith("/")) continue;
    const x = path.join(a, item);
    const y = path.join(b, item);
    if (fs.statSync(x).size !== fs.statSync(y).size || digest(x) !== digest(y)) return `${item} diffère`;
  }
  return null;
}

/**
 * @param {string} from
 * @param {string} to
 */
function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const item of listTree(from)) {
    const target = path.join(to, item);
    if (item.endsWith("/")) fs.mkdirSync(target, { recursive: true });
    else fs.copyFileSync(path.join(from, item), target, fs.constants.COPYFILE_EXCL);
  }
}

/** @param {unknown} error */
const reason = (error) => (error instanceof Error ? error.message : String(error));

/**
 * @typedef {{ dir: string, status: "none" | "moved" | "kept-both" | "failed", detail?: string }} MoveResult
 * dir: the database folder to open now. status: nothing to move, moved (detail: the old folder could not be deleted
 * yet), two different databases found (the new one is used, the old one is left alone), or the move failed (detail;
 * the old folder is still used, and the move is tried again at the next launch).
 */

/**
 * Deletes the old folder of a move that went through; the note next to the new folder names it until then.
 * @param {string} src
 * @param {string} dst
 * @param {string} note
 * @returns {MoveResult}
 */
function dropOldFolder(src, dst, note) {
  try {
    fs.rmSync(src, { recursive: true, force: true, maxRetries: 5 });
    if (fs.existsSync(src)) throw new Error("des fichiers sont encore utilisés");
    fs.rmSync(note, { force: true });
    return { dir: dst, status: "moved" };
  } catch (error) {
    return { dir: dst, status: "moved", detail: `ancien dossier ${src} pas encore supprimé (${reason(error)}) : nouvel essai au prochain lancement` };
  }
}

/**
 * Moves the database folder to its new place, once (Career OS closed, the lock held). The copy is written next to the
 * new place, checked file by file (size and SHA-256), then renamed into place; only then is the old folder deleted.
 * If anything fails before that, nothing is deleted: the old folder stays in use and the move is tried again at the
 * next launch. Never replaces a database already at the new place.
 * @param {{ from: string, to: string }} paths
 * @returns {MoveResult}
 */
export function moveDatabase({ from, to }) {
  const src = path.resolve(from);
  const dst = path.resolve(to);
  if (samePlace(src, dst) || inside(src, dst) || inside(dst, src)) return { dir: dst, status: "none" };
  const note = `${dst}.ancien-emplacement.txt`;
  const staging = `${dst}.copie`;

  if (fs.existsSync(note)) {
    const named = fs.readFileSync(note, "utf8").trim();
    if (isDatabase(dst) && named && samePlace(named, src)) return dropOldFolder(src, dst, note);
    if (!isDatabase(dst)) fs.rmSync(note, { force: true }); // left by a move that did not go through
  }
  if (!isDatabase(src)) {
    try {
      if (fs.existsSync(src) && fs.readdirSync(src).length === 0) fs.rmdirSync(src); // empty folder of an older install
    } catch {
      // only tidying
    }
    return { dir: dst, status: "none" };
  }
  if (isDatabase(dst)) {
    // Same bytes: a move stopped right after the copy. Otherwise two real databases: never delete either.
    if (treeDifference(src, dst) === null) return dropOldFolder(src, dst, note);
    return { dir: dst, status: "kept-both", detail: `deux bases trouvées : Career OS utilise ${dst}, l'ancienne reste dans ${src}` };
  }

  try {
    fs.rmSync(staging, { recursive: true, force: true, maxRetries: 3 });
    if (fs.existsSync(dst)) {
      if (fs.readdirSync(dst).length > 0) throw new Error(`${dst} existe déjà et ne contient pas de base`);
      fs.rmdirSync(dst);
    }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    copyTree(src, staging);
    const difference = treeDifference(src, staging);
    if (difference) throw new Error(`copie différente de l'original (${difference})`);
    // The note first: once the copy is in place, a launch that stops before the old folder is gone finishes the job.
    fs.writeFileSync(note, `${src}\n`);
    fs.renameSync(staging, dst);
  } catch (error) {
    try {
      fs.rmSync(staging, { recursive: true, force: true, maxRetries: 3 });
      fs.rmSync(note, { force: true });
    } catch {
      // the next launch cleans up
    }
    return { dir: src, status: "failed", detail: reason(error) };
  }
  return dropOldFolder(src, dst, note);
}

// ── Moving the user's files out of Documents ─────────────────────────────────────────────────────────────────────

/** Left in the old folder once every file is at the new place, in place of its read-me: where the files went. */
const NOTE = "LISEZ-MOI.txt";
/**
 * In the new folder while a move is under way: what it copied so far (SHA-256, then the path), so that a move resumed
 * later recognizes its own copies. Removed once the move is complete.
 */
const JOURNAL = "data/app/deplacement-en-cours.txt";
/** In the new folder while some of its files stop the move (same name, another content). */
const PENDING = "Career OS - déplacement en attente.txt";
/** A copy being checked, next to its place. */
const TEMP = ".careeros-copie";
/** Written by Windows, macOS or a running Career OS, not by the user: not copied, removed with the old files. */
const SYSTEM_FILE = /^(desktop\.ini|thumbs\.db|\.ds_store)$/i;
const TRANSIENT = new Set(["data/app/.heartbeat", "data/app/career-os.lock", JOURNAL]);
/** Lock file of a document open in Word or Excel: left alone. */
const OFFICE_LOCK = /^~\$/;
/** The launcher already writes its log at the new place: the old one keeps its own name there. */
const RENAMED = new Map([["data/app/career-os.log", "data/app/career-os-avant-deplacement.log"]]);

/** @param {string} rel */
const key = (rel) => (process.platform === "win32" ? rel.toLowerCase() : rel);
/** @param {string} rel */
const shown = (rel) => (process.platform === "win32" ? rel.replace(/\//g, "\\") : rel);
/** @param {string} rel */
const targetOf = (rel) => RENAMED.get(key(rel)) ?? rel;

/**
 * What a home holds, relative to it ("/" separators): the files to move (with their size and date when listed), its
 * folders, the system's files, and links (to another place: never followed). The database folder (data/db) has its
 * own move; the read-me at the top is replaced by the note.
 * @param {string} src
 */
function homeContent(src) {
  /** @type {{ rel: string, target: string, size: number, mtimeMs: number }[]} */
  const files = [];
  /** @type {string[]} */
  const dirs = [];
  /** @type {string[]} */
  const junk = [];
  /** @type {string[]} */
  const links = [];
  /** @param {string} rel */
  const walk = (rel) => {
    for (const name of fs.readdirSync(path.join(src, rel)).sort()) {
      const item = rel ? `${rel}/${name}` : name;
      const k = key(item);
      if (k === "data/db" || (!rel && (k === key(NOTE) || k === key(PENDING)))) continue;
      // lstat rather than the listing's types: Windows lists OneDrive's online-only files as links, which they are not.
      const st = fs.lstatSync(path.join(src, item));
      if (st.isSymbolicLink()) links.push(item);
      else if (st.isDirectory()) {
        dirs.push(item);
        walk(item);
      } else if (SYSTEM_FILE.test(name) || TRANSIENT.has(k)) junk.push(item);
      else if (st.isFile() && !OFFICE_LOCK.test(name) && !name.endsWith(TEMP)) files.push({ rel: item, target: targetOf(item), size: st.size, mtimeMs: st.mtimeMs });
    }
  };
  walk("");
  return { files, dirs, junk, links };
}

/**
 * A folder Career OS made (its read-me, its app files or its backups), not one of the user's own that happens to be
 * called CareerOS.
 * @param {string} src
 */
function isCareerOsHome(src) {
  try {
    if (fs.statSync(path.join(src, "data", "app")).isDirectory()) return true;
  } catch {
    // no app files
  }
  try {
    if (fs.readFileSync(path.join(src, NOTE), "utf8").replace(/^﻿/, "").startsWith("Career OS")) return true;
  } catch {
    // no read-me
  }
  try {
    return fs.readdirSync(path.join(src, "backups")).some((f) => f.startsWith("career-os-"));
  } catch {
    return false;
  }
}

/**
 * The files of a folder that OneDrive (or another cloud sync) keeps online only, not on this computer yet: reading
 * them downloads them first, which needs the sync app running and the internet. Windows only (attributes "recall on
 * data access", "recall on open", "offline"); null elsewhere, or when Windows could not tell.
 * @param {string} dir
 * @returns {string[] | null} absolute paths
 */
export function cloudOnlyFiles(dir) {
  if (process.platform !== "win32") return null;
  const literal = `'${dir.replace(/'/g, "''")}'`;
  const script = [
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
    `Get-ChildItem -LiteralPath ${literal} -Recurse -File -Force -ErrorAction SilentlyContinue | Where-Object { ([int64]$_.Attributes.value__ -band 0x441000) -ne 0 } | ForEach-Object { $_.FullName }`,
  ].join("; ");
  const run = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", timeout: 60_000, windowsHide: true });
  if (run.error || run.status !== 0) return null;
  return run.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * @param {string} a
 * @param {string} b
 */
const sameFile = (a, b) => fs.statSync(a).size === fs.statSync(b).size && digest(a) === digest(b);

/**
 * Copies one file next to its place, checks the copy (size and SHA-256 against the original), keeps its date, then
 * puts it in place: over an existing file only when asked (our own copy of an older version). Reading the original
 * downloads it first when OneDrive keeps it online only. Returns its SHA-256.
 * @param {string} from
 * @param {string} to
 * @param {{ replace: boolean, copyFile: (from: string, to: string) => void }} options
 */
function copyChecked(from, to, { replace, copyFile }) {
  const temp = `${to}${TEMP}`;
  fs.rmSync(temp, { force: true });
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const before = fs.statSync(from);
  try {
    copyFile(from, temp);
    const sum = digest(from);
    if (fs.statSync(temp).size !== before.size || digest(temp) !== sum) throw new Error("copie différente de l'original");
    try {
      fs.utimesSync(temp, before.atime, before.mtime); // backups are listed by date, documents compared by it
    } catch {
      // the date only spares a later check of the content
    }
    if (!replace && fs.existsSync(to)) throw new Error("un autre fichier vient d'apparaître à sa place");
    fs.renameSync(temp, to);
    return sum;
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
}

/** @param {string} file */
function readJournal(file) {
  /** @type {Map<string, string>} */
  const sums = new Map();
  try {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      if (/^[0-9a-f]{64}\t/.test(line)) sums.set(key(line.slice(65)), line.slice(0, 64));
    }
  } catch {
    // no move under way
  }
  return sums;
}

/**
 * Where the user's files are, on this computer (next to the database, never synced): the home in use and, once a move
 * went through, the old folder and the old copies that could not be removed from it yet.
 * @param {string} file
 */
function readMoveState(file) {
  /** @type {{ home: string | null, from: string | null, left: string[] }} */
  const state = { home: null, from: null, left: [] };
  try {
    for (const line of fs.readFileSync(file, "utf8").replace(/^﻿/, "").split(/\r?\n/)) {
      const [label, ...rest] = line.split(" : ");
      const value = rest.join(" : ").trim();
      if (label === "Dossier utilisé") state.home = value;
      else if (label === "Ancien dossier") state.from = value;
      else if (label === "Resté dans l'ancien dossier") state.left.push(value);
    }
  } catch {
    // not decided yet
  }
  return state;
}

/**
 * The move is settled: the new folder is the one in use (its journal and its note about files in the way go).
 * @param {{ state: string, dst: string, src?: string, left?: string[] }} options
 */
function settle({ state, dst, src, left = [] }) {
  fs.mkdirSync(path.dirname(state), { recursive: true });
  writeText(state, [
    "Career OS : où sont tes fichiers (ne supprime pas ce fichier)",
    `Dossier utilisé : ${dst}`,
    ...(src ? [`Ancien dossier : ${src}`] : []),
    ...left.map((rel) => `Resté dans l'ancien dossier : ${rel}`),
  ]);
  fs.rmSync(path.join(dst, JOURNAL), { force: true });
  fs.rmSync(path.join(dst, PENDING), { force: true });
}

/**
 * @param {string} dst
 * @param {string[]} left
 */
const movedNote = (dst, left) => [
  "Career OS : tes fichiers ont déménagé",
  "",
  "Tes documents, tes sauvegardes et les réglages de Career OS sont maintenant ici, sur ton ordinateur :",
  dst,
  "",
  "Career OS les a copiés et vérifiés un par un avant de les retirer de ce dossier, qui ne lui sert plus.",
  "Pourquoi ce changement : Documents est souvent synchronisé par OneDrive, et tes fichiers sont mieux rangés à part.",
  ...(left.length
    ? [
        "",
        "Ces fichiers sont restés ici (ils étaient ouverts, ou ont changé pendant le déplacement). Career OS les retire",
        "aux prochains lancements s'ils sont identiques à ceux du nouveau dossier, sinon il les laisse : regarde-les",
        "avant de les supprimer.",
        ...left.slice(0, 50).map((rel) => `  ${shown(rel)}`),
        ...(left.length > 50 ? [`  … et ${left.length - 50} autres`] : []),
      ]
    : []),
  "",
  `Career OS: your files have moved to ${dst}. This folder is no longer used.`,
];

/**
 * @param {string} src
 * @param {string[]} conflicts
 */
const pendingNote = (src, conflicts) => [
  "Career OS : déplacement en attente",
  "",
  "Career OS range maintenant tes fichiers dans ce dossier, mais il n'a pas encore pu y déplacer ceux de :",
  src,
  "",
  "Ces fichiers existent déjà ici avec un contenu différent :",
  ...conflicts.slice(0, 50).map((rel) => `  ${shown(rel)}`),
  ...(conflicts.length > 50 ? [`  … et ${conflicts.length - 50} autres`] : []),
  "",
  "Rien n'a été supprimé ni remplacé, et Career OS continue d'utiliser l'ancien dossier.",
  "Pour terminer : range ailleurs (ou renomme) ces fichiers de ce dossier, puis relance Career OS.",
  "",
  "Career OS could not move your files here yet: these files already exist with another content. Nothing was deleted.",
];

/**
 * Removes the old copies of files now at the new place. One that changed since it was listed (synced from another
 * computer…) is removed only if the new place has the same bytes; one that cannot be removed (open in a program)
 * stays. Returns what stayed.
 * @param {string} src
 * @param {string} dst
 * @param {{ rel: string, target: string, size?: number, mtimeMs?: number }[]} files
 */
function removeOld(src, dst, files) {
  /** @type {string[]} */
  const left = [];
  for (const f of files) {
    const old = path.join(src, f.rel);
    try {
      const st = fs.statSync(old);
      if ((st.size !== f.size || st.mtimeMs !== f.mtimeMs) && !sameFile(old, path.join(dst, f.target))) {
        left.push(f.rel);
        continue;
      }
      fs.rmSync(old);
    } catch {
      if (fs.existsSync(old)) left.push(f.rel);
    }
  }
  return left;
}

/**
 * Removes the folders left empty, deepest first; the old folder itself stays, for its note.
 * @param {string} src
 * @param {string[]} dirs
 */
function removeEmptyFolders(src, dirs) {
  for (const d of [...dirs].sort((a, b) => b.length - a.length)) {
    try {
      fs.rmdirSync(path.join(src, d));
    } catch {
      // not empty, or in use
    }
  }
}

/**
 * @typedef {{ home: string, status: "none" | "moved" | "conflict" | "failed", detail?: string, files?: number, cloudOnly?: number, left?: string[] }} HomeMoveResult
 * home: the folder to use now. status: nothing to move (or moved before); moved (files: how many are now at the new
 * place, cloudOnly: how many OneDrive had to download first, left: old copies that could not be removed yet); some
 * files of the new folder have the same name and another content (nothing copied nor removed: the old folder is still
 * used, a note in the new one lists them); a file could not be read or copied (the old folder is still used, nothing
 * removed, the move resumes at the next launch).
 */

/**
 * Moves the user's files (documents, backups, settings and app files) from the old home (Documents\CareerOS) to the
 * new one, once, Career OS closed and the lock held. The same guarantees as moveDatabase:
 *  - a file the new folder already has must have the same bytes (merge); otherwise nothing is copied nor removed and
 *    the old folder stays in use (a note in the new folder lists the files in the way);
 *  - every file is copied next to its place, checked (size and SHA-256), then put in place; a file OneDrive keeps
 *    online only is downloaded by that read, and if it cannot be (OneDrive closed, no internet) the move stops there;
 *  - only when every file is at the new place are the old copies removed (each one checked again if it changed), then
 *    the old folder gets its note (LISEZ-MOI.txt: where the files went) and the state file names the new folder;
 *  - stopped half-way (a failure, the computer turned off), the next launch resumes: it recognizes its own earlier
 *    copies (journal), even if the old folder changed meanwhile.
 * Once the state file names the new folder, the old one is never moved again (a copy put there later stays), except
 * for the old copies that could not be removed at first. The database folder (data\db) is moved by moveDatabase.
 * @param {{ from: string, to: string, state: string, cloudOnly?: (dir: string) => string[] | null, copyFile?: (from: string, to: string) => void }} options
 * @returns {HomeMoveResult}
 */
export function moveHome({ from, to, state, cloudOnly = cloudOnlyFiles, copyFile = (a, b) => fs.copyFileSync(a, b, fs.constants.COPYFILE_EXCL) }) {
  const src = path.resolve(from);
  const dst = path.resolve(to);
  if (samePlace(src, dst) || inside(src, dst) || inside(dst, src)) return { home: dst, status: "none" };

  const known = readMoveState(state);
  if (known.home && samePlace(known.home, dst)) {
    // Settled before: only the old copies that could not be removed at first (if they still match the new ones).
    if (!known.left.length || !known.from || !samePlace(known.from, src)) return { home: dst, status: "none" };
    /** @type {string[]} */
    const left = [];
    for (const rel of known.left) {
      const old = path.join(src, rel);
      try {
        if (!sameFile(old, path.join(dst, targetOf(rel)))) left.push(rel);
        else fs.rmSync(old);
      } catch {
        if (fs.existsSync(old)) left.push(rel);
      }
    }
    const parents = known.left.flatMap((rel) => rel.split("/").slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join("/")));
    removeEmptyFolders(src, [...new Set(parents)]);
    try {
      if (fs.existsSync(src)) writeText(path.join(src, NOTE), movedNote(dst, left));
      settle({ state, dst, src, left });
    } catch {
      // tried again at the next launch
    }
    return { home: dst, status: "none", left };
  }

  const settleNothing = () => {
    try {
      settle({ state, dst });
    } catch {
      // decided again at the next launch
    }
    return /** @type {HomeMoveResult} */ ({ home: dst, status: "none" });
  };
  if (!fs.existsSync(src)) {
    // Nothing to move: settled for good only when the folder that would hold it is there (not a drive missing today).
    return fs.existsSync(path.dirname(src)) ? settleNothing() : { home: dst, status: "none" };
  }
  if (!isCareerOsHome(src)) return settleNothing();

  let content;
  try {
    content = homeContent(src);
  } catch (error) {
    return { home: src, status: "failed", detail: `lecture de ${src} impossible (${reason(error)})` };
  }
  const { files, dirs, junk, links } = content;
  if (links.length) return { home: src, status: "failed", detail: `${shown(links[0])} est un lien vers un autre emplacement : déplace-le à la main, puis relance Career OS` };

  // 1. What the new folder already has: the same bytes (nothing to copy), our own copy of an older version (replaced),
  //    or another file in the way (the move stops before copying anything).
  const journalFile = path.join(dst, JOURNAL);
  const ours = readJournal(journalFile);
  /** @type {(typeof files[number] & { copy: boolean, replace: boolean })[]} */
  const plan = [];
  /** @type {string[]} */
  const conflicts = [];
  try {
    for (const f of files) {
      const target = path.join(dst, f.target);
      /** @type {fs.Stats | null} */
      let st = null;
      try {
        st = fs.statSync(target);
      } catch {
        // not there yet
      }
      if (!st) plan.push({ ...f, copy: true, replace: false });
      else if (!st.isFile()) conflicts.push(f.target);
      else {
        const theirs = digest(target);
        if (st.size === f.size && theirs === digest(path.join(src, f.rel))) plan.push({ ...f, copy: false, replace: false });
        else if (ours.get(key(f.target)) === theirs) plan.push({ ...f, copy: true, replace: true });
        else conflicts.push(f.target);
      }
    }
  } catch (error) {
    return { home: src, status: "failed", detail: reason(error) };
  }
  if (conflicts.length) {
    try {
      fs.mkdirSync(dst, { recursive: true });
      writeText(path.join(dst, PENDING), pendingNote(src, conflicts));
    } catch {
      // the log says it too
    }
    const list = conflicts.slice(0, 5).map(shown).join(", ");
    return { home: src, status: "conflict", detail: `${conflicts.length} fichier(s) de ${dst} portent déjà le même nom avec un autre contenu (${list}${conflicts.length > 5 ? "…" : ""})` };
  }

  // 2. Copy what is missing, each file checked before it is put in place.
  const toCopy = plan.filter((f) => f.copy);
  const online = new Set(toCopy.length ? (cloudOnly(src) ?? []).map((p) => key(path.resolve(p))) : []);
  let downloaded = 0;
  for (const f of toCopy) {
    const source = path.join(src, f.rel);
    const inCloud = online.has(key(source));
    try {
      if (!fs.existsSync(journalFile)) {
        fs.mkdirSync(path.dirname(journalFile), { recursive: true });
        fs.writeFileSync(journalFile, `# Career OS déplace ici tes fichiers de ${src}. Ce fichier disparaît à la fin.\n`);
      }
      const sum = copyChecked(source, path.join(dst, f.target), { replace: f.replace, copyFile });
      fs.appendFileSync(journalFile, `${sum}\t${f.target}\n`);
      if (inCloud) downloaded++;
    } catch (error) {
      const why = inCloud ? `fichier gardé en ligne par OneDrive et pas encore téléchargé (OneDrive est-il ouvert, avec internet ?) : ${reason(error)}` : reason(error);
      return { home: src, status: "failed", detail: `${shown(f.rel)} : ${why}` };
    }
  }
  for (const d of dirs) {
    try {
      fs.mkdirSync(path.join(dst, d), { recursive: true }); // the library's folders, even empty
    } catch {
      // a file of that name: only an empty folder is missing
    }
  }

  // 3. Every file is at the new place and checked: remove the old copies, say where the files went, settle. From here
  //    on the new folder is the one to use, whatever happens.
  const left = removeOld(src, dst, plan);
  for (const j of junk) {
    try {
      fs.rmSync(path.join(src, j), { force: true });
    } catch {
      // in use: harmless
    }
  }
  removeEmptyFolders(src, dirs);
  /** @type {string[]} */
  const problems = [];
  try {
    writeText(path.join(src, NOTE), movedNote(dst, left));
  } catch (error) {
    problems.push(`note de l'ancien dossier non écrite (${reason(error)})`);
  }
  try {
    settle({ state, dst, src, left });
  } catch (error) {
    problems.push(`état du déplacement non enregistré (${reason(error)})`);
  }
  return { home: dst, status: "moved", files: plan.length, cloudOnly: downloaded, left, ...(problems.length ? { detail: problems.join(" ; ") } : {}) };
}

/**
 * Where the state of the home's move is kept: next to the database, on this computer.
 * @param {string} local
 */
export const moveStateFile = (local) => path.join(local, "dossier-careeros.txt");
