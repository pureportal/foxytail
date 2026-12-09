import type { DeviceCredential, Transport } from "../../packages/sdk/src/index.ts";

export function credential(fields: Partial<DeviceCredential> = {}): DeviceCredential {
  const now = Date.now();
  return {
    client_id: "foxytail-tv",
    server_id: "00000000-0000-4000-8000-000000000001",
    session_id: "00000000-0000-4000-8000-000000000002",
    access_token: "a".repeat(64),
    refresh_token: "c".repeat(64),
    access_expires_at: new Date(now + 900_000).toISOString(),
    refresh_expires_at: new Date(now + 30 * 86400_000).toISOString(),
    server_time: new Date(now).toISOString(),
    ...fields,
  };
}

export function tokens(value: DeviceCredential) {
  return {
    token_type: "Bearer",
    server_id: value.server_id,
    session_id: value.session_id,
    access_token: value.access_token,
    refresh_token: value.refresh_token,
    expires_in: 900,
    refresh_expires_in: 30 * 86400,
  };
}

export function trustedRefreshTransport(transport: Transport): Transport {
  return async (url, options) => {
    if (url.endsWith("/.well-known/media-platform"))
      return {
        ok: true,
        status: 200,
        json: async () => ({ server_id: credential().server_id, api_version: "1" }),
      };
    return transport(url, options);
  };
}
