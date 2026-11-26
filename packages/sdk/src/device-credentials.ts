import type { components } from "@foxytail/contracts";
import type { Transport } from "./index.ts";
import { ApiError } from "./errors.ts";
import { validateOrigin, serverDescriptor } from "./server-origin.ts";

export type DeviceCredential = components["schemas"]["DeviceCredential"] & {
  refresh_request_id?: string;
};

export interface DeviceCredentialVault {
  read(): Promise<string | null>;
  replace(expected: string, value: string): Promise<boolean>;
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const token = /^[a-f0-9]{64}$/;
const platform = globalThis as unknown as {
  performance: { now(): number };
  crypto: { randomUUID(): string };
};
const fields = [
  "server_id",
  "session_id",
  "access_token",
  "refresh_token",
  "access_expires_at",
  "refresh_expires_at",
  "server_time",
];

export function deviceCredential(value: unknown, serverId?: string): DeviceCredential {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ApiError("invalid_device_credential", 401);
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).some((key) => !fields.includes(key) && key !== "refresh_request_id") ||
    fields.some((key) => typeof input[key] !== "string") ||
    !uuid.test(String(input.server_id)) ||
    !uuid.test(String(input.session_id)) ||
    (serverId !== undefined && input.server_id !== serverId) ||
    !token.test(String(input.access_token)) ||
    !token.test(String(input.refresh_token)) ||
    ("refresh_request_id" in input &&
      (typeof input.refresh_request_id !== "string" || !uuid.test(input.refresh_request_id))) ||
    ![input.access_expires_at, input.refresh_expires_at, input.server_time].every(
      (time) =>
        typeof time === "string" &&
        /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:[Zz]|[+-]\d{2}:\d{2})$/.test(
          time,
        ) &&
        Number.isFinite(Date.parse(time)),
    ) ||
    Date.parse(String(input.access_expires_at)) <= Date.parse(String(input.server_time)) ||
    Date.parse(String(input.refresh_expires_at)) < Date.parse(String(input.access_expires_at))
  )
    throw new ApiError("invalid_device_credential", 401);
  return Object.fromEntries(
    [...fields, "refresh_request_id"].filter((key) => key in input).map((key) => [key, input[key]]),
  ) as DeviceCredential;
}

export function parseDeviceCredential(value: string, serverId?: string): DeviceCredential {
  if (value.length > 4096) throw new ApiError("invalid_device_credential", 401);
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new ApiError("invalid_device_credential", 401);
  }
  return deviceCredential(parsed, serverId);
}

export function pairingCredential(value: unknown, serverId: string): DeviceCredential {
  if (!value || typeof value !== "object") throw new ApiError("invalid_device_credential", 401);
  const input = value as Record<string, unknown>;
  return deviceCredential(Object.fromEntries(fields.map((key) => [key, input[key]])), serverId);
}

export class DeviceCredentials {
  initial: string;
  private serialized: string;
  private credential: DeviceCredential;
  private vault: DeviceCredentialVault | null;
  private deadline = 0;
  private active = true;
  private flight: Promise<string> | null = null;
  private origin: string;
  private transport: Transport;

  constructor(
    value: string,
    origin: string,
    transport: Transport,
    vault?: DeviceCredentialVault,
    allowLoopback = false,
  ) {
    this.initial = value;
    this.origin = validateOrigin(origin, allowLoopback);
    this.transport = transport;
    this.serialized = value;
    this.credential = parseDeviceCredential(value);
    this.vault = vault ?? null;
    this.accept(value, false);
  }

  private accept(value: string, received: boolean) {
    const credential = parseDeviceCredential(value, this.credential.server_id);
    if (credential.session_id !== this.credential.session_id)
      throw new ApiError("device_credential_changed", 409);
    this.serialized = value;
    this.credential = credential;
    const duration = Math.min(
      86_400_000,
      Date.parse(credential.access_expires_at) - Date.parse(credential.server_time),
      received ? Infinity : Date.parse(credential.access_expires_at) - Date.now(),
    );
    const margin = Math.min(
      30_000,
      Math.max(
        0,
        (Date.parse(credential.refresh_expires_at) - Date.parse(credential.access_expires_at)) / 2,
      ),
    );
    this.deadline = platform.performance.now() + Math.max(0, duration - margin);
  }

