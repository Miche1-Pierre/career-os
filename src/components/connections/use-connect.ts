"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { startConnectionAction } from "@/app/actions/connections";
import { showActionError } from "@/hooks/use-action";
import type { ConnectionView } from "@/server/services/connections";

/** Channel the sign-in window (/api/connections/callback) speaks on when a connection is made. */
export const CONNECTIONS_CHANNEL = "career-os-connections";

export type ConnectionEvent = { type: "connected"; id: string; name: string; at: number } | { type: "failed"; at: number };

/**
 * Calls `onEvent` when a sign-in window reports back (BroadcastChannel; the storage event as a fallback), and
 * `onFocus` when the user comes back to this tab (the window may have been closed before it could report).
 */
export function useConnectionEvents(onEvent: (event: ConnectionEvent) => void, onFocus?: () => void) {
  const handler = useRef(onEvent);
  const focus = useRef(onFocus);
  useEffect(() => {
    handler.current = onEvent;
    focus.current = onFocus;
  });
  useEffect(() => {
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(CONNECTIONS_CHANNEL);
      channel.onmessage = (e) => handler.current(e.data as ConnectionEvent);
    } catch {
      // Old browsers: the storage event below.
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key !== CONNECTIONS_CHANNEL || !e.newValue || channel) return;
      try {
        handler.current(JSON.parse(e.newValue) as ConnectionEvent);
      } catch {
        // ignore
      }
    };
    const onWindowFocus = () => focus.current?.();
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", onWindowFocus);
    return () => {
      channel?.close();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", onWindowFocus);
    };
  }, []);
}

/**
 * Starts connecting an online tool: opens a window right away (so the browser does not block it), asks the server for
 * the sign-in address, then sends the window there. A public service is connected at once (the window closes).
 * `onWindowClosed` runs when the sign-in window is closed (it closes itself once connected): the page refreshes even
 * when the window could not report back.
 */
export function useStartConnection(onConnected?: (connection: ConnectionView) => void, onWindowClosed?: () => void) {
  const t = useTranslations("connections.settings");
  const tc = useTranslations("common");
  const [pending, setPending] = useState<string | null>(null);
  const closed = useRef(onWindowClosed);
  const watcher = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    closed.current = onWindowClosed;
  });
  useEffect(
    () => () => {
      if (watcher.current) clearInterval(watcher.current);
    },
    [],
  );

  /** Watches the sign-in window until it is closed (15 minutes at most, like the sign-in itself). */
  const watch = useCallback((win: Window) => {
    if (watcher.current) clearInterval(watcher.current);
    const started = Date.now();
    watcher.current = setInterval(() => {
      let gone = true;
      try {
        gone = win.closed;
      } catch {
        gone = false;
      }
      if (gone || Date.now() - started > 15 * 60_000) {
        if (watcher.current) clearInterval(watcher.current);
        watcher.current = null;
        if (gone) closed.current?.();
      }
    }, 1000);
  }, []);

  const start = useCallback(
    async (input: { preset?: string; url?: string; connectionId?: string }, key: string) => {
      const win = window.open("", "_blank", "popup,width=520,height=720");
      if (win) {
        try {
          win.document.title = "Career OS";
          win.document.body.style.cssText = "font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:90vh;color:#57534e";
          win.document.body.textContent = "…";
        } catch {
          // The window is not ours to write in: it only gets an address below.
        }
      }
      setPending(key);
      try {
        const result = await startConnectionAction(input);
        if (!result.ok) {
          win?.close();
          showActionError(result.error, result.code, tc);
          return;
        }
        if ("connection" in result.data) {
          win?.close();
          toast.success(t("connectedToast", { name: result.data.connection.name }));
          onConnected?.(result.data.connection);
          return;
        }
        const address = result.data.authorizationUrl;
        if (win && !win.closed) {
          win.opener = null;
          win.location.href = address;
          watch(win);
          toast.message(t("waiting"), { id: "connection-waiting" });
        } else {
          toast.error(t("popupBlocked"), { action: { label: t("connect"), onClick: () => window.open(address, "_blank", "noopener") } });
        }
      } catch (error) {
        win?.close();
        showActionError(error instanceof Error ? error.message : String(error), "INTERNAL", tc);
      } finally {
        setPending(null);
      }
    },
    [onConnected, t, tc, watch],
  );

  return { start, pending };
}
