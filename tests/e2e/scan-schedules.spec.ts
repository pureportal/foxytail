import { test, expect, openScreen, openSettingsPage, showAdvancedSettings } from "./fixtures";
import { mkdir, copyFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

test("scan schedules persist, discover actual files, reject stale edits and disable", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid schema");
  const root = path.resolve("data", schema, "scheduled-scans");
  await mkdir(root, { recursive: true });
  await copyFile(
    path.resolve("data", schema, "music", "track.flac"),
    path.join(root, "First.flac"),
  );
  const response = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "Scheduled scan library", folders: [{ kind: "music", path: root }] },
  });
  expect(response.status()).toBe(200);
  const library = await response.json();
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await db.connect();
  try {
    const count = async () =>
      (await (await page.request.get(`/api/v1/items?library_id=${library.id}`)).json()).items
        .length;
    await expect.poll(count, { timeout: 30000 }).toBe(1);
    await openScreen(page, "Settings");
    await showAdvancedSettings(page);
    await openSettingsPage(page, "Libraries");
    const row = page
      .getByRole("listitem")
      .filter({ has: page.getByText("Scheduled scan library", { exact: true }) });
    await row.getByRole("button", { name: "Scan schedule", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Scan schedule", exact: true });
    await expect(dialog.getByLabel("Automatic scans")).toBeEnabled();
    await dialog.getByLabel("Automatic scans").check();
    await dialog.getByLabel("Interval (minutes)").fill("5");
    const saving = () =>
      page.waitForResponse(
        (reply) =>
          reply.url().endsWith(`/libraries/${library.id}/scan-schedule`) &&
          reply.request().method() === "PUT",
      );
    let saved = saving();
    await dialog.getByRole("button", { name: "Save scan schedule" }).click();
    expect((await saved).status()).toBe(200);
    await expect(dialog.locator("time")).toBeVisible();
    await dialog.getByRole("button", { name: "Close scan schedule" }).click();
    await row.getByRole("button", { name: "Scan schedule", exact: true }).click();
    await expect(dialog.getByLabel("Automatic scans")).toBeChecked();
    await expect(dialog.getByLabel("Interval (minutes)")).toHaveValue("5");
    await copyFile(
      path.resolve("data", schema, "music", "second.flac"),
      path.join(root, "Second.flac"),
    );
    await db.query(
      `UPDATE "${schema}".libraries SET next_scan_at=now()-interval '1 second' WHERE id=$1`,
      [library.id],
    );
    await expect.poll(count, { timeout: 30000 }).toBe(2);
    await expect
      .poll(
        async () => {
          const result = await db.query(
            `SELECT next_scan_at>clock_timestamp() AS scheduled FROM "${schema}".libraries WHERE id=$1`,
            [library.id],
          );
          return result.rows[0].scheduled;
        },
        { timeout: 30000 },
      )
      .toBe(true);
    const next = await (
      await page.request.get(`/api/v1/libraries/${library.id}/scan-schedule`)
    ).json();
    expect(next.revision).toBe(1);
    await mkdir(path.join(root, "nested"), { recursive: true });
    await copyFile(
      path.resolve("data", schema, "music", "track.flac"),
      path.join(root, "nested", "Third.flac"),
    );
    await expect.poll(count, { timeout: 30000 }).toBe(3);
    const afterHint = await (
      await page.request.get(`/api/v1/libraries/${library.id}/scan-schedule`)
    ).json();
    expect(afterHint).toEqual(next);
    const changed = await page.request.put(`/api/v1/libraries/${library.id}/scan-schedule`, {
      headers: { "X-CSRF-Token": identity.csrf },
      data: { revision: 1, interval_seconds: 600 },
    });
    expect(changed.status()).toBe(200);
    saved = saving();
    await dialog.getByRole("button", { name: "Save scan schedule" }).click();
    expect((await saved).status()).toBe(409);
    await expect(dialog.getByRole("alert")).toContainText("Close and reopen");
    await dialog.getByRole("button", { name: "Close scan schedule" }).click();
    await row.getByRole("button", { name: "Scan schedule", exact: true }).click();
    await expect(dialog.getByLabel("Interval (minutes)")).toHaveValue("10");
    await dialog.getByLabel("Automatic scans").uncheck();
    saved = saving();
    await dialog.getByRole("button", { name: "Save scan schedule" }).click();
    const disabled = await (await saved).json();
    expect(disabled).toEqual({ interval_seconds: null, next_scan_at: null, revision: 3 });
    await expect(dialog.locator("time")).toHaveCount(0);
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close scan schedule" }).click();
    await page.reload();
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Libraries");
    await row.getByRole("button", { name: "Scan schedule", exact: true }).click();
    await expect(dialog.getByLabel("Automatic scans")).not.toBeChecked();
    await copyFile(
      path.resolve("data", schema, "music", "second.flac"),
      path.join(root, "After disable.flac"),
    );
    await page.waitForTimeout(8000);
    expect(await count()).toBe(3);
  } finally {
    await db.query(`DELETE FROM "${schema}".jobs WHERE payload->>'library_id'=$1`, [library.id]);
    await db.query(`DELETE FROM "${schema}".libraries WHERE id=$1`, [library.id]);
    await db.end();
  }
});
