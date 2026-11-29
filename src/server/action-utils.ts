import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { AppError, errorMessage } from "./context";

/**
 * `code`: the AppError code, `INVALID_INPUT` for a form value the schema refused, `INTERNAL` for anything unexpected
 * (the UI then shows a plain sentence and keeps the raw message as a detail).
 */
export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string; code?: string };

const isSchemaError = (error: unknown) => !!error && typeof error === "object" && "issues" in error && Array.isArray((error as { issues: unknown }).issues);

/** Runs a mutation for a Server Action: returns a serializable result and refreshes the UI. */
export async function runAction<T>(fn: () => Promise<T>, options: { revalidate?: boolean } = {}): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    if (options.revalidate !== false) revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (error) {
    unstable_rethrow(error);
    if (!(error instanceof AppError)) console.error("[action]", error);
    return { ok: false, error: errorMessage(error), code: error instanceof AppError ? error.code : isSchemaError(error) ? "INVALID_INPUT" : "INTERNAL" };
  }
}
