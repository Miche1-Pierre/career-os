import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import {
  acquireLock,
  APP_PORTS,
  DB_PORTS,
  defaultHome,
  ensureFreePorts,
  homeSettings,
  legacyHome,
  localDir,
  lockFile,
  mergeSettings,
  moveDatabase,
  moveHome,
  moveStateFile,
  parseEnv,
  prepareHome,
  readLock,
  serializeEnv,
  settingsFile,
  writeLock,
} from "../scripts/app-home.mjs";

/**
 * A user profile: the old home in Documents (synced by OneDrive), the new one in the profile, and the folder kept on
 * the computer for the database.
 */
const tempProfile = () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "career-os-home-"));
  return {
    profile,
    old: path.join(profile, "OneDrive", "Documents", "CareerOS"),
    home: path.join(profile, "CareerOS"),
    local: path.join(profile, ".careeros"),
  };
};

/** Everything in a folder, relative, with the bytes of each file (folders end with "/"). */
const snapshot = (dir: string): Record<string, string> => {
  const out: Record<string, string> = {};
  const walk = (rel: string) => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const item = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        out[`${item}/`] = "";
        walk(item);
      } else out[item] = fs.readFileSync(path.join(dir, item)).toString("base64");
    }
  };
  walk("");
  return out;
};

