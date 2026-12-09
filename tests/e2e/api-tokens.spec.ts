import { expect, request, test } from "@playwright/test";

test("API tokens never expire, authorize requests and stop working when revoked", async ({
  baseURL,
}) => {
  const session = await request.newContext({ baseURL });
  const login = await session.post("/auth/password/sign-in", {
    headers: { origin: new URL(baseURL!).origin },
    data: { email: process.env.E2E_ADMIN_EMAIL, password: process.env.E2E_ADMIN_PASSWORD },
  });
  expect(login.status()).toBe(200);
  const { csrf } = (await (await session.get("/api/v1/auth/me")).json()) as { csrf: string };
  const headers = { "x-csrf-token": csrf };
  const invalid = await session.post("/api/v1/auth/api-tokens", { headers, data: { name: " " } });
  expect(invalid.status()).toBe(400);
  const created = await session.post("/api/v1/auth/api-tokens", {
    headers,
    data: { name: "Hearth" },
  });
  expect(created.status()).toBe(201);
  const { id, token } = (await created.json()) as { id: string; token: string };

  const app = await request.newContext({
    baseURL,
    extraHTTPHeaders: { authorization: `Bearer ${token}` },
  });
  const me = await app.get("/api/v1/auth/me");
  expect(me.status()).toBe(200);
  expect(await me.json()).toMatchObject({ profile_name: "e2e-admin", admin: true });
  expect((await app.get("/api/v1/activity/streams")).status()).toBe(200);
  expect((await app.get("/api/v1/requests/summary")).status()).toBe(200);

  const devices = (await (await session.get("/api/v1/devices")).json()) as {
    id: string;
    api_token: boolean;
    expires_at: string;
  }[];
  expect(devices.find((device) => device.id === id)).toMatchObject({
    api_token: true,
    expires_at: expect.stringMatching(/^9999-12-31/),
  });

  expect((await session.delete(`/api/v1/devices/${id}`, { headers })).status()).toBe(204);
  expect((await app.get("/api/v1/auth/me")).status()).toBe(401);
  await app.dispose();
  await session.dispose();
});
