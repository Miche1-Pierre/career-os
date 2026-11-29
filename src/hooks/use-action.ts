"use client";

import { useCallback, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { ActionResult } from "@/server/action-utils";

/**
 * Error toast of a failed action, in plain words: a refused form value or an unexpected failure get a sentence, the
 * raw message stays as a small detail. The same failure shown twice updates one toast instead of stacking.
 */
export function showActionError(error: string, code: string | undefined, t: (key: "errorInvalid" | "errorGeneric") => string) {
  const plain = code === "INVALID_INPUT" ? t("errorInvalid") : code === "INTERNAL" ? t("errorGeneric") : null;
  toast.error(plain ?? error, { id: `action-error:${plain ?? error}`, description: plain ? error : undefined, duration: 6000 });
}

/** Calls a Server Action inside a transition, with toasts for success / errors. */
export function useAction() {
  const t = useTranslations("common");
  const [pending, startTransition] = useTransition();
  const run = useCallback(
    <T>(action: () => Promise<ActionResult<T>>, options: { success?: string | ((data: T) => string); onSuccess?: (data: T) => void; onError?: (error: string) => void } = {}) =>
      new Promise<ActionResult<T>>((resolve) => {
        startTransition(async () => {
          try {
            const result = await action();
            if (result.ok) {
              const message = typeof options.success === "function" ? options.success(result.data) : options.success;
              if (message) toast.success(message, { id: `action-success:${message}` });
              options.onSuccess?.(result.data);
            } else {
              showActionError(result.error, result.code, t);
              options.onError?.(result.error);
            }
            resolve(result);
          } catch (error) {
            // The server could not be reached (app stopped, connection lost…).
            const message = error instanceof Error ? error.message : String(error);
            showActionError(message, "INTERNAL", t);
            options.onError?.(message);
            resolve({ ok: false, error: message });
          }
        });
      }),
    [t],
  );
  return { run, pending };
}
