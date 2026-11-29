"use client";

import { useTranslations } from "next-intl";
import { useAppData } from "@/components/app/app-data";
import { formatInstant } from "@/lib/dates";
import type { AuditLog } from "@/server/db/schema";

const FIELDS = ["status", "nextFollowUpAt", "deadline", "organizationId", "appliedAt", "priority", "tags"] as const;
const ACTIONS = [
  "CREATE",
  "UPDATE",
  "DELETE",
  "PURGE",
  "RESTORE",
  "ARCHIVE",
  "UNARCHIVE",
  "STATUS_CHANGE",
  "RENAME",
  "CAPTURE",
  "ANALYSIS",
  "ANALYSIS_SUBMITTED",
  "CLEAR_ANALYSIS",
  "ATTACH_DOCUMENT",
  "DETACH_DOCUMENT",
  "NEW_VERSION",
  "EDIT_VERSION",
  "DELETE_VERSION",
  "LINK_CONTACT",
  "UNLINK_CONTACT",
  "LOG_EVENT",
  "EDIT_EVENT",
  "DELETE_EVENT",
  "FOLLOW_UP",
  "SCHEDULE_FOLLOW_UP",
  "REORDER",
] as const;
const isOneOf = <T extends string>(list: readonly T[], value: string): value is T => (list as readonly string[]).includes(value);
const ACTORS = ["USER", "CLAUDE", "AI", "RULE", "SYSTEM", "IMPORT", "API"] as const;

function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "∅";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "∅";
  if (typeof value === "object") return JSON.stringify(value).slice(0, 80);
  return String(value).slice(0, 120);
}

export function DetailHistory({ audit }: { audit: AuditLog[] }) {
  const t = useTranslations();
  const { timezone, dateLocale, userName } = useAppData();
  if (!audit.length) return <p className="text-sm text-muted-foreground">{t("applications.history.empty")}</p>;
  return (
    <ol className="space-y-2">
      {audit.map((a) => {
        const who = a.actor === "USER" ? userName || t("labels.actor.USER") : isOneOf(ACTORS, a.actor) ? t(`labels.actor.${a.actor}`) : a.actor;
        return (
          <li key={a.id} className="rounded-xl border border-separator bg-background px-3 py-2 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span>
                <span className="font-medium">{who}</span> <span className="text-muted-foreground">{isOneOf(ACTIONS, a.action) ? t(`applications.history.actions.${a.action}`) : a.action.toLowerCase().replace(/_/g, " ")}</span>
                {a.summary && <span className="text-muted-foreground"> — {a.summary}</span>}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">{formatInstant(a.createdAt, { timeZone: timezone, locale: dateLocale })}</span>
            </div>
            {a.changes.length > 0 && (
              <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                {a.changes.map((c, i) => (
                  <li key={i}>
                    {t.rich("applications.history.change", {
                      field: isOneOf(FIELDS, c.field) ? t(`applications.history.fields.${c.field}`) : c.field,
                      from: show(c.from),
                      to: show(c.to),
                      b: (chunks) => <span className="font-medium text-foreground/80">{chunks}</span>,
                    })}
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}
