import { lookup } from "node:dns/promises";
import net from "node:net";
import { AppError } from "@/server/context";

/**
 * SSRF-safe fetch for URL imports: http(s) only, public IPs only (checked on every redirect),
 * bounded size and time, allow-listed content types.
 *
 * Failures are AppErrors whose `details.reason` says what happened (SafeFetchFailure), so a caller can show its own
 * message. Messages never contain the address itself (at most its host): some addresses are secrets.
 */
const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

/** Why a safe fetch failed (AppError `details.reason`). */
export type SafeFetchFailure = "INVALID_URL" | "BLOCKED" | "UNRESOLVED" | "UNREACHABLE" | "TIMEOUT" | "HTTP" | "TYPE" | "TOO_LARGE" | "REDIRECTS";

const fail = (code: AppError["code"], message: string, reason: SafeFetchFailure, status?: number) => new AppError(code, message, { reason, status });

/** Reason and HTTP status of a failed safeFetch (null for any other error). */
export function safeFetchFailure(error: unknown): { reason: SafeFetchFailure; status?: number } | null {
  if (!(error instanceof AppError) || !error.details || typeof error.details !== "object") return null;
  const details = error.details as { reason?: SafeFetchFailure; status?: number };
  return details.reason ? { reason: details.reason, status: details.status } : null;
}

function isPrivateIPv4(ip: string) {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateIPv6(ip: string) {
  const v = ip.toLowerCase();
  if (v === "::1" || v === "::") return true;
  if (v.startsWith("fe80") || v.startsWith("fc") || v.startsWith("fd")) return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
  if (mapped) return isPrivateIPv4(mapped[1]);
  return false;
}

export function isPrivateAddress(ip: string) {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  if (net.isIPv6(ip)) return isPrivateIPv6(ip);
  return true;
}

async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw fail("VALIDATION", "Invalid URL", "INVALID_URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw fail("VALIDATION", "Only http(s) URLs can be imported", "INVALID_URL");
  if (url.username || url.password) throw fail("VALIDATION", "URLs with credentials are not allowed", "INVALID_URL");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) {
    throw fail("FORBIDDEN", "Local addresses cannot be imported", "BLOCKED");
  }
  const addresses = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addresses.length) throw fail("VALIDATION", `Cannot resolve ${host}`, "UNRESOLVED");
  if (addresses.some((a) => isPrivateAddress(a.address))) throw fail("FORBIDDEN", "Private network addresses cannot be imported", "BLOCKED");
  return url;
}

const ALLOWED_TYPES = ["text/html", "application/xhtml+xml", "text/plain", "application/pdf", "application/json", "application/ld+json", "text/markdown"];
const DEFAULT_ACCEPT = "text/html,application/xhtml+xml,application/pdf;q=0.9,text/plain;q=0.8,*/*;q=0.5";

export interface FetchedResource {
  finalUrl: string;
  contentType: string;
  body: Buffer;
  status: number;
}

export interface SafeFetchOptions {
  maxBytes?: number;
  /** Whole download (each redirect included). */
  timeoutMs?: number;
  /** Accepted content types; null accepts any (the caller checks the body itself). */
  allowedTypes?: string[] | null;
  accept?: string;
}

export async function safeFetch(raw: string, options: SafeFetchOptions = {}): Promise<FetchedResource> {
  const maxBytes = options.maxBytes ?? MAX_BYTES;
  const allowedTypes = options.allowedTypes === undefined ? ALLOWED_TYPES : options.allowedTypes;
  const deadline = Date.now() + (options.timeoutMs ?? TIMEOUT_MS);
  let current = await assertPublicUrl(raw);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(1, deadline - Date.now()));
    let response: Response;
    try {
      response = await fetch(current, {
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 CareerOS/1.0",
          accept: options.accept ?? DEFAULT_ACCEPT,
          "accept-language": "fr-FR,fr;q=0.9,en;q=0.8",
        },
      });
    } catch (error) {
      clearTimeout(timer);
      if (controller.signal.aborted) throw fail("UNAVAILABLE", "The site took too long to answer", "TIMEOUT");
      throw fail("UNAVAILABLE", `Could not fetch the page (${error instanceof Error ? error.message : "network error"})`, "UNREACHABLE");
    }
    if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
      clearTimeout(timer);
      current = await assertPublicUrl(new URL(response.headers.get("location")!, current).toString());
      continue;
    }
    const contentType = (response.headers.get("content-type") ?? "text/html").split(";")[0].trim().toLowerCase();
    if (allowedTypes && !allowedTypes.includes(contentType)) {
      clearTimeout(timer);
      throw fail("VALIDATION", `Unsupported content type: ${contentType}`, "TYPE");
    }
    const declared = Number(response.headers.get("content-length") ?? 0);
    if (declared > maxBytes) {
      clearTimeout(timer);
      controller.abort();
      throw fail("VALIDATION", "Page too large to import", "TOO_LARGE");
    }
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    if (reader) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxBytes) {
            controller.abort();
            throw fail("VALIDATION", "Page too large to import", "TOO_LARGE");
          }
          chunks.push(value);
        }
      } catch (error) {
        clearTimeout(timer);
        if (error instanceof AppError) throw error;
        if (controller.signal.aborted) throw fail("UNAVAILABLE", "The site took too long to answer", "TIMEOUT");
        throw fail("UNAVAILABLE", "The download was interrupted", "UNREACHABLE");
      }
    }
    clearTimeout(timer);
    if (response.status >= 400) {
      throw fail(
        "UNAVAILABLE",
        response.status === 401 || response.status === 403 || response.status === 999
          ? `The site refused access (${response.status}). It probably requires a login — copy the text of the page and paste it instead.`
          : `The site answered ${response.status}`,
        "HTTP",
        response.status,
      );
    }
    return { finalUrl: current.toString(), contentType, body: Buffer.concat(chunks), status: response.status };
  }
  throw fail("UNAVAILABLE", "Too many redirects", "REDIRECTS");
}
