/**
 * "Ouvrir le dossier": shows the documents library in the computer's file explorer. Only when Career OS runs on the
 * user's own computer (not in a container) and the page is opened from that same computer (localhost): elsewhere a
 * window would open on a machine nobody is looking at. The folder is always the library itself, never a path from the
 * request, and the program is started without a shell.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { AppError } from "@/server/context";
import { storageConfig } from "@/server/storage";

export interface OpenCommand {
  command: string;
  args: string[];
}

/** The file explorer of each system, given the folder's absolute path. Null where there is none to start. */
export function openFolderCommand(platform: NodeJS.Platform, folder: string): OpenCommand | null {
  if (!folder) return null;
  switch (platform) {
    case "win32":
      // Explorer wants backslashes; a forward-slash path opens "Documents" instead.
      return { command: "explorer.exe", args: [path.win32.normalize(folder)] };
    case "darwin":
      return { command: "open", args: [folder] };
    case "linux":
    case "freebsd":
    case "openbsd":
      return { command: "xdg-open", args: [folder] };
    default:
      return null;
  }
}

/** Host of the address the page was opened with is this computer (localhost, 127.x, ::1). */
export function isLoopbackHost(hostHeader: string | null | undefined): boolean {
  if (!hostHeader) return false;
  const h = hostHeader.trim().toLowerCase();
  const name = h.startsWith("[") ? h.slice(1, h.indexOf("]")) : h.split(":")[0];
  return name === "localhost" || name.endsWith(".localhost") || name === "::1" || /^127\.\d+\.\d+\.\d+$/.test(name);
}

const inContainer = () => {
  try {
    return existsSync("/.dockerenv");
  } catch {
    return false;
  }
};

/** Whether the "Ouvrir le dossier" button makes sense for this request. */
export function canOpenLibraryFolder(hostHeader: string | null | undefined, options: { platform?: NodeJS.Platform; docker?: boolean } = {}): boolean {
  const platform = options.platform ?? process.platform;
  const docker = options.docker ?? inContainer();
  return !docker && isLoopbackHost(hostHeader) && openFolderCommand(platform, storageConfig.documentsRoot) !== null;
}

/** Opens the documents library in the file explorer (creating it first when missing). */
export async function openLibraryFolder(hostHeader: string | null | undefined): Promise<void> {
  if (!canOpenLibraryFolder(hostHeader)) throw new AppError("FORBIDDEN", "Le dossier ne peut s'ouvrir que sur l'ordinateur où Career OS est installé.");
  const folder = storageConfig.documentsRoot;
  await fs.mkdir(folder, { recursive: true });
  const cmd = openFolderCommand(process.platform, folder);
  if (!cmd) throw new AppError("UNAVAILABLE", "Impossible d'ouvrir le dossier sur cet ordinateur.");
  await new Promise<void>((resolve, reject) => {
    const child = spawn(cmd.command, cmd.args, { detached: true, stdio: "ignore", windowsHide: false });
    // Explorer exits with 1 even when it opened the window: only a failure to start counts.
    child.once("error", () => reject(new AppError("UNAVAILABLE", "Impossible d'ouvrir le dossier sur cet ordinateur.")));
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

export type LibraryLocation = { inDocuments: true; folder: string | null } | { inDocuments: false };

/**
 * Where the library is, said simply: inside the user's Documents folder (directly, or the one OneDrive keeps) and
 * under which folder ("CareerOS"), or somewhere else (a folder chosen at install, a container).
 */
export function libraryLocation(root: string, home: string): LibraryLocation {
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
  const r = norm(root);
  const h = norm(home);
  if (!h || !r.toLowerCase().startsWith(`${h.toLowerCase()}/`)) return { inDocuments: false };
  const rest = r.slice(h.length + 1).split("/").filter(Boolean);
  const i = rest.findIndex((s) => /^(documents|mes documents)$/i.test(s));
  if (i < 0 || i > 1 || (i === 1 && !/^onedrive/i.test(rest[0]))) return { inDocuments: false };
  return { inDocuments: true, folder: rest[i + 1] ?? null };
}
