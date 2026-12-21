import { randomBytes } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "./fixtures";

const desktopOrigin = "http://127.0.0.1:43992";

async function claim(request: APIRequestContext, origin: string) {
  const { server_id: serverId } = await (await request.get("/.well-known/media-platform")).json();
  return request.post("/api/v1/device-invitations/claim", {
    headers: { Origin: origin },
    data: {
      clientId: "foxytail-windows",
      deviceName: "Desktop origin regression",
      invitationCode: randomBytes(32).toString("hex"),
      serverId,
    },
  });
}

test("desktop development origin reaches the pairing API", async ({ request }) => {
  const preflight = await request.fetch("/api/v1/device-invitations/claim", {
    method: "OPTIONS",
    headers: {
      Origin: desktopOrigin,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type",
    },
  });
  expect(preflight.ok()).toBe(true);
  expect(preflight.headers()["access-control-allow-origin"]).toBe(desktopOrigin);
  const claimed = await claim(request, desktopOrigin);
  expect(claimed.status()).toBe(404);
  expect((await claimed.json()).reason).toBe("invalid_or_expired_invitation");
  expect(claimed.headers()["access-control-allow-origin"]).toBe(desktopOrigin);
});

test("untrusted origins cannot claim an invitation", async ({ request }) => {
  for (const origin of ["https://unrelated.example", "http://127.0.0.1:43999"]) {
    const response = await claim(request, origin);
    expect(response.status()).toBe(403);
    expect((await response.json()).reason).toBe("origin_rejected");
    expect(response.headers()["access-control-allow-origin"]).toBeUndefined();
  }
});

test("desktop development origin still validates cookie sessions", async ({ request }) => {
  const response = await request.post("/api/v1/device-invitations", {
    headers: { Origin: desktopOrigin, Cookie: "__Host-foxytail_session=invalid" },
  });
  expect(response.status()).toBe(401);
  expect((await response.json()).reason).toBe("sign_in_required");
});
