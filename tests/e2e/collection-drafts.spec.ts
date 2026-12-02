import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type { Identity, Library, Collection } from "@foxytail/contracts";
import { test, expect, type Page, type BrowserContext, openScreen } from "./fixtures";
import { removeTestLibraries } from "./support/library-cleanup";

let cookies: Awaited<ReturnType<BrowserContext["cookies"]>> = [];
const librariesToRemove: string[] = [];

test.afterAll(async () => {
  await removeTestLibraries(librariesToRemove);
});

async function openCollections(page: Page) {
  if (cookies.length) await page.context().addCookies(cookies);
  await page.goto("/");
  if (!cookies.length) {
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    cookies = await page.context().cookies();
  }
  const identity: Identity = await (await page.request.get("/api/v1/auth/me")).json();
  const root = path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "draft-music");
  const libraries: Library[] = await (await page.request.get("/api/v1/libraries")).json();
  let library = libraries.find((library) => library.name === "Draft music");
  if (!library) {
    await mkdir(root, { recursive: true });
    const response = await page.request.post("/api/v1/libraries", {
      headers: { "X-CSRF-Token": identity.csrf },
      data: { name: "Draft music", roots: [{ folder: root }] },
    });
    expect(response.ok()).toBe(true);
    library = (await response.json()) as Library;
    librariesToRemove.push(library.id);
  }
  const created = await page.request.post("/api/v1/collections", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { library_id: library.id, name: `First collection ${randomUUID().slice(0, 8)}` },
  });
  expect(created.ok()).toBe(true);
  const collection: Collection = await created.json();
  await openScreen(page, "Collections");
  const panel = page.getByRole("region", { name: "Saved library", exact: true });
  await expect(panel.getByRole("button", { name: `${collection.name} 0 items` })).toBeVisible();
  return { panel, library, collection };
}

async function openRenameDialog(page: Page, panel: ReturnType<Page["getByRole"]>, name: string) {
  await panel.getByRole("button", { name: `${name} 0 items` }).click();
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await panel.getByRole("button", { name: "Rename collection", exact: true }).click();
  return page.getByRole("dialog", { name: "Rename collection", exact: true });
}

