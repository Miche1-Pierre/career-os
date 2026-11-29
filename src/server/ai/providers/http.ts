/**
 * Shared plumbing for the providers reached over HTTP (OpenAI, compatible services, Ollama): reading streamed
 * answers, and turning HTTP failures into plain words the user can act on (in the user's language: `t`).
 */
import { AppError } from "@/server/context";
import type { AiT } from "../text";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Plain error for a failed call to `service` (« OpenAI », « Ollama », « Mistral »…). */
export function explainHttpError(t: AiT, service: string, status: number, body: string, model?: string | null): AppError {
  const text = body.slice(0, 2000);
  const fail = (message: string) => new AppError("UNAVAILABLE", message);
  if (/does not support tools|tools? (are|is) not supported|tool[_ ]?(use|calling|choice).{0,40}not supported|function calling is not (enabled|supported)/i.test(text)) {
    return fail(t("errors.http.toolsUnsupported"));
  }
  if (/insufficient_quota|credit balance|exceeded your current quota|insufficient (credit|funds|balance)|payment required|billing/i.test(text) || status === 402) {
    return fail(t("errors.http.noCredit", { service }));
  }
  if (status === 401 || status === 403 || /invalid[_ ]api[_ ]key|incorrect api key|unauthorized|authentication/i.test(text)) {
    return fail(t("errors.http.keyRefused", { service }));
  }
  if (status === 404 || /model[^.]{0,60}(not found|does not exist|not exist|unknown)|no such model|model_not_found|pull the model/i.test(text)) {
    return fail(model ? t("errors.http.modelUnavailable", { model, service }) : t("errors.http.notFound", { service }));
  }
  if (/context (length|window)|maximum context|too many tokens|prompt is too long|reduce the length/i.test(text)) {
    return fail(t("errors.http.contextTooLong"));
  }
  if (status === 429 || /rate.?limit/i.test(text)) return fail(t("errors.http.rateLimited", { service }));
  if (status >= 500) return fail(t("errors.http.serverError", { service, status }));
  const detail = extractErrorMessage(text);
  return fail(detail ? t("errors.http.refusedDetail", { service, status, detail }) : t("errors.http.refused", { service, status }));
}

/** Network failure (nothing answered) or timeout, in plain words. */
export function explainNetworkError(t: AiT, service: string, error: unknown, local = false): AppError {
  if (error instanceof AppError) return error;
  const message = error instanceof Error ? `${error.name} ${error.message} ${String((error as { cause?: unknown }).cause ?? "")}` : String(error);
  if (/abort/i.test(message) && !/timeout/i.test(message)) return new AppError("UNAVAILABLE", t("errors.stopped"));
  if (/timeout|timed out/i.test(message)) return new AppError("UNAVAILABLE", local ? t("errors.http.slowLocal", { service }) : t("errors.http.slow", { service }));
  if (local) return new AppError("UNAVAILABLE", t("errors.http.localDown", { service }));
  return new AppError("UNAVAILABLE", t("errors.http.unreachable", { service }));
}

function extractErrorMessage(text: string): string {
  try {
    const body = JSON.parse(text) as { error?: string | { message?: string }; message?: string };
    const raw = typeof body.error === "string" ? body.error : (body.error?.message ?? body.message ?? "");
    return raw.slice(0, 240);
  } catch {
    return text.trim().slice(0, 240);
  }
}

/** Reads a streamed body line by line (NDJSON, or server-sent events with `data:` lines). */
export async function* readLines(body: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const onAbort = () => void reader.cancel().catch(() => {});
  signal?.addEventListener("abort", onAbort);
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).replace(/\r$/, "");
        buffer = buffer.slice(nl + 1);
        if (line.trim()) yield line;
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) yield buffer;
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
}

/** Parses JSON that a model wrapped in ```json fences or surrounded with a sentence. */
export function parseJsonLoose(text: string, t: AiT): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new AppError("UNAVAILABLE", t("errors.unreadableResult"));
  }
}

/** Arguments of a tool call: models send a JSON string (OpenAI) or an object (Ollama). */
export function parseToolArguments(raw: unknown): Record<string, unknown> | string {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : raw;
  } catch {
    return raw;
  }
}

/** Abort signal that fires on the caller's signal or after `ms`. */
export function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}