/** Looks like a PostgreSQL data folder: PG_VERSION, nested files, and empty folders PostgreSQL needs. */
const fakeDatabase = (dir: string, marker = "1") => {
  for (const d of ["base/1", "global", "pg_tblspc", "pg_wal/archive_status"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
  fs.writeFileSync(path.join(dir, "PG_VERSION"), "17\n");
  fs.writeFileSync(path.join(dir, "global", "pg_control"), Buffer.from([0, 1, 2, 255, 254]));
  fs.writeFileSync(path.join(dir, "base", "1", "1259"), `rows ${marker}`.repeat(500));
  return snapshot(dir);
};

describe("where the data lives", () => {
  it("keeps the user's files in CareerOS in the user's own folder on every system, never in Documents", () => {
    expect(defaultHome({ env: {}, platform: "win32", homedir: "C:\\Users\\Léa" })).toBe("C:\\Users\\Léa\\CareerOS");
    expect(defaultHome({ env: {}, platform: "darwin", homedir: "/Users/lea" })).toBe("/Users/lea/CareerOS");
    expect(defaultHome({ env: {}, platform: "linux", homedir: "/home/lea" })).toBe("/home/lea/CareerOS");
    // CAREER_OS_HOME still chooses another folder (tests, a folder picked on purpose).
    expect(defaultHome({ env: { CAREER_OS_HOME: "  D:\\Mes données\\CareerOS  " }, platform: "win32", homedir: "C:\\Users\\Léa" })).toBe("D:\\Mes données\\CareerOS");
    expect(defaultHome({ env: { CAREER_OS_HOME: "/srv/careeros" }, platform: "linux", homedir: "/home/lea" })).toBe("/srv/careeros");
    expect(defaultHome({ env: { CAREER_OS_HOME: "   " }, platform: "linux", homedir: "/home/lea" })).toBe("/home/lea/CareerOS");
    expect(defaultHome()).toBe(path.join(os.homedir(), "CareerOS"));
    // Where versions up to 0.1 kept them: CareerOS in the Documents folder Windows reports (OneDrive's included).
    expect(legacyHome("C:\\Users\\Léa\\OneDrive\\Documents")).toBe(path.join("C:\\Users\\Léa\\OneDrive\\Documents", "CareerOS"));
    expect(legacyHome("")).toBeNull();
    expect(legacyHome(undefined)).toBeNull();
  });

  it("keeps the live database on this computer (%USERPROFILE%\\.careeros), out of Documents", () => {
    expect(localDir({})).toBe(path.resolve(os.homedir(), ".careeros"));
    expect(localDir({ CAREER_OS_LOCAL_DIR: "  /tmp/elsewhere  " })).toBe(path.resolve("/tmp/elsewhere"));

    const s = homeSettings({ home: "C:\\Users\\Léa\\CareerOS", local: "C:\\Users\\Léa\\.careeros", appPort: 3300, dbPort: 5500 });
    expect(s.CAREER_OS_DB_DIR).toBe("C:/Users/Léa/.careeros/db");
    // Documents, app files and backups in the home, on this computer.
    expect(s.DOCUMENTS_ROOT).toBe("C:/Users/Léa/CareerOS/documents");
    expect(s.DOCUMENTS_DIR).toBe("C:/Users/Léa/CareerOS/documents");
    expect(s.APP_DATA_DIR).toBe("C:/Users/Léa/CareerOS/data/app");
    expect(s.BACKUPS_DIR).toBe("C:/Users/Léa/CareerOS/backups");
    expect(s.APP_URL).toBe("http://localhost:3300");
    expect(s.DATABASE_URL).toBe("postgres://postgres:postgres@127.0.0.1:5500/postgres");
    expect(s.CAREER_OS_DISTRIBUTION).toBe("store");
    expect(s.CLAUDE_REQUIRES_KEY).toBe("true");
  });

  it("guards the database with a lock next to it, which also tells a second launch where the app answers", () => {
    const { local } = tempProfile();
    const db = path.join(local, "db");
    expect(lockFile(db)).toBe(path.join(local, "career-os.lock"));
    fs.mkdirSync(local, { recursive: true });
    fs.writeFileSync(lockFile(db), "1234\nhttp://localhost:3301\n");
    expect(readLock(lockFile(db))).toEqual({ pid: 1234, url: "http://localhost:3301", moving: false });
    fs.writeFileSync(lockFile(db), "987"); // written by Store versions up to 0.1.7
    expect(readLock(lockFile(db))).toEqual({ pid: 987, url: null, moving: false });
    expect(readLock(path.join(local, "absent.lock"))).toBeNull();
    // While the holder moves the user's files: no address yet, and a second launch waits for it longer.
    writeLock(lockFile(db), { pid: 1234, moving: true });
    expect(readLock(lockFile(db))).toEqual({ pid: 1234, url: null, moving: true });
    writeLock(lockFile(db), { pid: 1234, url: "http://localhost:3300" });
    expect(readLock(lockFile(db))).toEqual({ pid: 1234, url: "http://localhost:3300", moving: false });
  });

  it("lets one launch hold the lock (the one that moves the files), and takes over a lock left by a crash", () => {
    const { local } = tempProfile();
    const lock = lockFile(path.join(local, "db"));
    const running = new Set([1111]);
    const alive = (pid: number) => running.has(pid);
    expect(acquireLock(lock, { pid: 1111, alive })).toEqual({ held: true });
    expect(fs.readFileSync(lock, "utf8")).toBe("1111\n");
    writeLock(lock, { pid: 1111, moving: true });
    // A second launch while the first moves the files: it does not get the lock, and learns the first is moving.
    expect(acquireLock(lock, { pid: 2222, alive })).toEqual({ held: false, owner: { pid: 1111, url: null, moving: true } });
    expect(readLock(lock)?.pid).toBe(1111);
    // The first one died without removing its lock: the next launch takes it.
    running.clear();
    expect(acquireLock(lock, { pid: 3333, alive })).toEqual({ held: true });
    expect(readLock(lock)?.pid).toBe(3333);
  });
});

describe("Microsoft Store install: settings next to the user's data", () => {
  it("keeps what the user changed, refreshes what the install owns (the database's folder included)", () => {
    const owned = homeSettings({ home: "/h", local: "/l", appPort: 3301, dbPort: 5501 });
    const merged = mergeSettings({ AI_OUTPUT_LANGUAGE: "en", APP_PORT: "9999", EXTRA: "1", CAREER_OS_DB_DIR: "/h/data/db" }, owned);
    expect(merged.AI_OUTPUT_LANGUAGE).toBe("en");
    expect(merged.EXTRA).toBe("1");
    expect(merged.APP_PORT).toBe("3301");
    expect(merged.CAREER_OS_DB_DIR).toBe(owned.CAREER_OS_DB_DIR);
    expect(mergeSettings({}, owned).TZ).toBe("Europe/Paris");
  });

  it("reads back what it writes (comments, quotes, Windows line endings)", () => {
    expect(parseEnv('# note\r\nA=1\r\nB="deux mots"\r\n\r\nC=\'x=y\'\r\nbroken\r\n')).toEqual({ A: "1", B: "deux mots", C: "x=y" });
    const values = { APP_PORT: "3300", DOCUMENTS_ROOT: "C:/Users/a b/Documents/CareerOS/documents" };
    expect(parseEnv(serializeEnv(values))).toEqual(values);
  });

  it("creates the library and the computer's folder on first launch, and keeps its ports afterwards", async () => {
    const { home, local } = tempProfile();
    const first = await prepareHome(home, local);
    expect(fs.existsSync(path.join(home, "documents", "Cover Letters"))).toBe(true);
    expect(fs.existsSync(path.join(home, "data", "app"))).toBe(true);
    expect(fs.existsSync(path.join(home, "data", "db"))).toBe(false);
    expect(fs.existsSync(local)).toBe(true);
    const readme = fs.readFileSync(path.join(home, "LISEZ-MOI.txt"), "utf8");
    expect(readme).toContain(path.join(local, "db"));
    expect(readme).toContain("Restaurer");
    expect(readme).toContain("\r\n");
    expect(fs.readFileSync(path.join(local, "LISEZ-MOI.txt"), "utf8")).toContain(home);
    expect(first.file).toBe(settingsFile(home));
    expect(first.values.CAREER_OS_DB_DIR).toBe(path.join(local, "db").replace(/\\/g, "/"));
    const appPort = Number(first.values.APP_PORT);
    expect(appPort).toBeGreaterThanOrEqual(APP_PORTS[0]);
    expect(appPort).toBeLessThanOrEqual(APP_PORTS[1]);
    expect(Number(first.values.DB_PORT)).toBeGreaterThanOrEqual(DB_PORTS[0]);

    fs.appendFileSync(first.file, "AI_OUTPUT_LANGUAGE=en\n");
    const again = await prepareHome(home, local);
    expect(again.values.APP_PORT).toBe(first.values.APP_PORT);
    expect(again.values.AI_OUTPUT_LANGUAGE).toBe("en");
  });

  it("rewrites the read-me of an older install, which said the database was in Documents", async () => {
    const { home, local } = tempProfile();
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, "LISEZ-MOI.txt"), "\uFEFFCareer OS : tes données\r\ndata\\db\\    ta base\r\n");
    await prepareHome(home, local);
    const readme = fs.readFileSync(path.join(home, "LISEZ-MOI.txt"), "utf8");
    expect(readme).not.toContain("data\\db\\");
    expect(readme).toContain(local);
  });

  it("moves to another port when another program took it, and saves the change", async () => {
    const { home, local } = tempProfile();
    const { values } = await prepareHome(home, local);
    const blocker = net.createServer();
    await new Promise<void>((resolve) => blocker.listen(Number(values.APP_PORT), "127.0.0.1", () => resolve()));
    try {
      const moved = await ensureFreePorts(home, values, local);
      expect(moved.APP_PORT).not.toBe(values.APP_PORT);
      expect(moved.APP_URL).toBe(`http://localhost:${moved.APP_PORT}`);
      expect(moved.CAREER_OS_DB_DIR).toBe(values.CAREER_OS_DB_DIR);
      expect(parseEnv(fs.readFileSync(settingsFile(home), "utf8")).APP_PORT).toBe(moved.APP_PORT);
    } finally {
      await new Promise((resolve) => blocker.close(resolve));
    }
    const free = await ensureFreePorts(home, parseEnv(fs.readFileSync(settingsFile(home), "utf8")), local);
    expect(free.DB_PORT).toBe(values.DB_PORT);
  });
});

