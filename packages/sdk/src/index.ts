import type { Identity } from "@foxytail/contracts";
import { ApiError } from "./errors.ts";
import {
  DeviceCredentials,
  parseDeviceCredential,
  type DeviceCredentialVault,
} from "./device-credentials.ts";
import { oauthRequest, type OAuthClient } from "./oauth.ts";
import { allPages } from "./pages.ts";
import { validateOrigin, serverDescriptor } from "./server-origin.ts";
import { SettingsApproval, type SettingsApprovalPrompt } from "./settings-approval.ts";
export { validateOrigin } from "./server-origin.ts";
export { ApiError } from "./errors.ts";
export * from "./device-credentials.ts";
export * from "./oauth.ts";
export * from "./server-discovery.ts";
export { isApprovalCancelled } from "./settings-approval.ts";
import {
  approve_settings,
  choose_session_viewers,
  lock_protected_content,
  lock_session,
  get_me,
  resume_session,
  list_session_viewers,
  update_me,
} from "./generated-api.ts";
export * from "./generated-api.ts";
export * from "./protocol-api.ts";
export * from "./pages.ts";

export type DocumentRange = { document: string; offset: number; size: number };
export interface FetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Blob | DocumentRange;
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
const browserTransport: Transport = (url, { body, ...options }) => {
  if (typeof body === "object" && !(body instanceof Blob))
    throw new Error("Document uploads need the native app");
  return fetch(url, { ...options, body });
};
const monotonicClock = (globalThis as unknown as { performance: { now(): number } }).performance;
const problemCode = (status: number, value: unknown) => {
  if (!value || typeof value !== "object") return "request_failed";
  if ("error" in value && typeof value.error === "string") return value.error;
  if ("reason" in value && typeof value.reason === "string") return value.reason;
  if (!("code" in value) || typeof value.code !== "string") return "request_failed";
  return status === 401 && value.code === "unauthorized" ? "sign_in_required" : value.code;
};
const expiredAccess = (status: number, value: unknown) =>
  status === 401 &&
  ["access_token_expired", "sign_in_required"].includes(problemCode(status, value));