  snapshot() {
    return this.serialized;
  }

  protect(vault: DeviceCredentialVault) {
    this.vault = vault;
  }

  clear() {
    this.active = false;
    this.initial = "";
    this.serialized = "";
    this.credential = { ...this.credential, access_token: "", refresh_token: "" };
  }

  async authorization(failedToken?: string): Promise<string> {
    if (!this.active) throw new ApiError("session_changed", 409);
    if (this.flight) return this.flight;
    if (
      !this.credential.refresh_request_id &&
      (!failedToken || failedToken !== this.credential.access_token) &&
      platform.performance.now() < this.deadline
    )
      return this.credential.access_token;
    const flight = this.refresh(failedToken ?? this.credential.access_token);
    this.flight = flight;
    try {
      return await flight;
    } finally {
      if (this.flight === flight) this.flight = null;
    }
  }

  private async refresh(failedToken?: string): Promise<string> {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this.vault) {
        const latest = await this.vault.read();
        if (!latest) throw new ApiError("sign_in_required", 401);
        if (!this.active) throw new ApiError("session_changed", 409);
        if (latest !== this.serialized) this.accept(latest, false);
      }
      if (
        !this.credential.refresh_request_id &&
        failedToken &&
        failedToken !== this.credential.access_token &&
        platform.performance.now() < this.deadline
      )
        return this.credential.access_token;
      const previous = this.serialized;
      const pending = JSON.stringify({
        ...this.credential,
        refresh_request_id: this.credential.refresh_request_id ?? platform.crypto.randomUUID(),
      });
      if (previous !== pending && this.vault && !(await this.vault.replace(previous, pending)))
        continue;
      if (!this.active) throw new ApiError("session_changed", 409);
      this.accept(pending, false);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 20_000);
      let response: Awaited<ReturnType<Transport>>;
      let value: unknown;
      try {
        const discovery = await this.transport(`${this.origin}/.well-known/media-platform`, {
          redirect: "error",
          credentials: "omit",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!this.active) throw new ApiError("session_changed", 409);
        if (!discovery.ok) throw new ApiError("request_failed", discovery.status);
        if (serverDescriptor(await discovery.json()).serverId !== this.credential.server_id)
          throw new ApiError("server_mismatch", 409);
        if (!this.active) throw new ApiError("session_changed", 409);
        response = await this.transport(`${this.origin}/api/v1/auth/device/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "omit",
          redirect: "error",
          cache: "no-store",
          signal: controller.signal,
          body: JSON.stringify({
            server_id: this.credential.server_id,
            refresh_token: this.credential.refresh_token,
            request_id: this.credential.refresh_request_id,
          }),
        });
        value = await response.json();
      } finally {
        clearTimeout(timeout);
      }
      if (!this.active) throw new ApiError("session_changed", 409);
      if (!response.ok) {
        const code =
          value && typeof value === "object" && "error" in value
            ? String(value.error)
            : "request_failed";
        if (response.status === 409 && code === "device_credential_changed" && this.vault) {
          const latest = await this.vault.read();
          if (latest && latest !== this.serialized) {
            this.accept(latest, false);
            continue;
          }
        }
        throw new ApiError(code, response.status);
      }
      let credential: DeviceCredential;
      try {
        credential = deviceCredential(value, this.credential.server_id);
      } catch {
        throw new ApiError("invalid_refresh_response", 502);
      }
      if (
        credential.session_id !== this.credential.session_id ||
        credential.access_token === this.credential.access_token ||
        credential.refresh_token === this.credential.refresh_token ||
        credential.refresh_request_id
      )
        throw new ApiError("invalid_refresh_response", 502);
      const replacement = JSON.stringify(credential);
      if (!this.active) throw new ApiError("session_changed", 409);
      if (this.vault && !(await this.vault.replace(pending, replacement))) continue;
      if (!this.active) throw new ApiError("session_changed", 409);
      this.accept(replacement, true);
      return credential.access_token;
    }
    throw new ApiError("device_credential_changed", 409);
  }
}