async function expectAccessibleFit(page: Page) {
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test("collection creation drafts survive dismissal attempts, reload prompts and library changes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { panel, library } = await openCollections(page);
  await panel.getByRole("button", { name: "Create collection", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create collection", exact: true });
  const name = dialog.getByLabel("Name", { exact: true });
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  await name.fill("Unfinished collection");
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(name).toHaveValue("Unfinished collection");
  await expect(name).toBeFocused();
  await dialog.getByRole("combobox", { name: "Library", exact: true }).selectOption(library.id);
  await expect(name).toHaveValue("Unfinished collection");
  await Promise.all([
    page.waitForEvent("dialog", { timeout: 5000 }).then(async (prompt) => {
      expect(prompt.type()).toBe("beforeunload");
      await prompt.dismiss();
    }),
    page.evaluate(() => window.location.reload()),
  ]);
  await expect(name).toHaveValue("Unfinished collection");
  await close.click();
  await dialog.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await panel.getByRole("button", { name: "Create collection", exact: true }).click();
  await expect(name).toHaveValue("");
  await name.fill("Reverted draft");
  await name.fill("");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await openScreen(page, "Home");
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("collection renames keep unfinished edits until they are discarded", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  const { panel, collection } = await openCollections(page);
  const dialog = await openRenameDialog(page, panel, collection.name);
  const name = dialog.getByLabel("Name", { exact: true });
  await expect(name).toHaveValue(collection.name);
  await name.fill("Unfinished rename");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const keep = dialog.getByRole("button", { name: "Keep editing", exact: true });
  await expect(keep).toBeFocused();
  await expectAccessibleFit(page);
  await keep.click();
  await expect(name).toHaveValue("Unfinished rename");
  await name.fill(collection.name);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await panel.getByRole("button", { name: "Rename collection", exact: true }).click();
  await name.fill("Discarded rename");
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(panel.getByRole("heading", { name: collection.name, exact: true })).toBeVisible();
});

test("failed collection creation retains the draft and a real retry prevents duplicate submissions", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const { panel, library } = await openCollections(page);
  await panel.getByRole("button", { name: "Create collection", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create collection", exact: true });
  const form = dialog.getByRole("form", { name: "Create collection", exact: true });
  const nameField = form.getByLabel("Name", { exact: true });
  const name = `Retried collection ${randomUUID().slice(0, 8)}`;
  await nameField.fill(name);
  await form.getByRole("combobox", { name: "Library", exact: true }).selectOption(library.id);
  const pattern = "**/api/v1/collections";
  await page.route(pattern, async (route) => {
    if (route.request().method() === "POST")
      await route.fulfill({ status: 503, json: { error: "service_unavailable" } });
    else await route.continue();
  });
  await form.getByRole("button", { name: "Create collection", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(nameField).toHaveValue(name);
  await page.unrouteAll({ behavior: "wait" });
  let release!: () => void;
  let received!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const responseReady = new Promise<void>((resolve) => {
    received = resolve;
  });
  let writes = 0;
  await page.route(pattern, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    writes++;
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    received();
    await held;
    await route.fulfill({ response });
  });
  try {
    await form.getByRole("button", { name: "Create collection", exact: true }).click();
    await responseReady;
    await expect(form).toHaveAttribute("aria-busy", "true");
    await expect(nameField).toBeDisabled();
    await expect(form.getByRole("combobox", { name: "Library", exact: true })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeDisabled();
    await form.evaluate((element: HTMLFormElement) => {
      element.requestSubmit();
      element.requestSubmit();
    });
    await expect(nameField).toHaveValue(name);
    release();
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByRole("heading", { name, exact: true })).toBeVisible();
    expect(writes).toBe(1);
    const saved = await (
      await page.request.get(`/api/v1/collections?library_id=${library.id}`)
    ).json();
    expect(saved.items.filter((collection: Collection) => collection.name === name)).toHaveLength(
      1,
    );
    await openScreen(page, "Home");
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
  }
});

test("collection renames retain failed edits and a real retry prevents duplicate submissions", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { panel, collection: selected } = await openCollections(page);
  const dialog = await openRenameDialog(page, panel, selected.name);
  const form = dialog.getByRole("form", { name: "Rename collection", exact: true });
  const nameField = form.getByLabel("Name", { exact: true });
  const save = form.getByRole("button", { name: "Save changes", exact: true });
  await nameField.fill("Retried rename");
  const pattern = `**/api/v1/collections/${selected.id}`;
  await page.route(pattern, async (route) => {
    if (route.request().method() === "PUT")
      await route.fulfill({ status: 503, json: { error: "service_unavailable" } });
    else await route.continue();
  });
  await save.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(nameField).toHaveValue("Retried rename");
  await page.unrouteAll({ behavior: "wait" });
  let release!: () => void;
  let received!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const responseReady = new Promise<void>((resolve) => {
    received = resolve;
  });
  let writes = 0;
  await page.route(pattern, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    writes++;
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    received();
    await held;
    await route.fulfill({ response });
  });
  try {
    await save.click();
    await responseReady;
    await expect(form).toHaveAttribute("aria-busy", "true");
    await expect(nameField).toBeDisabled();
    await form.evaluate((element: HTMLFormElement) => {
      element.requestSubmit();
      element.requestSubmit();
    });
    release();
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByRole("heading", { name: "Retried rename", exact: true })).toBeVisible();
    expect(writes).toBe(1);
    const saved = await (
      await page.request.get(`/api/v1/collections?library_id=${selected.library_id}`)
    ).json();
    expect(saved.items.find((collection: Collection) => collection.id === selected.id).name).toBe(
      "Retried rename",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await expectAccessibleFit(page);
    await openScreen(page, "Home");
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
  }
});
