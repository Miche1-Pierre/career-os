"use server";

import { headers } from "next/headers";
import { AppError } from "@/server/context";
import { runAction } from "@/server/action-utils";
import { REMOTE_PRESET_IDS, type RemotePresetId } from "@/lib/connections";
import { isAllowedOrigin } from "@/server/security";
import {
  beginRemoteConnection,
  checkConnection,
  connectionsOverview,
  connectMailbox,
  disconnectConnection,
  setGoogleClient,
  type RemoteTarget,
} from "@/server/services/connections";

/**
 * Return address of a sign-in: this app's `/api/connections/callback`, as the browser reaches it (the service sends
 * the browser back there), from the request's Origin, else its Host.
 */
async function callbackUrl() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const origin = h.get("origin");
  if (origin && isAllowedOrigin(origin, host)) return `${origin.replace(/\/$/, "")}/api/connections/callback`;
  const proto = h.get("x-forwarded-proto") ?? (/^(localhost|127\.|\[::1\])/.test(host ?? "") ? "http" : "https");
  if (!host) throw new AppError("BAD_REQUEST", "Unknown address");
  return `${proto}://${host}/api/connections/callback`;
}

function target(input: { preset?: unknown; url?: unknown }): RemoteTarget {
  if (typeof input?.preset === "string" && (REMOTE_PRESET_IDS as readonly string[]).includes(input.preset)) return { preset: input.preset as RemotePresetId };
  if (typeof input?.url === "string" && input.url.trim()) return { url: input.url };
  throw new AppError("VALIDATION", "Unknown service");
}

export async function connectionsOverviewAction() {
  return runAction(async () => connectionsOverview(), { revalidate: false });
}

export async function connectMailboxAction(input: { provider?: string; address: string; password: string; host?: string; port?: number }) {
  return runAction(async () => {
    const connection = await connectMailbox(input);
    return { connection, overview: connectionsOverview() };
  });
}

/** Starts connecting an online tool: the address of the sign-in window, or the connection when no sign-in is needed. */
export async function startConnectionAction(input: { preset?: string; url?: string; connectionId?: string }) {
  return runAction(
    async () => {
      const redirectUrl = await callbackUrl();
      if (input?.connectionId) return beginRemoteConnection({ connectionId: String(input.connectionId), redirectUrl });
      return beginRemoteConnection({ target: target(input), redirectUrl });
    },
    { revalidate: false },
  );
}

export async function checkConnectionAction(id: string) {
  return runAction(async () => {
    await checkConnection(String(id ?? ""));
    return connectionsOverview();
  });
}

export async function disconnectConnectionAction(id: string) {
  return runAction(async () => {
    await disconnectConnection(String(id ?? ""));
    return connectionsOverview();
  });
}

export async function saveGoogleClientAction(input: { clientId: string; clientSecret: string } | null) {
  return runAction(async () => setGoogleClient(input === null ? null : { clientId: String(input?.clientId ?? ""), clientSecret: String(input?.clientSecret ?? "") }));
}