describe("moving the database out of Documents, once", () => {
  const paths = () => {
    const { old, local } = tempProfile();
    return { from: path.join(old, "data", "db"), to: path.join(local, "db"), local };
  };
  const leftovers = (to: string) => [`${to}.copie`, `${to}.ancien-emplacement.txt`].filter((p) => fs.existsSync(p));

  it("copies every file and empty folder, checks them, then deletes the old folder", () => {
    const { from, to } = paths();
    const before = fakeDatabase(from);
    expect(moveDatabase({ from, to })).toEqual({ dir: to, status: "moved" });
    expect(snapshot(to)).toEqual(before);
    expect(before["pg_wal/archive_status/"]).toBe("");
    expect(fs.existsSync(from)).toBe(false);
    expect(leftovers(to)).toEqual([]);
    // Next launches: nothing left to do.
    expect(moveDatabase({ from, to })).toEqual({ dir: to, status: "none" });
  });

  it("keeps a real database working: rows written before the move are read after it", async () => {
    const { from, to } = paths();
    fs.mkdirSync(from, { recursive: true });
    const before = await PGlite.create(from);
    await before.exec("create table notes (body text not null); insert into notes values ('Candidature envoyée');");
    await before.close();
    expect(moveDatabase({ from, to }).status).toBe("moved");
    const after = await PGlite.create(to);
    const { rows } = await after.query<{ body: string }>("select body from notes");
    expect(rows.map((r) => r.body)).toEqual(["Candidature envoyée"]);
    await after.close();
  }, 60_000);

  it("does nothing for a new install, and tidies the empty folder an older one created", () => {
    const { from, to } = paths();
    expect(moveDatabase({ from, to })).toEqual({ dir: to, status: "none" });
    fs.mkdirSync(from, { recursive: true });
    expect(moveDatabase({ from, to })).toEqual({ dir: to, status: "none" });
    expect(fs.existsSync(from)).toBe(false);
  });

  it("never replaces a database already at the new place, nor deletes either one when they differ", () => {
    const { from, to } = paths();
    const old = fakeDatabase(from, "ancienne");
    const current = fakeDatabase(to, "actuelle");
    const result = moveDatabase({ from, to });
    expect(result.status).toBe("kept-both");
    expect(result.dir).toBe(to);
    expect(snapshot(from)).toEqual(old);
    expect(snapshot(to)).toEqual(current);
  });

  it("finishes a move stopped after the copy (same bytes at both places)", () => {
    const { from, to } = paths();
    const content = fakeDatabase(from);
    fakeDatabase(to);
    expect(moveDatabase({ from, to })).toEqual({ dir: to, status: "moved" });
    expect(fs.existsSync(from)).toBe(false);
    expect(snapshot(to)).toEqual(content);
  });

  it("deletes the old folder at a later launch when it could not be deleted at first (the note names it)", () => {
    const { from, to } = paths();
    fakeDatabase(from, "ancienne");
    fakeDatabase(to, "utilisée depuis");
    fs.writeFileSync(`${to}.ancien-emplacement.txt`, `${from}\n`);
    expect(moveDatabase({ from, to })).toEqual({ dir: to, status: "moved" });
    expect(fs.existsSync(from)).toBe(false);
    expect(leftovers(to)).toEqual([]);
  });

  it("starts over from a copy left half-done, and ignores a note whose move did not go through", () => {
    const { from, to } = paths();
    const content = fakeDatabase(from);
    fs.mkdirSync(`${to}.copie/base`, { recursive: true });
    fs.writeFileSync(`${to}.copie/base/partiel`, "x");
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(`${to}.ancien-emplacement.txt`, `${from}\n`);
    expect(moveDatabase({ from, to })).toEqual({ dir: to, status: "moved" });
    expect(snapshot(to)).toEqual(content);
    expect(leftovers(to)).toEqual([]);
  });

  it("keeps using the old folder when the move fails, with nothing deleted", () => {
    const { from, to } = paths();
    const content = fakeDatabase(from);
    fs.mkdirSync(to, { recursive: true });
    fs.writeFileSync(path.join(to, "autre chose.txt"), "pas une base");
    const result = moveDatabase({ from, to });
    expect(result.status).toBe("failed");
    expect(result.dir).toBe(from);
    expect(result.detail).toMatch(/ne contient pas de base/);
    expect(snapshot(from)).toEqual(content);
    expect(leftovers(to)).toEqual([]);
  });

  it("never deletes a folder that is the new place under another spelling or behind a link", () => {
    const { from, to, local } = paths();
    const content = fakeDatabase(to);
    expect(moveDatabase({ from: to, to })).toEqual({ dir: to, status: "none" });
    if (process.platform === "win32") expect(moveDatabase({ from: to.toUpperCase(), to }).status).toBe("none");
    const link = path.join(local, "lien");
    fs.symlinkSync(to, link, "junction");
    expect(moveDatabase({ from: link, to }).status).toBe("none");
    expect(moveDatabase({ from: to, to: link }).status).toBe("none");
    expect(snapshot(to)).toEqual(content);
    expect(fs.existsSync(from)).toBe(false);
  });
});

