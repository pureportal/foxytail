import type { Identity, PairingChallenge } from "@foxytail/contracts";
import { ApiError } from "./errors.ts";
import { DeviceCredentials, type DeviceCredentialVault } from "./device-credentials.ts";
import { validateOrigin, serverDescriptor } from "./server-origin.ts";
export { validateOrigin } from "./server-origin.ts";
export { ApiError } from "./errors.ts";
export * from "./device-credentials.ts";
export * from "./server-discovery.ts";
import {
  auth_approve_settings,
  auth_choose_viewers,
  auth_login,
  auth_lock,
  auth_lock_session,
  auth_logout,
  auth_me,
  auth_resume_session,
  auth_session_viewers,
  auth_update_me,
  setup_create,
} from "./generated-api.ts";
export * from "./generated-api.ts";

export interface FetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Blob;
  credentials?: "omit" | "include";
  redirect?: "error";
  cache?: "no-store";
  keepalive?: boolean;
  signal?: AbortSignal;
}
export interface RequestOptions {
  keepalive?: boolean;
}
export type Transport = (
  url: string,
  options: FetchOptions,
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
const browserTransport: Transport = (url, options) => fetch(url, options);
const monotonicClock = (globalThis as unknown as { performance: { now(): number } }).performance;
export type SessionInvalidation = "expired" | "changed";
export class Api {
  identity: Identity | null = null;
  private generation = 0;
  private unlockDeadline = 0;
  readonly origin: string;
  private token: string | null;
  private deviceSession: DeviceCredentials | null = null;
  private ownsDeviceSession = true;
  private transport: Transport;
  private invalidationListeners = new Set<(reason: SessionInvalidation) => void>();
  private invalidateParent: ((reason: SessionInvalidation) => void) | null = null;
  private signingIn = false;
  constructor(
    origin: string = "",
    token: string | null = null,
    transport: Transport = browserTransport,
  ) {
    this.origin = origin;
    this.token = token;
    this.transport = transport;
  }
  async request<T>(
    path: string,
    method = "GET",
    body?: unknown,
    requestOptions: RequestOptions = {},
  ): Promise<T> {
    const generation = this.generation;
    if (
      !path.startsWith("/api/v1/") ||
      !new URL(path, "https://scope.invalid").pathname.startsWith("/api/v1/") ||
      /[\\#]/.test(path) ||
      Array.from(path).some(
        (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      )
    )
      throw new Error("Invalid API path");
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.identity) {
      headers["X-CSRF-Token"] = this.identity.csrf;
      headers["X-Foxytail-Profile"] = this.identity.profile_id;
      headers["X-Foxytail-Permissions"] = this.identity.permissions_version;
    }
    const deviceSession = this.deviceSession;
    let token = this.token;
    try {
      if (deviceSession) token = await deviceSession.authorization();
    } catch (error) {
      if (generation === this.generation) this.deviceCredentialFailure(error);
      throw error;
    }
    if (generation !== this.generation) throw new ApiError("session_changed", 409);
    if (token) headers.Authorization = `Bearer ${token}`;
    const options: FetchOptions = {
      method,
      headers,
      credentials: token ? "omit" : "include",
      redirect: "error",
      cache: "no-store",
      keepalive: requestOptions.keepalive,
    };
    if (body !== undefined && method !== "GET" && method !== "HEAD")
      options.body = JSON.stringify(body);
    let response: Awaited<ReturnType<Transport>>;
    let value: unknown;
    try {
      response = await this.transport(`${this.origin}${path}`, options);
      if (generation !== this.generation) throw new ApiError("session_changed", 409);
      value =
        response.status === 204
          ? undefined
          : response.ok
            ? await response.json()
            : await response.json().catch(() => null);
      if (
        deviceSession &&
        response.status === 401 &&
        value &&
        typeof value === "object" &&
        "error" in value &&
        (value.error === "access_token_expired" || value.error === "sign_in_required")
      ) {
        token = await deviceSession.authorization(token ?? undefined);
        if (generation !== this.generation) throw new ApiError("session_changed", 409);
        headers.Authorization = `Bearer ${token}`;
        response = await this.transport(`${this.origin}${path}`, options);
        value = response.status === 204 ? undefined : await response.json().catch(() => null);
      }
    } catch (error) {
      if (generation !== this.generation) throw new ApiError("session_changed", 409);
      if (deviceSession) this.deviceCredentialFailure(error);
      throw error;
    }
    if (generation !== this.generation) throw new ApiError("session_changed", 409);
    if (!response.ok) this.rejected(response.status, value);
    return value as T;
  }
  async binary(path: string, signal?: AbortSignal): Promise<Blob> {
    const generation = this.generation;
    if (!path.startsWith("/api/v1/") || /[\\#]/.test(path)) throw new Error("Invalid API path");
    const headers: Record<string, string> = {};
    if (this.identity) {
      headers["X-Foxytail-Profile"] = this.identity.profile_id;
      headers["X-Foxytail-Permissions"] = this.identity.permissions_version;
    }
    const send = async (token: string | null) => {
      if (token) headers.Authorization = `Bearer ${token}`;
      const options: FetchOptions = {
        headers,
        credentials: token ? "omit" : "include",
        redirect: "error",
        signal,
      };
      return fetch(`${this.origin}${path}`, options);
    };
    const deviceSession = this.deviceSession;
    let response: Response;
    try {
      let token = deviceSession ? await deviceSession.authorization() : this.token;
      if (generation !== this.generation) throw new ApiError("session_changed", 409);
      response = await send(token);
      if (deviceSession && response.status === 401) {
        token = await deviceSession.authorization(token ?? undefined);
        response = await send(token);
      }
    } catch (error) {
      if (generation !== this.generation) throw new ApiError("session_changed", 409);
      if (deviceSession) this.deviceCredentialFailure(error);
      throw error;
    }
    if (generation !== this.generation) throw new ApiError("session_changed", 409);
    if (!response.ok) this.rejected(response.status, await response.json().catch(() => null));
    return response.blob();
  }
  async sendBytes<T>(
    path: string,
    body: Blob,
    signal?: AbortSignal,
    method: "PUT" | "POST" = "PUT",
  ): Promise<T> {
    const generation = this.generation;
    if (!path.startsWith("/api/v1/") || /[\\#]/.test(path)) throw new Error("Invalid API path");
    const headers: Record<string, string> = { "Content-Type": "application/octet-stream" };
    if (this.identity) {
      headers["X-CSRF-Token"] = this.identity.csrf;
      headers["X-Foxytail-Profile"] = this.identity.profile_id;
      headers["X-Foxytail-Permissions"] = this.identity.permissions_version;
    }
    const send = async (token: string | null) => {
      if (token) headers.Authorization = `Bearer ${token}`;
      return this.transport(`${this.origin}${path}`, {
        method,
        headers,
        body,
        credentials: token ? "omit" : "include",
        redirect: "error",
        cache: "no-store",
        signal,
      });
    };
    const deviceSession = this.deviceSession;
    let response: Awaited<ReturnType<Transport>>;
    try {
      let token = deviceSession ? await deviceSession.authorization() : this.token;
      if (generation !== this.generation) throw new ApiError("session_changed", 409);
      response = await send(token);
      if (deviceSession && response.status === 401) {
        token = await deviceSession.authorization(token ?? undefined);
        response = await send(token);
      }
    } catch (error) {
      if (generation !== this.generation) throw new ApiError("session_changed", 409);
      if (deviceSession) this.deviceCredentialFailure(error);
      throw error;
    }
    if (generation !== this.generation) throw new ApiError("session_changed", 409);
    const value = await response.json().catch(() => null);
    if (!response.ok) this.rejected(response.status, value);
    return value as T;
  }
  private rejected(status: number, value: unknown): never {
    const code =
      value && typeof value === "object" && "error" in value
        ? String(value.error)
        : "request_failed";
    if (
      status === 401 &&
      [
        "sign_in_required",
        "access_token_expired",
        "refresh_credential_reused",
        "invalid_device_credential",
        "invalid_refresh_credential",
      ].includes(code)
    )
      this.invalidateSession();
    if (
      status === 409 &&
      ["session_changed", "server_mismatch", "device_credential_changed"].includes(code)
    )
      this.invalidateSession("changed");
    throw new ApiError(code, status);
  }
  signIn(username: string, password: string) {
    return this.authenticateAccount(auth_login, username, password);
  }
  createFirstAccount(username: string, password: string) {
    return this.authenticateAccount(setup_create, username, password);
  }
  private async authenticateAccount(
    authenticate: (api: Api, input: { username: string; password: string }) => Promise<Identity>,
    username: string,
    password: string,
  ) {
    if (this.signingIn) throw new ApiError("sign_in_pending", 409);
    this.signingIn = true;
    this.forgetSession();
    const generation = this.generation;
    const started = monotonicClock.now();
    try {
      return this.acceptIdentity(
        await authenticate(this, { username, password }),
        generation,
        started,
      );
    } finally {
      this.signingIn = false;
    }
  }
  async restore() {
    const generation = this.generation;
    const started = monotonicClock.now();
    return this.acceptIdentity(await auth_me(this), generation, started);
  }
  async useDeviceSession(token: string) {
    this.forgetSession();
    this.token = token;
    const generation = this.generation;
    try {
      return await this.restoreDeviceIdentity(generation);
    } catch (error) {
      if (generation === this.generation && !(error instanceof ApiError && error.status === 403))
        this.forgetSession();
      throw error;
    }
  }
  async useDeviceCredential(value: string, vault?: DeviceCredentialVault, allowLoopback = false) {
    if (this.deviceSession?.initial !== value) {
      this.forgetSession();
      this.deviceSession = new DeviceCredentials(
        value,
        this.origin,
        this.transport,
        vault,
        allowLoopback,
      );
    } else {
      this.generation++;
      this.identity = null;
      this.unlockDeadline = 0;
      if (vault) this.deviceSession.protect(vault);
    }
    const generation = this.generation;
    try {
      return await this.restoreDeviceIdentity(generation);
    } catch (error) {
      if (generation === this.generation && error instanceof ApiError && error.status === 401)
        this.forgetSession();
      throw error;
    }
  }
  deviceCredential() {
    if (!this.deviceSession) throw new ApiError("sign_in_required", 401);
    return this.deviceSession.snapshot();
  }
  protectDeviceCredential(vault: DeviceCredentialVault) {
    if (!this.deviceSession) throw new ApiError("sign_in_required", 401);
    this.deviceSession.protect(vault);
  }
  private async restoreDeviceIdentity(generation: number) {
    let restored = await this.restore();
    if (generation !== this.generation) throw new ApiError("session_changed", 409);
    if (restored.unlocked) {
      await this.sessionClient().lockProtected();
      if (generation !== this.generation) throw new ApiError("session_changed", 409);
      restored = await this.restore();
      if (generation !== this.generation) throw new ApiError("session_changed", 409);
      if (restored.unlocked) throw new ApiError("protected_lock_failed", 409);
    }
    return restored;
  }
  async approveSettings(secret: { pin: string } | { password: string }) {
    await auth_approve_settings(this, secret);
    return this.restore();
  }
  async updateAccount(changes: { name?: string; unlock_minutes?: number }) {
    const generation = this.generation;
    const started = monotonicClock.now();
    return this.acceptIdentity(await auth_update_me(this, changes), generation, started);
  }
  async resumeDeviceSession(token: string, pin?: string) {
    this.forgetSession();
    this.token = token;
    const generation = this.generation;
    try {
      await auth_resume_session(this, pin === undefined ? {} : { pin });
      if (generation !== this.generation) throw new ApiError("session_changed", 409);
      return await this.restoreDeviceIdentity(generation);
    } catch (error) {
      if (generation === this.generation) this.forgetSession();
      throw error;
    }
  }
  viewers() {
    return auth_session_viewers(this);
  }
  async chooseViewers(accounts: string[]) {
    const generation = this.generation;
    const started = monotonicClock.now();
    const identity = await auth_choose_viewers(this, { accounts });
    if (generation !== this.generation) throw new ApiError("session_changed", 409);
    this.generation++;
    return this.acceptIdentity(identity, this.generation, started);
  }
  async lockSession() {
    const generation = this.generation;
    await auth_lock_session(this, { keepalive: true });
    if (generation === this.generation) {
      this.identity = null;
      this.unlockDeadline = 0;
    }
  }
  async verifySession() {
    const expected = this.identity;
    if (!expected) return;
    const generation = this.generation;
    let current: Identity;
    try {
      current = await auth_me(this);
    } catch (error) {
      if (
        generation === this.generation &&
        expected === this.identity &&
        error instanceof ApiError &&
        error.status === 409 &&
        error.code === "session_changed"
      )
        this.invalidateSession("changed");
      throw error;
    }
    if (generation !== this.generation || expected !== this.identity) return;
    if (
      current.session_id !== expected.session_id ||
      current.profile_id !== expected.profile_id ||
      current.permissions_version !== expected.permissions_version ||
      current.admin !== expected.admin ||
      current.shared !== expected.shared ||
      current.adult !== expected.adult ||
      current.child !== expected.child ||
      (expected.unlocked && !current.unlocked)
    ) {
      this.invalidateSession("changed");
      throw new ApiError("session_changed", 409);
    }
  }
  forgetSession() {
    this.generation++;
    this.identity = null;
    this.token = null;
    if (this.ownsDeviceSession) this.deviceSession?.clear();
    this.deviceSession = null;
    this.unlockDeadline = 0;
  }
  subscribeSessionInvalidation(listener: (reason: SessionInvalidation) => void) {
    this.invalidationListeners.add(listener);
    return () => {
      this.invalidationListeners.delete(listener);
    };
  }
  private invalidateSession(reason: SessionInvalidation = "expired") {
    if (!this.identity) return;
    this.forgetSession();
    this.invalidateParent?.(reason);
    this.invalidationListeners.forEach((listener) => listener(reason));
  }
  private deviceCredentialFailure(error: unknown) {
    if (!(error instanceof ApiError)) return;
    if (error.status === 401) this.invalidateSession();
    if (
      error.status === 409 &&
      ["device_credential_changed", "session_changed", "server_mismatch"].includes(error.code)
    )
      this.invalidateSession("changed");
  }
  private acceptIdentity(identity: Identity, generation: number, started: number) {
    if (generation !== this.generation) throw new ApiError("session_changed", 409);
    this.identity = identity;
    this.updateUnlockDeadline(started);
    return identity;
  }
  private updateUnlockDeadline(started: number) {
    const identity = this.identity;
    const remaining =
      identity?.unlocked && identity.unlocked_until
        ? Date.parse(identity.unlocked_until) - Date.parse(identity.server_time)
        : 0;
    this.unlockDeadline =
      started + (Number.isFinite(remaining) ? Math.min(900_000, Math.max(0, remaining)) : 0);
  }
  unlockRemainingMillis() {
    return Math.max(0, this.unlockDeadline - monotonicClock.now());
  }
  sessionClient() {
    const generation = this.generation;
    const client = new Api(this.origin, this.token, this.transport);
    client.deviceSession = this.deviceSession;
    client.ownsDeviceSession = false;
    client.identity = this.identity;
    client.unlockDeadline = this.unlockDeadline;
    client.invalidateParent = (reason) => {
      if (generation === this.generation) this.invalidateSession(reason);
    };
    return client;
  }
  async authorization(): Promise<string> {
    const generation = this.generation;
    try {
      const token = this.deviceSession ? await this.deviceSession.authorization() : this.token;
      if (generation !== this.generation) throw new ApiError("session_changed", 409);
      if (!this.identity || !token) throw new ApiError("sign_in_required", 401);
      return `Bearer ${token}`;
    } catch (error) {
      if (generation === this.generation) this.deviceCredentialFailure(error);
      throw error;
    }
  }
  async signOut() {
    const generation = this.generation;
    try {
      await auth_logout(this, { keepalive: true });
    } finally {
      if (generation === this.generation) this.forgetSession();
    }
  }
  lockProtected() {
    if (this.identity) this.identity = { ...this.identity, unlocked: false, unlocked_until: null };
    this.unlockDeadline = 0;
    return auth_lock(this, { keepalive: true });
  }
}

export interface ServerConnection {
  origin: string;
  invitation?: { serverId: string; code: string };
}

export function serverConnection(value: unknown, allowLoopback = false): ServerConnection {
  if (
    typeof value !== "string" ||
    value.length > 2048 ||
    Array.from(value).some(
      (character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127,
    )
  )
    throw new Error("Enter a valid server address or device invitation.");
  const url = new URL(value);
  if (url.pathname !== "/pair") return { origin: validateOrigin(value, allowLoopback) };
  const origin = validateOrigin(url.origin, allowLoopback);
  const parameters = new URLSearchParams(url.hash.slice(1));
  const serverId = parameters.get("server_id");
  const code = parameters.get("invitation");
  if (
    url.username ||
    url.password ||
    url.search ||
    parameters.size !== 2 ||
    !serverId ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(serverId) ||
    !code ||
    !/^[a-f0-9]{64}$/.test(code)
  )
    throw new Error("Device invitation is invalid. Ask for a new invitation.");
  return { origin, invitation: { serverId, code } };
}

export function serverConnectionFromQr(value: unknown): ServerConnection {
  try {
    return serverConnection(value);
  } catch {
    throw new Error("Scan a QR code containing an HTTPS server address or device invitation.");
  }
}

export function pairingChallenge(
  value: unknown,
  serverId: string,
  allowLoopback = false,
): PairingChallenge {
  const invalid = () => new Error("The server returned an invalid device authorization response.");
  if (!value || typeof value !== "object") throw invalid();
  const row = value as Record<string, unknown>;
  if (
    row.server_id !== serverId ||
    typeof row.device_code !== "string" ||
    !/^[a-f0-9]{64}$/.test(row.device_code) ||
    typeof row.user_code !== "string" ||
    !/^[A-F0-9]{8}$/.test(row.user_code) ||
    typeof row.interval !== "number" ||
    !Number.isInteger(row.interval) ||
    row.interval < 1 ||
    row.interval > 30 ||
    typeof row.expires_at !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T/.test(row.expires_at) ||
    !Number.isFinite(Date.parse(row.expires_at)) ||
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
  return {
    server_id: serverId,
    device_code: row.device_code,
    user_code: row.user_code,
    interval: row.interval,
    expires_at: row.expires_at,
    verification_uri: uri.href,
  };
}

export function deviceActivationUrl(challenge: PairingChallenge): string {
  const uri = new URL(challenge.verification_uri);
  uri.searchParams.set("code", challenge.user_code);
  return uri.href;
}
export interface SavedServer {
  origin: string;
  server_id: string;
  name: string;
}
export function renameSavedServer(
  servers: SavedServer[],
  server: SavedServer,
  name: string,
  allowLoopback = false,
): SavedServer[] {
  const current = savedServers(servers, allowLoopback);
  const index = current.findIndex(
    (entry) => entry.origin === server.origin && entry.server_id === server.server_id,
  );
  if (index < 0)
    throw new Error("This saved server is no longer available. Reload the saved servers.");
  let renamed: SavedServer;
  try {
    if (
      Array.from(name).some(
        (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      )
    )
      throw new Error();
    renamed = savedServers([{ ...current[index]!, name: name.trim() }], allowLoopback)[0]!;
  } catch {
    throw new Error("Enter a server name of 1–200 characters without control characters.");
  }
  current[index] = renamed;
  return current;
}
export function savedServers(value: unknown, allowLoopback = false): SavedServer[] {
  if (!Array.isArray(value) || value.length > 64)
    throw new Error("Saved servers could not be read.");
  const origins = new Set<string>();
  return value.map((entry: unknown) => {
    if (
      !entry ||
      typeof entry !== "object" ||
      !("origin" in entry) ||
      typeof entry.origin !== "string" ||
      !("server_id" in entry) ||
      typeof entry.server_id !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(entry.server_id) ||
      !("name" in entry) ||
      typeof entry.name !== "string" ||
      !entry.name.trim() ||
      entry.name.length > 200 ||
      Array.from(entry.name).some(
        (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      )
    )
      throw new Error("Saved servers could not be read.");
    const origin = validateOrigin(entry.origin, allowLoopback);
    if (origin !== entry.origin || origins.has(origin))
      throw new Error("Saved servers could not be read.");
    origins.add(origin);
    return { origin, server_id: entry.server_id, name: entry.name };
  });
}
export async function checkServer(
  origin: string,
  transport: Transport = browserTransport,
): Promise<SavedServer> {
  origin = validateOrigin(origin, transport === browserTransport);
  const response = await transport(`${origin}/.well-known/media-platform`, {
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Server is unavailable");
  const data: unknown = await response.json();
  const descriptor = serverDescriptor(data);
  try {
    return savedServers(
      [
        {
          origin,
          server_id: descriptor.serverId,
          name: descriptor.name,
        },
      ],
      transport === browserTransport,
    )[0]!;
  } catch {
    throw new Error("Invalid server response");
  }
}
