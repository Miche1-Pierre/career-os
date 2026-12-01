import { describe, expect, it } from "vitest";
import { cacheIsFresh, CHECK_EVERY_MS, packageVersionFromPath, parseUpdateCheck, RETRY_AFTER_MS, storeLauncher, type UpdateCache } from "@/server/services/app-update";

describe("Updates of the Microsoft Store version", () => {
  it("reads the installed version from the package folder", () => {
    expect(packageVersionFromPath("C:\\Program Files\\WindowsApps\\TaskForceProject.CareerOS_0.1.14.0_x64__9bkwj5xgjqyyy\\CareerOS.exe")).toBe("0.1.14.0");
    expect(packageVersionFromPath("C:/Program Files/WindowsApps/TaskForceProject.CareerOS_0.1.15.0_x64__9bkwj5xgjqyyy/node/node.exe")).toBe("0.1.15.0");
    expect(packageVersionFromPath("C:\\Users\\camille\\AppData\\Local\\CareerOS\\node\\node.exe")).toBeNull();
  });

  it("reads the launcher's answer", () => {
    expect(parseUpdateCheck('{"ok":true,"updates":1,"mandatory":false,"silent":true}\r\n')).toEqual({ ok: true, updates: 1, error: null });
    expect(parseUpdateCheck('{"ok":true,"updates":0,"mandatory":false,"silent":false}')).toEqual({ ok: true, updates: 0, error: null });
    expect(parseUpdateCheck('{"ok":false,"error":"no identity (0x803F6101)"}')).toEqual({ ok: false, updates: 0, error: "no identity (0x803F6101)" });
    expect(parseUpdateCheck("")).toMatchObject({ ok: false, updates: 0 });
    expect(parseUpdateCheck("{not json")).toMatchObject({ ok: false });
  });

  it("asks the Store at most every 6 hours, an hour after a failure, and again once the version changed", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    const at = (msAgo: number, extra: Partial<UpdateCache> = {}): UpdateCache => ({ version: "0.1.15.0", checkedAt: new Date(now - msAgo).toISOString(), available: false, error: null, ...extra });
    expect(cacheIsFresh(null, "0.1.15.0", now)).toBe(false);
    expect(cacheIsFresh(at(CHECK_EVERY_MS - 60_000), "0.1.15.0", now)).toBe(true);
    expect(cacheIsFresh(at(CHECK_EVERY_MS + 60_000), "0.1.15.0", now)).toBe(false);
    expect(cacheIsFresh(at(RETRY_AFTER_MS - 60_000, { error: "offline" }), "0.1.15.0", now)).toBe(true);
    expect(cacheIsFresh(at(RETRY_AFTER_MS + 60_000, { error: "offline" }), "0.1.15.0", now)).toBe(false);
    expect(cacheIsFresh(at(60_000, { available: true }), "0.1.16.0", now)).toBe(false);
    expect(cacheIsFresh(at(-60_000), "0.1.15.0", now)).toBe(false);
  });

  it("offers nothing outside the Microsoft Store version", () => {
    expect(storeLauncher()).toBeNull();
  });
});