describe("moving the user's files out of Documents, once", () => {
  const JOURNAL = path.join("data", "app", "deplacement-en-cours.txt");
  const PENDING = "Career OS - déplacement en attente.txt";
  const noCloud = () => [] as string[];

  const put =(root: string, rel: string, body: string | Buffer, mtime?: Date) => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
    if (mtime) fs.utimesSync(file, mtime, mtime);
  };

  /** An install of a version up to 0.1: documents, backups, settings and app files in Documents\CareerOS. */
  const oldInstall = (old: string) => {
    put(old, "LISEZ-MOI.txt", "﻿Career OS : tes données\r\n");
    put(old, "documents/CV/CV Léa 2026.pdf", Buffer.from([37, 80, 68, 70, 0, 255, 1]));
    put(old, "documents/Cover Letters/Lettre Mairie.docx", "lettre");
    put(old, "documents/desktop.ini", "[.ShellClassInfo]");
    fs.mkdirSync(path.join(old, "documents", "Portfolio"), { recursive: true }); // an empty folder of the library
    put(old, "backups/career-os-auto-20261128-090000.json.gz", "sauvegarde du 28", new Date("2026-11-28T09:00:00Z"));
    put(old, "backups/career-os-auto-20261129-090000.json.gz", "sauvegarde du 29", new Date("2026-11-29T09:00:00Z"));
    put(old, "data/app/settings.env", "APP_PORT=3300\nDB_PORT=5500\nAI_OUTPUT_LANGUAGE=en\n");
    put(old, "data/app/secrets.json", '{"anthropic":"sk-ant-test"}');
    put(old, "data/app/snapshots/ab/ab12.pdf", "version envoyée");
    put(old, "data/app/career-os.log", "journal de l'ancienne version");
    put(old, "data/app/.heartbeat", "");
    return snapshot(old);
  };
  /** Files the move does not copy: the old read-me (replaced by the note), the system's and the running app's. */
  const NOT_COPIED = ["LISEZ-MOI.txt", "documents/desktop.ini", "data/app/.heartbeat"];
  const files = (snap: Record<string, string>) => Object.keys(snap).filter((k) => !k.endsWith("/"));

  it("moves documents, backups, settings and app files, every one checked, then says where they went", () => {
    const { old, home, local } = tempProfile();
    const before = oldInstall(old);
    const state = moveStateFile(local);
    const result = moveHome({ from: old, to: home, state, cloudOnly: noCloud });
    expect(result).toEqual({ home, status: "moved", files: 8, cloudOnly: 0, left: [] });

    const after = snapshot(home);
    for (const rel of files(before)) {
      if (NOT_COPIED.includes(rel)) expect(after[rel], rel).toBeUndefined();
      else if (rel === "data/app/career-os.log") expect(after["data/app/career-os-avant-deplacement.log"]).toBe(before[rel]);
      else expect(after[rel], rel).toBe(before[rel]);
    }
    expect(after["documents/Portfolio/"]).toBe("");
    // Dates kept: backups are listed by date, documents compared by it.
    expect(fs.statSync(path.join(home, "backups", "career-os-auto-20261128-090000.json.gz")).mtime.toISOString()).toBe("2026-11-28T09:00:00.000Z");
    expect(fs.existsSync(path.join(home, JOURNAL))).toBe(false);

    // The old folder only holds the note now.
    expect(fs.readdirSync(old)).toEqual(["LISEZ-MOI.txt"]);
    const note = fs.readFileSync(path.join(old, "LISEZ-MOI.txt"), "utf8");
    expect(note).toContain("Career OS : tes fichiers ont déménagé");
    expect(note).toContain(`\r\n${home}\r\n`);
    expect(note).toContain(`Career OS: your files have moved to ${home}. This folder is no longer used.`);
    expect(fs.readFileSync(state, "utf8")).toContain(`Dossier utilisé : ${home}`);

    // Next launches: nothing left to do.
    expect(moveHome({ from: old, to: home, state, cloudOnly: noCloud })).toEqual({ home, status: "none" });
  });

  it("then starts from the new folder: settings rewritten to point there, read-me there", async () => {
    const { old, home, local } = tempProfile();
    oldInstall(old);
    expect(moveHome({ from: old, to: home, state: moveStateFile(local), cloudOnly: noCloud }).status).toBe("moved");
    const { values } = await prepareHome(home, local);
    expect(values.APP_PORT).toBe("3300"); // kept from the moved settings
    expect(values.AI_OUTPUT_LANGUAGE).toBe("en");
    expect(values.DOCUMENTS_ROOT).toBe(path.join(home, "documents").replace(/\\/g, "/"));
    expect(values.APP_DATA_DIR).toBe(path.join(home, "data", "app").replace(/\\/g, "/"));
    expect(values.BACKUPS_DIR).toBe(path.join(home, "backups").replace(/\\/g, "/"));
    expect(JSON.stringify(values)).not.toContain("Documents");
    expect(fs.readFileSync(path.join(home, "LISEZ-MOI.txt"), "utf8")).toContain("hors de Documents");
    expect(fs.readFileSync(path.join(local, "LISEZ-MOI.txt"), "utf8")).toContain(home);
  });

  it("does nothing when there is nothing to move, and decides it for good only if Documents is there", () => {
    const { old, home, local } = tempProfile();
    const state = moveStateFile(local);
    // Documents missing today (a drive not plugged in): tried again next time.
    expect(moveHome({ from: old, to: home, state })).toEqual({ home, status: "none" });
    expect(fs.existsSync(state)).toBe(false);
    fs.mkdirSync(path.dirname(old), { recursive: true });
    expect(moveHome({ from: old, to: home, state })).toEqual({ home, status: "none" });
    expect(fs.readFileSync(state, "utf8")).toContain(`Dossier utilisé : ${home}`);
    // A CareerOS folder put in Documents later (a copy made by hand) is left alone: the new folder is the one in use.
    const copy = oldInstall(old);
    expect(moveHome({ from: old, to: home, state, cloudOnly: noCloud })).toEqual({ home, status: "none" });
    expect(snapshot(old)).toEqual(copy);
    expect(fs.existsSync(home)).toBe(false);
  });

  it("leaves alone a folder called CareerOS that Career OS did not make", () => {
    const { old, home, local } = tempProfile();
    put(old, "mes notes de carrière.txt", "à moi");
    const before = snapshot(old);
    expect(moveHome({ from: old, to: home, state: moveStateFile(local) })).toEqual({ home, status: "none" });
    expect(snapshot(old)).toEqual(before);
    expect(fs.existsSync(home)).toBe(false);
  });

  it("merges with what the new folder already has when the files are the same", () => {
    const { old, home, local } = tempProfile();
    const before = oldInstall(old);
    // Already there: the launcher's log of this launch, a copy made by hand, and a file of the user's own.
    put(home, "data/app/career-os.log", "journal de la nouvelle version");
    put(home, "documents/CV/CV Léa 2026.pdf", Buffer.from(before["documents/CV/CV Léa 2026.pdf"], "base64"));
    put(home, "documents/Other/à moi.pdf", "à moi");
    const result = moveHome({ from: old, to: home, state: moveStateFile(local), cloudOnly: noCloud });
    expect(result).toMatchObject({ home, status: "moved", files: 8, left: [] });
    const after = snapshot(home);
    expect(after["data/app/career-os.log"]).toBe(Buffer.from("journal de la nouvelle version").toString("base64"));
    expect(after["data/app/career-os-avant-deplacement.log"]).toBe(before["data/app/career-os.log"]);
    expect(after["documents/Other/à moi.pdf"]).toBe(Buffer.from("à moi").toString("base64"));
    expect(after["documents/CV/CV Léa 2026.pdf"]).toBe(before["documents/CV/CV Léa 2026.pdf"]);
    expect(fs.readdirSync(old)).toEqual(["LISEZ-MOI.txt"]);
  });

  it("stops before copying anything when the new folder has another file of the same name, and keeps both", () => {
    const { old, home, local } = tempProfile();
    const before = oldInstall(old);
    put(home, "data/app/settings.env", "APP_PORT=4000\n");
    const homeBefore = snapshot(home);
    const state = moveStateFile(local);
    const result = moveHome({ from: old, to: home, state, cloudOnly: noCloud });
    expect(result.status).toBe("conflict");
    expect(result.home).toBe(old); // the old folder stays in use
    expect(result.detail).toMatch(/1 fichier.*settings\.env/);
    expect(snapshot(old)).toEqual(before);
    const homeAfter = snapshot(home);
    const pending = Buffer.from(homeAfter[PENDING], "base64").toString("utf8");
    delete homeAfter[PENDING];
    expect(homeAfter).toEqual(homeBefore);
    expect(pending).toContain(old);
    expect(pending).toContain(process.platform === "win32" ? "data\\app\\settings.env" : "data/app/settings.env");
    expect(pending).toContain("Rien n'a été supprimé ni remplacé");
    expect(fs.existsSync(state)).toBe(false);

    // Once that file is out of the way, the next launch goes through and removes the note.
    fs.renameSync(path.join(home, "data", "app", "settings.env"), path.join(home, "data", "app", "settings (à moi).env"));
    expect(moveHome({ from: old, to: home, state, cloudOnly: noCloud }).status).toBe("moved");
    expect(fs.existsSync(path.join(home, PENDING))).toBe(false);
    expect(fs.readFileSync(path.join(home, "data", "app", "settings.env"), "utf8")).toContain("AI_OUTPUT_LANGUAGE=en");
    expect(fs.readFileSync(path.join(home, "data", "app", "settings (à moi).env"), "utf8")).toBe("APP_PORT=4000\n");
  });

  it("resumes a move stopped half-way, recognizing its own copies even after the old folder changed", () => {
    const { old, home, local } = tempProfile();
    const before = oldInstall(old);
    const state = moveStateFile(local);
    let copies = 0;
    const stopsAtThird = (a: string, b: string) => {
      if (++copies === 3) throw new Error("ordinateur éteint");
      fs.copyFileSync(a, b);
    };
    const first = moveHome({ from: old, to: home, state, cloudOnly: noCloud, copyFile: stopsAtThird });
    expect(first.status).toBe("failed");
    expect(first.home).toBe(old);
    expect(first.detail).toMatch(/ordinateur éteint/);
    expect(snapshot(old)).toEqual(before); // nothing removed
    expect(fs.existsSync(state)).toBe(false);
    // The two backups are at their place (checked), the third file is not, and no half copy is left.
    expect(files(snapshot(home)).sort()).toEqual(["backups/career-os-auto-20261128-090000.json.gz", "backups/career-os-auto-20261129-090000.json.gz", JOURNAL.replace(/\\/g, "/")]);

    // Career OS ran on the old folder meanwhile: a backup was replaced, a new one written. A copy cut by a power
    // failure sits next to the CV's place.
    put(old, "backups/career-os-auto-20261129-090000.json.gz", "sauvegarde du 29, refaite");
    put(old, "backups/career-os-auto-20261130-090000.json.gz", "sauvegarde du 30");
    put(home, "documents/CV/CV Léa 2026.pdf.careeros-copie", "moitié");
    const second = moveHome({ from: old, to: home, state, cloudOnly: noCloud });
    expect(second).toMatchObject({ home, status: "moved", files: 9, left: [] });
    const after = snapshot(home);
    expect(Buffer.from(after["backups/career-os-auto-20261129-090000.json.gz"], "base64").toString()).toBe("sauvegarde du 29, refaite");
    expect(Buffer.from(after["backups/career-os-auto-20261130-090000.json.gz"], "base64").toString()).toBe("sauvegarde du 30");
    expect(after["documents/CV/CV Léa 2026.pdf"]).toBe(before["documents/CV/CV Léa 2026.pdf"]);
    expect(files(after).filter((f) => f.endsWith(".careeros-copie"))).toEqual([]);
    expect(after[JOURNAL.replace(/\\/g, "/")]).toBeUndefined();
    expect(fs.readdirSync(old)).toEqual(["LISEZ-MOI.txt"]);
  });

  it("stops without removing anything when a file cannot be read (kept online by OneDrive, not downloaded)", () => {
    const { old, home, local } = tempProfile();
    const before = oldInstall(old);
    const state = moveStateFile(local);
    const cv = path.join(old, "documents", "CV", "CV Léa 2026.pdf");
    const offline = (a: string, b: string) => {
      if (path.resolve(a) === path.resolve(cv)) throw Object.assign(new Error("UNKNOWN: unknown error, open"), { code: "UNKNOWN" });
      fs.copyFileSync(a, b);
    };
    const result = moveHome({ from: old, to: home, state, cloudOnly: () => [cv], copyFile: offline });
    expect(result.status).toBe("failed");
    expect(result.home).toBe(old);
    expect(result.detail).toMatch(/CV Léa 2026\.pdf : fichier gardé en ligne par OneDrive/);
    expect(snapshot(old)).toEqual(before);
    expect(fs.existsSync(state)).toBe(false);

    // Back online: the next launch finishes, and counts what OneDrive had to download.
    expect(moveHome({ from: old, to: home, state, cloudOnly: () => [cv] })).toMatchObject({ home, status: "moved", cloudOnly: 1 });
    expect(snapshot(home)["documents/CV/CV Léa 2026.pdf"]).toBe(before["documents/CV/CV Léa 2026.pdf"]);
  });

  it("refuses a copy whose bytes differ from the original, and keeps the old folder in use", () => {
    const { old, home, local } = tempProfile();
    const before = oldInstall(old);
    const corrupt = (a: string, b: string) => {
      fs.copyFileSync(a, b);
      if (a.endsWith("secrets.json")) fs.appendFileSync(b, " ");
    };
    const result = moveHome({ from: old, to: home, state: moveStateFile(local), cloudOnly: noCloud, copyFile: corrupt });
    expect(result).toMatchObject({ home: old, status: "failed" });
    expect(result.detail).toMatch(/secrets\.json : copie différente de l'original/);
    expect(snapshot(old)).toEqual(before);
    expect(fs.existsSync(path.join(home, "data", "app", "secrets.json"))).toBe(false);
    expect(fs.existsSync(path.join(home, "data", "app", "secrets.json.careeros-copie"))).toBe(false);
  });

  it("keeps an old file that changed after its copy, and removes it at a later launch once it matches", () => {
    const { old, home, local } = tempProfile();
    oldInstall(old);
    const state = moveStateFile(local);
    const settings = path.join(old, "data", "app", "settings.env");
    // While a later file is copied, a sync from another computer rewrites the settings already copied.
    const syncing = (a: string, b: string) => {
      fs.copyFileSync(a, b);
      if (a.endsWith("Lettre Mairie.docx")) fs.appendFileSync(settings, "TZ=Europe/Brussels\n");
    };
    const result = moveHome({ from: old, to: home, state, cloudOnly: noCloud, copyFile: syncing });
    expect(result).toMatchObject({ home, status: "moved", left: ["data/app/settings.env"] });
    expect(fs.readFileSync(settings, "utf8")).toContain("TZ=Europe/Brussels"); // kept, never lost
    expect(fs.readFileSync(path.join(old, "LISEZ-MOI.txt"), "utf8")).toMatch(/restés ici[\s\S]*settings\.env/);
    expect(fs.readFileSync(state, "utf8")).toContain("Resté dans l'ancien dossier : data/app/settings.env");

    // Still different at the next launch: still kept.
    expect(moveHome({ from: old, to: home, state, cloudOnly: noCloud })).toEqual({ home, status: "none", left: ["data/app/settings.env"] });
    // Once it matches the new one, it goes, with the folders left empty.
    fs.copyFileSync(path.join(home, "data", "app", "settings.env"), settings);
    expect(moveHome({ from: old, to: home, state, cloudOnly: noCloud })).toEqual({ home, status: "none", left: [] });
    expect(fs.readdirSync(old)).toEqual(["LISEZ-MOI.txt"]);
    expect(fs.readFileSync(path.join(old, "LISEZ-MOI.txt"), "utf8")).not.toContain("restés ici");
  });

  it("never touches the database folder, and never follows a link to another place", () => {
    const { profile, old, home, local } = tempProfile();
    oldInstall(old);
    const db = fakeDatabase(path.join(old, "data", "db"));
    expect(moveHome({ from: old, to: home, state: moveStateFile(local), cloudOnly: noCloud }).status).toBe("moved");
    expect(snapshot(path.join(old, "data", "db"))).toEqual(db); // moveDatabase moves it, Career OS closed
    expect(fs.existsSync(path.join(home, "data", "db"))).toBe(false);
    expect(fs.readdirSync(old).sort()).toEqual(["LISEZ-MOI.txt", "data"]);

    const other = tempProfile();
    oldInstall(other.old);
    const archives = path.join(profile, "Archives");
    put(archives, "vieux CV.pdf", "x");
    fs.symlinkSync(archives, path.join(other.old, "documents", "Archives"), "junction");
    const result = moveHome({ from: other.old, to: other.home, state: moveStateFile(other.local), cloudOnly: noCloud });
    expect(result).toMatchObject({ home: other.old, status: "failed" });
    expect(result.detail).toMatch(/Archives est un lien/);
    expect(fs.readFileSync(path.join(archives, "vieux CV.pdf"), "utf8")).toBe("x");
    expect(fs.existsSync(path.join(other.old, "data", "app", "settings.env"))).toBe(true);
    expect(fs.existsSync(other.home)).toBe(false);
  });

  it("does nothing when both names lead to the same folder (another spelling, a link)", () => {
    const { profile, home, local } = tempProfile();
    const content = oldInstall(home);
    const state = moveStateFile(local);
    expect(moveHome({ from: home, to: home, state })).toEqual({ home, status: "none" });
    if (process.platform === "win32") expect(moveHome({ from: home.toUpperCase(), to: home, state }).status).toBe("none");
    const link = path.join(profile, "lien");
    fs.symlinkSync(home, link, "junction");
    expect(moveHome({ from: link, to: home, state }).status).toBe("none");
    expect(moveHome({ from: home, to: link, state }).status).toBe("none");
    expect(snapshot(home)).toEqual(content);
  });
});
