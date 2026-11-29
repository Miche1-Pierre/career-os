/**
 * Claude subscription usage (5-hour and weekly windows) for the indicator in the sidebar.
 * On the host (npm run dev) it is read directly with the local Claude Code login; in Docker it goes through the
 * host bridge, because the container's long-lived token is not allowed to read usage.
 */
import { readClaudeUsage } from "../../../bridge/claude-runner.mjs";
import { inDocker } from "./runtime";
import { activeProviderId } from "./connection";
import { aiT, type AiT } from "./text";

export interface UsageWindow {
  utilization: number;
  resetsAt: string | null;
}

export type ClaudeUsage =
  | { available: true; fiveHour: UsageWindow | null; sevenDay: UsageWindow | null; plan: string | null; fetchedAt: string }
  | { available: false; reason: string; apiKey?: boolean };

const cache = globalThis as unknown as { __careerOsUsage?: { at: number; value: Loaded }; __careerOsUsageGood?: { at: number; value: Loaded } };
const TTL_MS = 120_000;
/** A failed refresh (the usage API rate-limits with 429) keeps showing the last good value this long. */
const STALE_OK_MS = 30 * 60_000;

export async function getClaudeUsage(options: { fresh?: boolean } = {}): Promise<ClaudeUsage> {
  const t = await aiT();
  // Only the Claude subscription has a quota to show; keys are billed on the provider's site.
  const provider = activeProviderId();
  if (provider !== "claude-code") return { available: false, apiKey: provider === "anthropic", reason: t("usage.onlySubscription") };
  const hit = cache.__careerOsUsage;
  if (!options.fresh && hit && Date.now() - hit.at < TTL_MS) return withReason(hit.value, t);
  let value = await load();
  const good = cache.__careerOsUsageGood;
  const rateLimited = !value.available && /\b429\b/.test(value.reason);
  if (rateLimited) value = { available: false, reason: "", code: "rateLimited" };
  if (value.available) cache.__careerOsUsageGood = { at: Date.now(), value };
  else if (good && Date.now() - good.at < STALE_OK_MS) value = good.value;
  // Rate-limited: wait 10 minutes before asking again.
  cache.__careerOsUsage = { at: rateLimited ? Date.now() + 10 * 60_000 - TTL_MS : Date.now(), value };
  return withReason(value, t);
}

type ReasonCode = "rateLimited" | "needsBridge" | "oldBridge" | "bridgeDown";
type Loaded = ClaudeUsage | { available: false; reason: string; code?: ReasonCode; status?: number };

/** The reason in the user's language (cached values keep a code, so a language change applies at once). */
function withReason(value: Loaded, t: AiT): ClaudeUsage {
  if (value.available) return value;
  const { code, status, ...rest } = value as { available: false; reason: string; code?: ReasonCode; status?: number; apiKey?: boolean };
  if (code) return { ...rest, reason: t(`usage.${code}`) };
  if (status !== undefined) return { ...rest, reason: t("usage.bridgeError", { status }) };
  return rest;
}

async function load(): Promise<Loaded> {
  const fetchedAt = new Date().toISOString();
  try {
    if (!inDocker()) return { available: true, ...(await readClaudeUsage()), fetchedAt };
    const bridge = process.env.CLAUDE_BRIDGE_URL?.trim().replace(/\/$/, "");
    if (!bridge) return { available: false, reason: "", code: "needsBridge" };
    const res = await fetch(`${bridge}/v1/usage`, { headers: { authorization: `Bearer ${process.env.CLAUDE_BRIDGE_TOKEN ?? ""}` }, signal: AbortSignal.timeout(10_000) });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; fiveHour?: UsageWindow | null; sevenDay?: UsageWindow | null; plan?: string | null };
    if (res.status === 404) return { available: false, reason: "", code: "oldBridge" };
    if (!res.ok || !body.ok) return body.error ? { available: false, reason: body.error } : { available: false, reason: String(res.status), status: res.status };
    return { available: true, fiveHour: body.fiveHour ?? null, sevenDay: body.sevenDay ?? null, plan: body.plan ?? null, fetchedAt };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return /fetch failed|ECONNREFUSED|timeout/i.test(message) ? { available: false, reason: "", code: "bridgeDown" } : { available: false, reason: message };
  }
}
