import { test, expect } from "./fixtures";

const desktopOrigin = "http://127.0.0.1:43992";

test("desktop development origin can start, poll, and cancel pairing", async ({ request }) => {
  const headers = { Origin: desktopOrigin };
  const preflight = await request.fetch("/api/v1/auth/device/start", {
    method: "OPTIONS",
    headers: {
      ...headers,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type",
    },
  });
  expect(preflight.ok()).toBe(true);
  expect(preflight.headers()["access-control-allow-origin"]).toBe(desktopOrigin);

  const started = await request.post("/api/v1/auth/device/start", {
    headers,
    data: { device_name: "Desktop origin regression" },
  });
  expect(started.status()).toBe(200);
  expect(started.headers()["access-control-allow-origin"]).toBe(desktopOrigin);
  const challenge = await started.json();
  try {
    const polled = await request.post("/api/v1/auth/device/poll", {
      headers,
      data: { device_code: challenge.device_code },
    });
    expect(polled.status()).toBe(200);
    expect(await polled.json()).toEqual({ status: "pending" });
  } finally {
    const cancelled = await request.post("/api/v1/device-pairings/cancel", {
      headers,
      data: { device_code: challenge.device_code },
    });
    expect(cancelled.status()).toBe(204);
  }
});

test("untrusted origins cannot start pairing", async ({ request }) => {
  for (const origin of ["https://unrelated.example", "http://127.0.0.1:43999"]) {
    const response = await request.post("/api/v1/auth/device/start", {
      headers: { Origin: origin },
      data: { device_name: "Rejected origin" },
    });
    expect(response.status()).toBe(403);
    expect(await response.json()).toEqual({ error: "origin_rejected" });
    expect(response.headers()["access-control-allow-origin"]).toBeUndefined();
  }
});

test("desktop development origin still validates cookie sessions", async ({ request }) => {
  const response = await request.post("/api/v1/auth/device/start", {
    headers: { Origin: desktopOrigin, Cookie: "media_session=invalid" },
    data: { device_name: "Invalid session" },
  });
  expect(response.status()).toBe(401);
  expect(await response.json()).toEqual({ error: "sign_in_required" });
});
