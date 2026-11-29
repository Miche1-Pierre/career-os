"use client";

import { useTranslations } from "next-intl";
import { AlertCircle, CheckCircle2, CircleDot, Loader2, Sparkles } from "lucide-react";
import type { InboxKind, InboxStatus } from "@/lib/constants";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<InboxStatus, { className: string; icon: React.ReactNode }> = {
  NEW: { className: "bg-muted text-muted-foreground", icon: <CircleDot className="size-3" /> },
  QUEUED: { className: "bg-highlight-50 text-highlight-700", icon: <Loader2 className="size-3 animate-spin" /> },
  PROCESSING: { className: "bg-highlight-50 text-highlight-700", icon: <Loader2 className="size-3 animate-spin" /> },
  READY: { className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300", icon: <Sparkles className="size-3" /> },
  CONVERTED: { className: "bg-muted text-muted-foreground", icon: <CheckCircle2 className="size-3" /> },
  ARCHIVED: { className: "bg-muted text-muted-foreground", icon: null },
  FAILED: { className: "bg-warning-50 text-warning-700", icon: <AlertCircle className="size-3" /> },
};

export function InboxStatusBadge({ status }: { status: InboxStatus }) {
  const t = useTranslations("inbox");
  const m = STATUS_STYLE[status];
  return <span className={cn("inline-flex h-5 items-center gap-1 rounded-lg px-1.5 text-xs font-medium whitespace-nowrap", m.className)}>{m.icon}{t(`status.${status}`)}</span>;
}

export function InboxKindBadge({ kind }: { kind: InboxKind }) {
  const tl = useTranslations("labels");
  return <span className="inline-flex h-5 items-center rounded-lg border border-border px-1.5 text-xs font-medium whitespace-nowrap text-muted-foreground">{tl(`inboxKind.${kind}`)}</span>;
}
