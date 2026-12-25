import { readFile } from "node:fs/promises";
import path from "node:path";
import { test as setup, expect } from "@playwright/test";

async function setupLink() {
  const log = path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "serve.log");
  let link: string | undefined;
  await expect(async () => {
    link = (await readFile(log, "utf8")).match(/https?:\/\/[^\s"]+#token=[\w-]+/g)?.at(-1);
    expect(link).toBeTruthy();
  }).toPass({ timeout: 60000 });
  return link!;
}

setup("first run creates the owner, then chooses sign-in settings", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Create owner account", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Setup token", { exact: true })).toBeVisible();
  await page.goto("about:blank");
  await page.goto(await setupLink());
  await expect(page.getByLabel("Setup token", { exact: true })).toHaveCount(0);
  await page.getByLabel("Email address", { exact: true }).fill(process.env.E2E_ADMIN_EMAIL!);
  await page.getByLabel("Name", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign-in", exact: true })).toBeVisible();
  await page.getByLabel("Only me and my household", { exact: true }).check();
  await page.getByRole("button", { name: "Finish setup", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Main", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Main", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Finish setup", exact: true })).toHaveCount(0);
});
