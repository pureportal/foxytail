import { test, expect, openScreen, openSettingsPage } from "./fixtures";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { newznabFixture } from "../fixtures/newznab";

test("indexers can be reordered and new ones start last", async ({ page }) => {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid indexer priority schema");
  const database = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await database.connect();
  const fixture = await newznabFixture("Priority", "<unused/>");
  const prefix = `Priority-${randomUUID()}`;
  const created: string[] = [];
  try {
    await page.goto("/");
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    const identity = await (await page.request.get("/api/v1/auth/me")).json();
    for (const name of ["Treasure", "Finder"]) {
      const response = await page.request.post("/api/v1/integrations", {
        headers: { "X-CSRF-Token": identity.csrf },
        data: {
          kind: "newznab",
          name: `${prefix}-${name}`,
          base_url: fixture.url,
          secret: fixture.secret,
        },
      });
      expect(response.status()).toBe(200);
      created.push((await response.json()).id);
    }
    const order = async () =>
      (
        (await (await page.request.get("/api/v1/integrations")).json()) as {
          id: string;
          kind: string;
        }[]
      )
        .filter((integration) => integration.kind === "newznab" && created.includes(integration.id))
        .map((integration) => integration.id);
    expect(await order()).toEqual(created);
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Indexers");
    const list = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Indexers", exact: true }) })
      .getByRole("list");
    const names = list.getByRole("heading", { level: 3 });
    await expect(names).toHaveText([`${prefix}-Treasure`, `${prefix}-Finder`]);
    await expect(
      list.getByRole("button", { name: `Move ${prefix}-Treasure up`, exact: true }),
    ).toBeDisabled();
    await expect(
      list.getByRole("button", { name: `Move ${prefix}-Finder down`, exact: true }),
    ).toBeDisabled();
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/indexer-priority") &&
        response.request().method() === "PUT",
    );
    await list.getByRole("button", { name: `Move ${prefix}-Finder up`, exact: true }).click();
    expect((await saved).status()).toBe(204);
    await expect(names).toHaveText([`${prefix}-Finder`, `${prefix}-Treasure`]);
    expect(await order()).toEqual([created[1], created[0]]);
    await page.reload();
    await expect(names).toHaveText([`${prefix}-Finder`, `${prefix}-Treasure`]);
    await list.getByRole("button", { name: `Move ${prefix}-Finder down`, exact: true }).click();
    await expect(names).toHaveText([`${prefix}-Treasure`, `${prefix}-Finder`]);
    expect(await order()).toEqual(created);
  } finally {
    if (created.length) {
      await database.query(
        `DELETE FROM "${schema}".provider_operations WHERE integration_id=ANY($1::uuid[])`,
        [created],
      );
      await database.query(`DELETE FROM "${schema}".integrations WHERE id=ANY($1::uuid[])`, [
        created,
      ]);
    }
    await database.end();
    await fixture.close();
  }
});
