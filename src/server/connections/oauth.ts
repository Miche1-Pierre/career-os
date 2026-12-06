/**
 * Signing in to an online tool from Career OS, with the official MCP library (`auth()`): it finds how the service
 * signs in (protected resource metadata, then the sign-in server's metadata), registers the app when the service
 * allows it (dynamic client registration: Notion, Linear, Product Hunt), builds the sign-in address with PKCE, then
 * trades the code for tokens and refreshes them later.
 *
 * Career OS only keeps what the library hands over, in the secrets file (`store.ts`):
 *  - « authorize »: a new sign-in. The state is a random value bound to this sign-in (15 minutes, used once); the
 *    browser window opens the returned address.
 *  - « callback »: the service sent the user back to `/api/connections/callback` with a code and the state.
 *  - « background »: a tool call. Tokens are refreshed when they expire; when the service refuses them, the connection
 *    becomes « à reconnecter » (the user signs in again from the settings or the chat).
 *
 * Google does not let apps register themselves: Gmail uses an access created by the owner in Google Cloud
 * (CAREER_OS_GOOGLE_CLIENT_ID / CAREER_OS_GOOGLE_CLIENT_SECRET, or pasted in the settings).
 */
import { randomBytes } from "node:crypto";
import { auth, type OAuthClientProvider, type OAuthDiscoveryState } from "@modelcontextprotocol/sdk/client/auth.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { remotePreset } from "@/lib/connections";
import {
  connectionSecrets,
  patchConnectionSecrets,
  patchPendingFlow,
  registration,
  saveRegistration,
  storedGoogleClient,
  type ConnectionRecord,
  type PendingFlow,
  type StoredJson,
} from "./store";

export const GOOGLE_ISSUER = "https://accounts.google.com/";

/** The Google access used for Gmail: the one pasted in the settings, else the installation's. */
export function googleClient(): { clientId: string; clientSecret: string; source: "app" | "env" } | null {
  const stored = storedGoogleClient();
  if (stored) return { ...stored, source: "app" };
  const clientId = process.env.CAREER_OS_GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.CAREER_OS_GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret, source: "env" } : null;
}

export const newState = () => randomBytes(24).toString("base64url");

/** Key of the app's registration with a service: the service and the return address registered with it. */
export const registrationKey = (url: string, redirectUrl: string) => `${url} ${redirectUrl}`;

type Mode = "authorize" | "callback" | "background";

const usesGoogle = (preset: string) => !!remotePreset(preset)?.needsGoogleClient;

/** The library's storage, backed by the secrets file. */
export class CareerOsOAuthProvider implements OAuthClientProvider {
  /** Sign-in address to open (authorize). */
  authorizationUrl: URL | null = null;
  /** The service asked for a new sign-in during a tool call (background). */
  needsSignIn = false;
  /** Tokens received at the end of a sign-in (callback). */
  receivedTokens: OAuthTokens | null = null;

  constructor(
    private readonly mode: Mode,
    private readonly flow: PendingFlow | null,
    private readonly connection: ConnectionRecord | null,
  ) {}

  private get preset() {
    return this.flow?.preset ?? this.connection?.preset ?? "custom";
  }

  private get serverUrl() {
    return this.flow?.url ?? this.connection?.url ?? "";
  }

  private get key() {
    const redirect = this.redirectUrl;
    return redirect ? registrationKey(this.serverUrl, String(redirect)) : null;
  }

  get redirectUrl(): string | undefined {
    return this.flow?.redirectUrl ?? this.connection?.redirectUrl ?? undefined;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "Career OS",
      redirect_uris: this.redirectUrl ? [this.redirectUrl] : [],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }

  state() {
    return this.flow?.state ?? newState();
  }

  clientInformation(): OAuthClientInformationMixed | undefined {
    if (usesGoogle(this.preset)) {
      const g = googleClient();
      return g ? { client_id: g.clientId, client_secret: g.clientSecret, issuer: GOOGLE_ISSUER } : undefined;
    }
    const key = this.key;
    return key ? ((registration(key) as OAuthClientInformationMixed | null) ?? undefined) : undefined;
  }

  saveClientInformation(info: OAuthClientInformationMixed) {
    if (usesGoogle(this.preset)) return;
    const key = this.key;
    if (key) saveRegistration(key, info as unknown as StoredJson);
  }

  tokens(): OAuthTokens | undefined {
    // A new sign-in never reuses old tokens: the user asked to sign in (again).
    if (this.mode !== "background" || !this.connection) return undefined;
    const stored = connectionSecrets(this.connection.id).tokens;
    if (!stored) return undefined;
    const tokens: Record<string, unknown> = { ...stored };
    delete tokens.obtainedAt;
    return tokens as unknown as OAuthTokens;
  }

  saveTokens(tokens: OAuthTokens) {
    if (this.mode === "background" && this.connection) {
      // A refresh may not send a new refresh token: keep the one we have.
      const previous = connectionSecrets(this.connection.id).tokens;
      const merged = { ...tokens, refresh_token: tokens.refresh_token ?? (previous?.refresh_token as string | undefined), obtainedAt: new Date().toISOString() };
      patchConnectionSecrets(this.connection.id, { tokens: merged });
      return;
    }
    this.receivedTokens = tokens;
  }

