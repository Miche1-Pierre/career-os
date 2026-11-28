/**
 * Shared plumbing for the providers reached over HTTP (OpenAI, compatible services, Ollama): reading streamed
 * answers, and turning HTTP failures into plain French the user can act on.
 */
import { AppError } from "@/server/context";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const TOOLS_UNSUPPORTED_MESSAGE =
  "Ce modèle ne sait pas utiliser les outils de Career OS (chercher, créer, mettre à jour). Choisis un modèle marqué « recommandé » dans Paramètres → Assistant IA.";

/** Plain-French error for a failed call to `service` (« OpenAI », « Ollama », « Mistral »…). */
export function explainHttpError(service: string, status: number, body: string, model?: string | null): AppError {
  const text = body.slice(0, 2000);
  if (/does not support tools|tools? (are|is) not supported|tool[_ ]?(use|calling|choice).{0,40}not supported|function calling is not (enabled|supported)/i.test(text)) {
    return new AppError("UNAVAILABLE", TOOLS_UNSUPPORTED_MESSAGE);
  }
  if (/insufficient_quota|credit balance|exceeded your current quota|insufficient (credit|funds|balance)|payment required|billing/i.test(text) || status === 402) {
    return new AppError("UNAVAILABLE", `Plus de crédit sur ton compte ${service}. Ajoute du crédit sur son site, ou choisis un autre assistant dans Paramètres → Assistant IA.`);
  }
  if (status === 401 || status === 403 || /invalid[_ ]api[_ ]key|incorrect api key|unauthorized|authentication/i.test(text)) {
    return new AppError("UNAVAILABLE", `${service} refuse la clé : vérifie qu'elle est complète et toujours active, puis colle-la à nouveau dans Paramètres → Assistant IA.`);
  }
  if (status === 404 || /model[^.]{0,60}(not found|does not exist|not exist|unknown)|no such model|model_not_found|pull the model/i.test(text)) {
    return new AppError("UNAVAILABLE", model ? `Le modèle « ${model} » n'est pas disponible chez ${service} : choisis-en un autre dans Paramètres → Assistant IA.` : `${service} ne trouve pas ce qui est demandé (erreur 404) : vérifie l'adresse et le modèle dans Paramètres → Assistant IA.`);
  }
  if (/context (length|window)|maximum context|too many tokens|prompt is too long|reduce the length/i.test(text)) {
    return new AppError("UNAVAILABLE", "La conversation est devenue trop longue pour ce modèle : commence une nouvelle conversation.");
  }
  if (status === 429 || /rate.?limit/i.test(text)) {
    return new AppError("UNAVAILABLE", `${service} est très sollicité ou ta limite d'utilisation est atteinte : réessaie dans une minute.`);
  }
  if (status >= 500) return new AppError("UNAVAILABLE", `${service} a un souci de son côté (erreur ${status}). Réessaie dans un instant.`);
  const detail = extractErrorMessage(text);
  return new AppError("UNAVAILABLE", `${service} a refusé la demande (erreur ${status})${detail ? ` : ${detail}` : "."}`);
}

/** Network failure (nothing answered) or timeout, in plain words. */
export function explainNetworkError(service: string, error: unknown, local = false): AppError {
  if (error instanceof AppError) return error;
  const message = error instanceof Error ? `${error.name} ${error.message} ${String((error as { cause?: unknown }).cause ?? "")}` : String(error);
  if (/abort/i.test(message) && !/timeout/i.test(message)) return new AppError("UNAVAILABLE", "Arrêté.");
  if (/timeout|timed out/i.test(message)) {
    return new AppError("UNAVAILABLE", local ? `${service} met trop de temps à répondre : le premier message charge le modèle, réessaie. Si ça dure, choisis un modèle plus léger.` : `${service} met trop de temps à répondre. Réessaie dans un instant.`);
  }
  if (local) return new AppError("UNAVAILABLE", `${service} ne répond pas sur cet ordinateur : lance-le (il démarre en général avec Windows), puis réessaie.`);
  return new AppError("UNAVAILABLE", `Impossible de joindre ${service} : vérifie ta connexion internet, puis réessaie.`);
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
export function parseJsonLoose(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new AppError("UNAVAILABLE", "L'assistant n'a pas renvoyé de résultat lisible. Réessaie.");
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
