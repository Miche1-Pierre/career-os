/** Kinds of backups and which ones can be restored (Settings → Données et sauvegardes words them). Pure and client-safe. */

export type BackupKind = "auto" | "manual" | "pre-restore";

export interface BackupEntry {
  name: string;
  size: number;
  createdAt: string | Date;
  kind: string;
}

/** Kind of a backup file from its name (career-os-<kind>-YYYYMMDD-HHMMSS.json.gz); null for anything else. */
export function backupKindOf(name: string): BackupKind | null {
  const m = /^career-os-(auto|manual|pre-restore)-\d{8}-\d{6}\.json\.gz$/.exec(name);
  return m ? (m[1] as BackupKind) : null;
}

/** The backups the user can restore from the app (database dumps made by the technical scripts are left out; older lists said "pre" for "pre-restore"). */
export function restorableBackups<T extends BackupEntry>(backups: T[]): T[] {
  return backups.filter((b) => b.kind === "auto" || b.kind === "manual" || b.kind === "pre-restore" || b.kind === "pre");
}