  redirectToAuthorization(url: URL) {
    if (this.mode !== "authorize") {
      this.needsSignIn = true;
      return;
    }
    if (usesGoogle(this.preset)) {
      // Google gives a refresh token only for « offline » access, and again only when the consent screen is shown.
      url.searchParams.set("access_type", "offline");
      url.searchParams.set("prompt", "consent");
    }
    this.authorizationUrl = url;
  }

  saveCodeVerifier(codeVerifier: string) {
    if (this.mode !== "authorize" || !this.flow) return;
    this.flow.codeVerifier = codeVerifier;
    patchPendingFlow(this.flow.state, { codeVerifier });
  }

  codeVerifier(): string {
    if (!this.flow?.codeVerifier) throw new Error("No sign-in in progress");
    return this.flow.codeVerifier;
  }

  invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery") {
    const key = this.key;
    if ((scope === "all" || scope === "client") && key && !usesGoogle(this.preset)) saveRegistration(key, null);
    if ((scope === "all" || scope === "tokens") && this.connection) patchConnectionSecrets(this.connection.id, { tokens: null });
    if ((scope === "all" || scope === "discovery") && this.connection) patchConnectionSecrets(this.connection.id, { discovery: null });
  }

  discoveryState(): OAuthDiscoveryState | undefined {
    const stored = this.flow?.discovery ?? (this.connection ? connectionSecrets(this.connection.id).discovery : null);
    return (stored as unknown as OAuthDiscoveryState) ?? undefined;
  }

  saveDiscoveryState(state: OAuthDiscoveryState) {
    const value = JSON.parse(JSON.stringify(state)) as StoredJson;
    if (this.flow) {
      this.flow.discovery = value;
      if (this.mode === "authorize") patchPendingFlow(this.flow.state, { discovery: value });
    } else if (this.connection) patchConnectionSecrets(this.connection.id, { discovery: value });
  }
}

/** Starts a sign-in: returns the address to open in a browser window. */
export async function authorizationAddress(flow: PendingFlow, fetchFn?: typeof fetch): Promise<URL> {
  const provider = new CareerOsOAuthProvider("authorize", flow, null);
  const result = await auth(provider, { serverUrl: flow.url, scope: flow.scope ?? undefined, fetchFn });
  if (result !== "REDIRECT" || !provider.authorizationUrl) throw new Error("The service did not ask for a sign-in");
  return provider.authorizationUrl;
}

/** Ends a sign-in: trades the code for tokens (PKCE verifier of this sign-in). */
export async function exchangeCode(flow: PendingFlow, code: string, fetchFn?: typeof fetch): Promise<OAuthTokens> {
  const provider = new CareerOsOAuthProvider("callback", flow, null);
  await auth(provider, { serverUrl: flow.url, authorizationCode: code, scope: flow.scope ?? undefined, fetchFn });
  if (!provider.receivedTokens) throw new Error("The service sent no access");
  return provider.receivedTokens;
}

/** Refreshes the tokens of a connection that are about to expire (before a call, to spare a refused request). */
export async function refreshIfExpiring(connection: ConnectionRecord, fetchFn?: typeof fetch): Promise<"fresh" | "refreshed" | "needs-sign-in"> {
  const stored = connectionSecrets(connection.id).tokens;
  if (!stored) return "needs-sign-in";
  const expiresIn = Number(stored.expires_in);
  const obtainedAt = Date.parse(String(stored.obtainedAt ?? ""));
  if (!expiresIn || !Number.isFinite(obtainedAt) || obtainedAt + expiresIn * 1000 > Date.now() + 60_000) return "fresh";
  if (!stored.refresh_token) return "needs-sign-in";
  const provider = new CareerOsOAuthProvider("background", null, connection);
  const result = await auth(provider, { serverUrl: connection.url ?? "", fetchFn });
  return result === "AUTHORIZED" && !provider.needsSignIn ? "refreshed" : "needs-sign-in";
}

/** The account's address, from Google's identity token (openid email), when there is one. */
export function accountFromTokens(tokens: OAuthTokens): string | null {
  const idToken = (tokens as { id_token?: unknown }).id_token;
  if (typeof idToken !== "string") return null;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")) as { email?: unknown };
    return typeof payload.email === "string" ? payload.email : null;
  } catch {
    return null;
  }
}

/** Best effort: tells the service to forget the tokens (when it publishes a revocation address). */
export async function revokeTokens(connection: ConnectionRecord, fetchFn: typeof fetch = fetch) {
  const secrets = connectionSecrets(connection.id);
  const token = (secrets.tokens?.refresh_token ?? secrets.tokens?.access_token) as string | undefined;
  const metadata = (secrets.discovery as { authorizationServerMetadata?: { revocation_endpoint?: string } } | undefined)?.authorizationServerMetadata;
  const endpoint = metadata?.revocation_endpoint;
  if (!token || !endpoint || !/^https:\/\//i.test(endpoint)) return;
  const provider = new CareerOsOAuthProvider("background", null, connection);
  const client = provider.clientInformation() as { client_id?: string; client_secret?: string } | undefined;
  const body = new URLSearchParams({ token });
  if (client?.client_id) body.set("client_id", client.client_id);
  if (client?.client_secret) body.set("client_secret", client.client_secret);
  try {
    await fetchFn(endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(5000) });
  } catch {
    // The tokens are deleted here anyway.
  }
}
