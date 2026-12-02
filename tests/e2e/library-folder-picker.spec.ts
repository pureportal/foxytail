import { test, expect, openScreen, openSettingsPage } from "./fixtures";
import type { Library } from "@foxytail/contracts";
import { randomUUID } from "node:crypto";
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { removeTestLibraries } from "./support/library-cleanup";

test("adds a library from a folder chosen in the picker", async ({ page }) => {
  const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
  const parent = `picker-${randomUUID()}`;
  await mkdir(path.join(data, parent, "Media"), { recursive: true });
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  await openScreen(page, "Settings");
  await openSettingsPage(page, "Libraries");
  await page.getByRole("button", { name: "Add library", exact: true }).click();
  const form = page.getByRole("form", { name: "Add library", exact: true });
  const name = `Picker ${randomUUID().slice(0, 8)}`;
  await form.getByLabel("Name", { exact: true }).fill(name);
  const folder = form.getByRole("textbox", { name: "Folder on disk", exact: true });
  await form.getByRole("button", { name: "Browse folders", exact: true }).click();
  const folders = form.getByRole("list", { name: "Folders", exact: true });
  await folders.getByRole("button", { name: parent, exact: true }).click();
  await expect(folder).toHaveValue(parent);
  await folders.getByRole("button", { name: "Media", exact: true }).click();
  await expect(folder).toHaveValue(`${parent}/Media`);
  await expect(folders.getByText("No subfolders", { exact: true })).toBeVisible();
  await folders.getByRole("button", { name: "..", exact: true }).click();
  await expect(folder).toHaveValue(parent);
  await folders.getByRole("button", { name: "Media", exact: true }).click();
  const created = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/libraries") && response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Add library", exact: true }).click();
  const response = await created;
  expect(response.status()).toBe(200);
  const { id } = (await response.json()) as { id: string };
  try {
    const card = page.locator(".library-card").filter({ hasText: name });
    await expect(card.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(card.getByText("Download target")).toHaveCount(0);
    await expect(card.locator(".library-section")).toHaveCount(0);
    expect((await stat(path.join(data, parent, "Media", "Movies", "TV"))).isDirectory()).toBe(true);
    const libraries: Library[] = await (await page.request.get("/api/v1/libraries")).json();
    expect(libraries.find((library) => library.id === id)?.folders.length).toBeGreaterThan(0);
  } finally {
    await removeTestLibraries([id]);
  }
});
