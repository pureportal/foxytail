import { ApiError } from "./errors.ts";
import type { Transport } from "./index.ts";
import { validateOrigin } from "./server-origin.ts";

export type OAuthClient = "foxytail-tv" | "foxytail-android" | "foxytail-windows";
export const oauthClients: readonly OAuthClient[] = [
  "foxytail-tv",
  "foxytail-android",
  "foxytail-windows",
];
export const deviceCodeGrant = "urn:ietf:params:oauth:grant-type:device_code";

export interface DeviceChallenge {
  client_id: OAuthClient;
  server_id: string;
  device_code: string;
  user_code: string;
  interval: number;
  expires_at: string;
  verification_uri: string;
  verification_uri_complete: string;
}

export interface AuthorizationSecrets {
  verifier: string;
  challenge: string;
  state: string;
}

export interface DeviceCredential {
  client_id: OAuthClient;
  server_id: string;
  session_id: string;
  access_token: string;
  refresh_token: string;
  access_expires_at: string;
  refresh_expires_at: string;
  server_time: string;
  refresh_request_id?: string;
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const secret = /^[a-f0-9]{64}$/;
const userCode = /^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/;

export async function oauthRequest(
  origin: string,
  transport: Transport,
  path: "/oauth/device_authorization" | "/oauth/token" | "/oauth/revoke",
  form: Record<string, string>,
  keepalive = false,
): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await transport(`${origin}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form).toString(),
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      keepalive,
      signal: controller.signal,
    });
    const value: unknown = await response.json().catch(() => null);
    if (!response.ok)
      throw new ApiError(
        value && typeof value === "object" && "error" in value
          ? String(value.error)
          : "request_failed",
        response.status,
      );
    return value;
  } finally {
    clearTimeout(timeout);
  }
}

export function deviceChallenge(
  value: unknown,
  clientId: OAuthClient,
  serverId: string,
  allowLoopback = false,
): DeviceChallenge {
  const invalid = () => new Error("The server returned an invalid device authorization response.");
  if (!value || typeof value !== "object") throw invalid();
  const row = value as Record<string, unknown>;
  if (
    row.server_id !== serverId ||
    typeof row.device_code !== "string" ||
    !secret.test(row.device_code) ||
    typeof row.user_code !== "string" ||
    !userCode.test(row.user_code) ||
    typeof row.interval !== "number" ||
    !Number.isInteger(row.interval) ||
    row.interval < 1 ||
    row.interval > 30 ||
    typeof row.expires_in !== "number" ||
    !Number.isInteger(row.expires_in) ||
    row.expires_in < 1 ||
    row.expires_in > 1800 ||
    typeof row.verification_uri !== "string" ||
    row.verification_uri.length > 2048
  )
    throw invalid();
  let uri: URL;
  try {
    uri = new URL(row.verification_uri);
    validateOrigin(uri.origin, allowLoopback);
  } catch {
    throw invalid();
  }
  if (uri.username || uri.password || uri.pathname !== "/activate" || uri.search || uri.hash)
    throw invalid();
  const complete = new URL(uri.href);
  complete.searchParams.set("code", row.user_code);
  return {
    client_id: clientId,
    server_id: serverId,
    device_code: row.device_code,
    user_code: row.user_code,
    interval: row.interval,
    expires_at: new Date(Date.now() + row.expires_in * 1000).toISOString(),
    verification_uri: uri.href,
    verification_uri_complete: complete.href,
  };
}

export interface ClaimedInvitation {
  serverId: string;
  deviceCode: string;
  userCode: string;
  interval: number;
  expiresIn: number;
  verificationUri: string;
  verificationUriComplete: string;
}

export function invitationChallenge(
  claimed: ClaimedInvitation,
  clientId: OAuthClient,
  serverId: string,
  allowLoopback = false,
): DeviceChallenge {
  return deviceChallenge(
    {
      server_id: claimed.serverId,
      device_code: claimed.deviceCode,
      user_code: claimed.userCode,
      interval: claimed.interval,
      expires_in: claimed.expiresIn,
      verification_uri: claimed.verificationUri,
      verification_uri_complete: claimed.verificationUriComplete,
    },
    clientId,
    serverId,
    allowLoopback,
  );
}

export function credentialFromTokens(
  value: unknown,
  client: OAuthClient,
  serverId: string,
): DeviceCredential {
  const invalid = () => new ApiError("invalid_device_credential", 401);
  if (!value || typeof value !== "object") throw invalid();
  const row = value as Record<string, unknown>;
  if (
    row.token_type !== "Bearer" ||
    row.server_id !== serverId ||
    typeof row.session_id !== "string" ||
    !uuid.test(row.session_id) ||
    typeof row.access_token !== "string" ||
    !secret.test(row.access_token) ||
    typeof row.refresh_token !== "string" ||
    !secret.test(row.refresh_token) ||
    typeof row.expires_in !== "number" ||
    !Number.isInteger(row.expires_in) ||
    row.expires_in < 1 ||
    typeof row.refresh_expires_in !== "number" ||
    !Number.isInteger(row.refresh_expires_in) ||
    row.refresh_expires_in < row.expires_in
  )
    throw invalid();
  const now = Date.now();
  return {
    client_id: client,
    server_id: serverId,
    session_id: row.session_id,
    access_token: row.access_token,
    refresh_token: row.refresh_token,
    access_expires_at: new Date(now + row.expires_in * 1000).toISOString(),
    refresh_expires_at: new Date(now + row.refresh_expires_in * 1000).toISOString(),
    server_time: new Date(now).toISOString(),
  };
}

export function authorizationUrl(
  origin: string,
  client: OAuthClient,
  redirectUri: string,
  secrets: AuthorizationSecrets,
) {
  const url = new URL("/authorize", origin);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: client,
    redirect_uri: redirectUri,
    code_challenge: secrets.challenge,
    code_challenge_method: "S256",
    state: secrets.state,
  }).toString();
  return url.href;
}

export function authorizationCode(
  callback: string,
  origin: string,
  redirectUri: string,
  state: string,
) {
  const url = new URL(callback);
  const expected = new URL(redirectUri);
  if (
    `${url.protocol}${url.host}${url.pathname}` !==
    `${expected.protocol}${expected.host}${expected.pathname}`
  )
    throw new ApiError("invalid_callback", 400);
  const parameters = url.searchParams;
  if (parameters.get("state") !== state || parameters.get("iss") !== new URL(origin).origin)
    throw new ApiError("invalid_callback", 400);
  const error = parameters.get("error");
  if (error) throw new ApiError(error, 400);
  const code = parameters.get("code");
  if (!code || !secret.test(code)) throw new ApiError("invalid_callback", 400);
  return code;
}
