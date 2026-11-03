import { test, expect, openScreen } from "./fixtures";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { newznabFixture } from "../fixtures/newznab";

test("integration checks queue, cancel, recover and keep each row's result separate", async ({
  page,
}) => {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema))
    throw new Error("Invalid integration-check fixture schema");
  const database = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await database.connect();
  const fixture = await newznabFixture("Diagnostics", "<unused/>");
  const integrations: string[] = [];
  const name = `Checks-${randomUUID()}`;
  let locked = false;
  const scope = `foxytail:${schema}:Provider`;
  try {
    await page.goto("/");
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    const identity = await (await page.request.get("/api/v1/auth/me")).json();
    const headers = { "X-CSRF-Token": identity.csrf };
    for (const suffix of ["first", "second"]) {
      const created = await page.request.post("/api/v1/integrations", {
        headers,
        data: {
          kind: "newznab",
          name: `${name}-${suffix}`,
          base_url: fixture.url,
          secret: fixture.secret,
        },
      });
      expect(created.status()).toBe(200);
      integrations.push((await created.json()).id);
    }
    await openScreen(page, "Settings");
    await page.getByRole("tab", { name: "Server", exact: true }).click();
    const settings = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Integrations", exact: true }) });
    const first = settings
      .locator("li")
      .filter({ has: page.getByText(`${name}-first`, { exact: true }) });
    const second = settings
      .locator("li")
      .filter({ has: page.getByText(`${name}-second`, { exact: true }) });
    await database.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [scope]);
    locked = true;
    const accepted = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/integrations/${integrations[0]}/test`) &&
        response.request().method() === "POST",
    );
    await first.getByRole("button", { name: "Test integration", exact: true }).click();
    const started = await accepted;
    expect(started.status()).toBe(202);
    const { id } = await started.json();
    await expect(first.getByRole("button", { name: "Testing…", exact: true })).toBeDisabled();
    await expect(
      second.getByRole("button", { name: "Test integration", exact: true }),
    ).toBeEnabled();
    expect((await (await page.request.get(`/api/v1/provider-operations/${id}`)).json()).state).toBe(
      "queued",
    );
    await first.getByRole("button", { name: "Cancel test", exact: true }).click();
    await expect(
      first.getByRole("button", { name: "Test integration", exact: true }),
    ).toBeEnabled();
    expect((await (await page.request.get(`/api/v1/provider-operations/${id}`)).json()).state).toBe(
      "cancelled",
    );
    await database.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [scope]);
    locked = false;
    await first.getByRole("button", { name: "Test integration", exact: true }).click();
    await expect(first.getByRole("status")).toHaveText("Connected", { timeout: 30000 });
    await expect(second.getByRole("status")).toHaveCount(0);
    expect(fixture.capabilityChecks()).toBe(1);
    const caps = await page.request.post(`/api/v1/integrations/${integrations[0]}/capabilities`, {
      headers,
    });
    expect(caps.status()).toBe(202);
    const { id: capabilities } = await caps.json();
    const result = async () =>
      await (await page.request.get(`/api/v1/provider-operations/${capabilities}`)).json();
    await expect.poll(async () => (await result()).state, { timeout: 30000 }).toBe("ready");
    expect((await result()).result.capabilities.max_limit).toBe(100);
    await first.getByRole("button", { name: "Disable integration", exact: true }).click();
    await expect(
      first.getByRole("button", { name: "Test integration", exact: true }),
    ).toBeDisabled();
    await expect(first.getByRole("status")).toHaveCount(0);
    await first.getByRole("button", { name: "Enable integration", exact: true }).click();
    await expect(
      first.getByRole("button", { name: "Test integration", exact: true }),
    ).toBeEnabled();
    await first.getByRole("button", { name: "Test integration", exact: true }).click();
    await expect(first.getByRole("status")).toHaveText("Connected", { timeout: 30000 });
    expect(fixture.capabilityChecks()).toBe(2);
    expect(fixture.stats()).toEqual({ searches: 0, grabs: 0, errors: [] });
  } finally {
    if (locked) await database.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [scope]);
    if (integrations.length) {
      await database.query(
        `DELETE FROM "${schema}".provider_operations WHERE integration_id=ANY($1::uuid[])`,
        [integrations],
      );
      await database.query(`DELETE FROM "${schema}".integrations WHERE id=ANY($1::uuid[])`, [
        integrations,
      ]);
    }
    await database.end();
    await fixture.close();
  }
});
