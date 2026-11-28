/** How backups are described to the user (Settings → Données et sauvegardes). Pure and client-safe. */

export type BackupKind = "auto" | "manual" | "pre-restore";

export interface BackupEntry {
  name: string;
  size: number;
  createdAt: string | Date;
  kind: string;
}

const LABEL: Record<BackupKind, string> = {
  auto: "automatique",
  manual: "faite par toi",
  "pre-restore": "avant une restauration",
};

/** Kind of a backup file from its name (career-os-<kind>-YYYYMMDD-HHMMSS.json.gz); null for anything else. */
export function backupKindOf(name: string): BackupKind | null {
  const m = /^career-os-(auto|manual|pre-restore)-\d{8}-\d{6}\.json\.gz$/.exec(name);
  return m ? (m[1] as BackupKind) : null;
}

/** « automatique », « faite par toi », « avant une restauration ». Older lists said "pre" for the last one. */
export function backupLabel(kind: string): string {
  if (kind === "pre") return LABEL["pre-restore"];
  return LABEL[kind as BackupKind] ?? "sauvegarde";
}

/** The backups the user can restore from the app (database dumps made by the technical scripts are left out). */
export function restorableBackups<T extends BackupEntry>(backups: T[]): T[] {
  return backups.filter((b) => b.kind === "auto" || b.kind === "manual" || b.kind === "pre-restore" || b.kind === "pre");
}

/** « Career OS sauvegarde automatiquement toutes tes données chaque jour » and variants, from AUTO_BACKUP_HOURS. */
export function backupScheduleText(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return "Les sauvegardes automatiques sont désactivées sur cet ordinateur.";
  if (hours === 24) return "Career OS sauvegarde automatiquement toutes tes données chaque jour.";
  if (hours > 24 && hours % 24 === 0) return `Career OS sauvegarde automatiquement toutes tes données tous les ${hours / 24} jours.`;
  return `Career OS sauvegarde automatiquement toutes tes données toutes les ${hours} heures.`;
}

/** Date and time of a backup, as people say it: « 28 novembre 2026 à 14:05 ». */
export function backupDateText(date: string | Date, timeZone = "Europe/Paris", locale = "fr-FR"): string {
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "";
  const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone }).format(d);
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(d);
  return `${day} à ${time}`;
}
