"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { appUpdateStatusAction, installAppUpdateAction } from "@/app/actions/app-update";
import { CareerOsMark } from "@/components/app/logo";

/** « Plus tard »: the offer comes back a day later (or at the next check that finds a newer version after that). */
const LATER_KEY = "careeros.update.later";
const LATER_MS = 24 * 60 * 60_000;
/** First check once the page has settled, then every 6 hours while it stays open (the server keeps the answer). */
const FIRST_CHECK_MS = 30_000;
const RECHECK_MS = 6 * 60 * 60_000;

function postponed() {
  try {
    const at = Number(localStorage.getItem(LATER_KEY));
    return Number.isFinite(at) && Date.now() - at < LATER_MS;
  } catch {
    return false;
  }
}

/**
 * Microsoft Store version: tells the user when a new version is published, and installs it in one click. The
 * launcher's window does the download and installation, Career OS stops meanwhile and reopens by itself; this page
 * waits for it and reloads.
 */
export function AppUpdate() {
  const t = useTranslations("app.update");
  const [updating, setUpdating] = useState(false);
  const [slow, setSlow] = useState(false);
  const offered = useRef(false);

  const install = useCallback(async () => {
    toast.dismiss("app-update");
    const toastId = toast.loading(t("starting"));
    const result = await installAppUpdateAction().catch((error: unknown) => ({ ok: false as const, error: error instanceof Error ? error.message : String(error) }));
    toast.dismiss(toastId);
    if (!result.ok) {
      toast.error(t("failed", { error: result.error }));
      return;
    }
    setUpdating(true);
  }, [t]);

  // Offer the update.
  useEffect(() => {
    if (updating) return;
    const check = async () => {
      if (offered.current || postponed()) return;
      const result = await appUpdateStatusAction().catch(() => null);
      if (!result?.ok || !result.data.available || offered.current || postponed()) return;
      offered.current = true;
      toast(t("title"), {
        id: "app-update",
        description: t("description"),
        duration: Infinity,
        action: { label: t("install"), onClick: () => void install() },
        cancel: {
          label: t("later"),
          onClick: () => {
            offered.current = false;
            try {
              localStorage.setItem(LATER_KEY, String(Date.now()));
            } catch {
              // private window: asked again at the next check
            }
          },
        },
      });
    };
    const first = setTimeout(() => void check(), FIRST_CHECK_MS);
    const again = setInterval(() => void check(), RECHECK_MS);
    return () => {
      clearTimeout(first);
      clearInterval(again);
    };
  }, [install, t, updating]);

  // While updating: wait for Career OS to stop, then to answer again (new version), and reload.
  useEffect(() => {
    if (!updating) return;
    let wentDown = false;
    let stopped = false;
    const started = Date.now();
    const timer = setInterval(async () => {
      if (stopped) return;
      let up = false;
      try {
        up = (await fetch("/api/health", { cache: "no-store" })).ok;
      } catch {
        up = false;
      }
      if (!up) wentDown = true;
      else if (wentDown) {
        stopped = true;
        window.location.reload();
        return;
      }
      if (Date.now() - started > 5 * 60_000) setSlow(true);
    }, 2000);
    return () => clearInterval(timer);
  }, [updating]);

  if (!updating) return null;
  return (
    <div role="status" aria-live="polite" className="fixed inset-0 z-[100] flex items-center justify-center bg-background/95 p-6 backdrop-blur-sm">
      <div className="flex max-w-md flex-col items-center gap-4 text-center">
        <CareerOsMark className="h-8" />
        <h2 className="heading-lg text-foreground">{t("overlayTitle")}</h2>
        <p className="copy-sm text-muted-foreground">{t("overlayBody")}</p>
        <p className="flex items-center gap-2 copy-sm text-foreground">
          <Loader2 className="size-4 animate-spin" /> {t("overlayWaiting")}
        </p>
        {slow && <p className="copy-xs text-muted-foreground">{t("overlaySlow")}</p>}
      </div>
    </div>
  );
}
