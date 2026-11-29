"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Briefcase, FileDown, FileText, Sun, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQuickImport } from "@/components/app/quick-import";

/** What the home page knows of a newcomer (no own application yet). */
export interface StartState {
  documents: number;
  demo: boolean;
}

const HIDDEN_KEY = "careeros.startHint.hidden";
const listeners = new Set<() => void>();
/** Closed during this visit (also when the browser blocks storage). */
let hiddenNow = false;

function readHidden(): boolean {
  if (hiddenNow) return true;
  try {
    return window.localStorage.getItem(HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

function hide() {
  hiddenNow = true;
  try {
    window.localStorage.setItem(HIDDEN_KEY, "1");
  } catch {
    // Storage blocked: hidden for this visit only.
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

type Item = "demo" | "import" | "documents" | "today";

/**
 * « Par où commencer ? » on the home page right after the welcome: three first things to do, each one a click away.
 * Shown until the first own application exists, or until « Masquer » (remembered in this browser).
 */
export function StartHint({ state }: { state: StartState }) {
  const t = useTranslations("home.start");
  const { open: openImport } = useQuickImport();
  // Hidden on the server and until the browser says otherwise: no flash of a hint the person already closed.
  const hidden = useSyncExternalStore(subscribe, readHidden, () => true);
  if (hidden) return null;

  const items = ([state.demo && "demo", "import", state.documents === 0 && "documents", "today"] as const).filter((x): x is Item => Boolean(x)).slice(0, 3);
  const icon = { demo: Briefcase, import: FileDown, documents: FileText, today: Sun } as const;
  const action = (item: Item) => {
    const label = t(`${item}.action`);
    if (item === "import")
      return (
        <Button size="sm" variant="outline" onClick={() => openImport()}>
          {label}
        </Button>
      );
    const href = { demo: "/applications", documents: "/documents", today: "/today" }[item];
    return (
      <Button size="sm" variant="outline" asChild>
        <Link href={href}>{label}</Link>
      </Button>
    );
  };

  return (
    <section aria-labelledby="start-hint-title" className="rounded-2xl border border-border bg-background p-4">
      <div className="mb-1 flex items-center gap-2">
        <h2 id="start-hint-title" className="heading-sm text-foreground">
          {t("title")}
        </h2>
        <Button size="icon-xs" variant="ghost" onClick={hide} aria-label={t("hide")} title={t("hide")} className="ml-auto">
          <X />
        </Button>
      </div>
      <ol className="divide-y divide-separator">
        {items.map((item) => {
          const Icon = icon[item];
          return (
            <li key={item} className="flex flex-col gap-2 py-3 last:pb-0 sm:flex-row sm:items-center sm:gap-3">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-highlight-50 text-highlight-700" aria-hidden>
                  <Icon className="size-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">{t(`${item}.title`)}</p>
                  <p className="copy-xs text-muted-foreground">{t(`${item}.text`)}</p>
                </div>
              </div>
              <div className="pl-10 sm:pl-0">{action(item)}</div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