export type SessionInvalidation = "expired" | "changed";
export class Api {
  identity: Identity | null = null;
  private generation = 0;
  private unlockDeadline = 0;
  readonly origin: string;
  private token: string | null;
  private client: OAuthClient | null = null;
  private deviceSession: DeviceCredentials | null = null;
  private ownsDeviceSession = true;
  private transport: Transport;
  private invalidationListeners = new Set<(reason: SessionInvalidation) => void>();
  private invalidateParent: ((reason: SessionInvalidation) => void) | null = null;
  private approval = new SettingsApproval();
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
      headers["X-Foxytail-Profile"] = this.identity.profileId;
      headers["X-Foxytail-Permissions"] = this.identity.permissionsVersion;
    }
    const options: FetchOptions = {
      method,
      headers,
      redirect: "error",
      cache: "no-store",
      keepalive: requestOptions.keepalive,
    };
    if (body !== undefined && method !== "GET" && method !== "HEAD")
      options.body = JSON.stringify(body);
    return (await this.authorized(
      generation,
      (token) => {
        if (token) headers.Authorization = `Bearer ${token}`;
        return this.transport(`${this.origin}${path}`, {
          ...options,
          credentials: token ? "omit" : "include",
        });
      },
      async (response) => (response.status === 204 ? undefined : response.json()),
    )) as T;
  }
  async binary(path: string, signal?: AbortSignal): Promise<Blob> {
    const generation = this.generation;
    if (!path.startsWith("/api/v1/") || /[\\#]/.test(path)) throw new Error("Invalid API path");
    const headers: Record<string, string> = {};
    if (this.identity) {
      headers["X-Foxytail-Profile"] = this.identity.profileId;
      headers["X-Foxytail-Permissions"] = this.identity.permissionsVersion;
    }
    return this.authorized(
      generation,
      (token) => {
        if (token) headers.Authorization = `Bearer ${token}`;
        const options: Omit<FetchOptions, "body"> = {
          headers,
          credentials: token ? "omit" : "include",
          redirect: "error",
          signal,
        };
        return fetch(`${this.origin}${path}`, options);
      },
      (response) => response.blob(),
    );
  }
  async sendBytes<T>(
    path: string,
    body: Blob | DocumentRange,
    signal?: AbortSignal,
    method: "PUT" | "POST" = "PUT",
  ): Promise<T> {
    const generation = this.generation;
    if (!path.startsWith("/api/v1/") || /[\\#]/.test(path)) throw new Error("Invalid API path");
    const headers: Record<string, string> = { "Content-Type": "application/octet-stream" };
    if (this.identity) {
      headers["X-CSRF-Token"] = this.identity.csrf;
      headers["X-Foxytail-Profile"] = this.identity.profileId;
      headers["X-Foxytail-Permissions"] = this.identity.permissionsVersion;
    }
    return (await this.authorized(
      generation,
      (token) => {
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
      },
      (response) => response.json().catch(() => null),
    )) as T;
  }
  private async authorized<R extends { ok: boolean; status: number; json(): Promise<unknown> }, V>(
    generation: number,
    send: (token: string | null) => Promise<R>,
    read: (response: R) => Promise<V>,
  ): Promise<V> {
    try {
      return await this.exchange(generation, send, read);
    } catch (error) {
      if (!this.approval.canResolve(error)) throw error;
      await this.approval.confirm();
      return this.exchange(generation, send, read);
    }
  }
  private async exchange<R extends { ok: boolean; status: number; json(): Promise<unknown> }, V>(
    generation: number,
    send: (token: string | null) => Promise<R>,
    read: (response: R) => Promise<V>,
  ): Promise<V> {
    const deviceSession = this.deviceSession;
    const current = () => {
      if (generation !== this.generation) throw new ApiError("session_changed", 409);
    };
    let response: R;
    let failure: unknown;
    try {
      let token = deviceSession ? await deviceSession.authorization() : this.token;
      current();
      response = await send(token);
      current();
      failure = response.ok ? undefined : await response.json().catch(() => null);
      current();
      if (deviceSession && expiredAccess(response.status, failure)) {
        token = await deviceSession.authorization(token ?? undefined);
        current();
        response = await send(token);
        current();
        failure = response.ok ? undefined : await response.json().catch(() => null);
        current();
      }
    } catch (error) {
      current();
      this.credentialFailure(error);
      throw error;
    }
    if (!response.ok) this.rejected(response.status, failure);
    try {
      const value = await read(response);
      current();
      return value;
    } catch (error) {
      current();
      throw error;
    }
  }
  private rejected(status: number, value: unknown): never {
    const code = problemCode(status, value);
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
  oauth(
    path: "/oauth/device_authorization" | "/oauth/token" | "/oauth/revoke",
    form: Record<string, string>,
  ) {
    return oauthRequest(this.origin, this.transport, path, form);
  }
  async restore() {
    const generation = this.generation;
    const started = monotonicClock.now();
    return this.acceptIdentity(await get_me(this), generation, started);
  }
  async useDeviceSession(token: string, client: OAuthClient) {
    this.forgetSession();
    this.token = token;
    this.client = client;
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
  promptForApproval(prompt: SettingsApprovalPrompt) {
    return this.approval.promptWith(prompt);
  }
  requestApproval() {
    return this.approval.request();
  }
  async approveSettings(secret: { pin: string }) {
    await approve_settings(this, secret);
    return this.restore();
  }
  async updateAccount(changes: { name?: string; unlockMinutes?: number }) {
    const generation = this.generation;
    const started = monotonicClock.now();
    return this.acceptIdentity(await update_me(this, changes), generation, started);
  }
  async resumeDeviceSession(token: string, client: OAuthClient, pin?: string) {
    this.forgetSession();
    this.token = token;
    this.client = client;
    const generation = this.generation;
    try {
      await resume_session(this, pin === undefined ? {} : { pin });
      if (generation !== this.generation) throw new ApiError("session_changed", 409);
      return await this.restoreDeviceIdentity(generation);
    } catch (error) {
      if (generation === this.generation) this.forgetSession();
      throw error;
    }
  }
  viewers() {
    return allPages((query) => list_session_viewers(this, query));
  }
  async chooseViewers(accounts: string[]) {
    const generation = this.generation;
    const started = monotonicClock.now();
    const identity = await choose_session_viewers(this, { accounts });
    if (generation !== this.generation) throw new ApiError("session_changed", 409);
    this.generation++;
    return this.acceptIdentity(identity, this.generation, started);
  }
  async lockSession() {
    const generation = this.generation;
    await lock_session(this, { keepalive: true });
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
      current = await get_me(this);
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
      current.sessionId !== expected.sessionId ||
      current.profileId !== expected.profileId ||
      current.permissionsVersion !== expected.permissionsVersion ||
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
    this.client = null;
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
  private credentialFailure(error: unknown) {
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
      identity?.unlocked && identity.unlockedUntil
        ? Date.parse(identity.unlockedUntil) - Date.parse(identity.serverTime)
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
    client.client = this.client;
    client.deviceSession = this.deviceSession;
    client.ownsDeviceSession = false;
    client.identity = this.identity;
    client.unlockDeadline = this.unlockDeadline;
    client.approval = this.approval;
    client.invalidateParent = (reason) => {
      if (generation === this.generation) this.invalidateSession(reason);
    };
    return client;
  }
  async signOut() {
    const generation = this.generation;
    const credential = this.deviceSession
      ? parseDeviceCredential(this.deviceSession.snapshot())
      : null;
    const client = credential?.client_id ?? this.client;
    const token = credential?.refresh_token ?? this.token;
    try {
      if (client && token)
        await oauthRequest(
          this.origin,
          this.transport,
          "/oauth/revoke",
          { token, client_id: client },
          true,
        );
      else
        await this.transport(`${this.origin}/auth/sign-out`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
          credentials: "include",
          redirect: "error",
          cache: "no-store",
          keepalive: true,
        });
    } finally {
      if (generation === this.generation) this.forgetSession();
    }
  }
  lockProtected() {
    if (this.identity) this.identity = { ...this.identity, unlocked: false, unlockedUntil: null };
    this.unlockDeadline = 0;
    return lock_protected_content(this, { keepalive: true });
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
async function describeServer(origin: string, transport: Transport) {
  const response = await transport(`${origin}/.well-known/media-platform`, {
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Server is unavailable");
  return serverDescriptor(await response.json());
}
export async function serverVersion(origin: string): Promise<string | null> {
  return (await describeServer(origin, browserTransport)).version;
}
export async function checkServer(
  origin: string,
  transport: Transport = browserTransport,
): Promise<SavedServer> {
  origin = validateOrigin(origin, transport === browserTransport);
  const descriptor = await describeServer(origin, transport);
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
