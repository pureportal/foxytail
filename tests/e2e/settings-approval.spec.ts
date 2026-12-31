import {
  test,
  expect,
  openScreen,
  openSettingsPage,
  showAdvancedSettings,
  signInAsAdmin,
} from "./fixtures";
import type { Page } from "@playwright/test";
import type { Identity } from "@foxytail/contracts";
import pg from "pg";

async function signInLongAgo(page: Page) {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid approval test schema");
  await signInAsAdmin(page);
  const { sessionId }: Identity = await (await page.request.get("/api/v1/me")).json();
  const database = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await database.connect();
  try {
    const updated = await database.query(
      `UPDATE "${schema}".auth_sessions SET auth_time=now()-interval '1 hour' WHERE id_hash=(SELECT auth_session FROM "${schema}".sessions WHERE id=$1)`,
      [sessionId],
    );
    expect(updated.rowCount).toBe(1);
  } finally {
    await database.end();
  }
  await page.reload();
}

test("every settings page opens without confirming the password again", async ({ page }) => {
  await signInLongAgo(page);
  const refused: string[] = [];
  page.on("response", (response) => {
    if (response.status() === 403) refused.push(new URL(response.url()).pathname);
  });
  await openScreen(page, "Settings");
  await showAdvancedSettings(page);
  const tabs = await page.getByRole("tab").allTextContents();
  expect(tabs.length).toBeGreaterThan(15);
  for (const name of tabs) {
    await openSettingsPage(page, name);
    const panel = page.getByRole("tabpanel", { name, exact: true });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("status", { name: /^Loading/ })).toHaveCount(0);
    await expect(panel.getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  expect(refused).toEqual([]);
});

test("saving a setting confirms the password once and keeps the draft when cancelled", async ({
  page,
}) => {
  await signInLongAgo(page);
  await openScreen(page, "Settings");
  await showAdvancedSettings(page);
  await openSettingsPage(page, "Naming");
  const panel = page.getByRole("tabpanel", { name: "Naming", exact: true });
  const file = panel.getByLabel("File", { exact: true });
  const save = panel.getByRole("button", { name: "Save", exact: true });
  const confirmation = page.getByRole("dialog", { name: "Confirm your identity", exact: true });
  await file.fill("{title} ({year})");
  await save.click();
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(file).toHaveValue("{title} ({year})");
  await expect(save).toBeEnabled();

  await save.click();
  await confirmation.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await confirmation.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(panel.getByRole("status")).toHaveText("Saved");
  await expect(file).toHaveValue("{title} ({year})");

  await panel.getByRole("button", { name: "Use default", exact: true }).click();
  await save.click();
  await expect(panel.getByRole("status")).toHaveText("Saved");
  await expect(confirmation).toHaveCount(0);
});
