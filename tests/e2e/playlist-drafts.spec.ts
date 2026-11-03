import { test, expect, type Page, type BrowserContext, openScreen } from "./fixtures";
import type { Identity } from "@foxytail/contracts";
import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";

let cookies: Awaited<ReturnType<BrowserContext["cookies"]>> = [];

async function openPlaylists(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  if (cookies.length) await page.context().addCookies(cookies);
  await page.goto("/");
  if (!cookies.length) {
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    cookies = await page.context().cookies();
  }
  const identity: Identity = await (await page.request.get("/api/v1/auth/me")).json();
  const name = `Draft playlist ${randomUUID().slice(0, 8)}`;
  const response = await page.request.post("/api/v1/music/playlists", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: {
      name,
      definition: {
        kind: "smart",
        rules: { mode: "all", conditions: [{ field: "title", contains: "Track" }] },
      },
    },
  });
  expect(response.ok()).toBe(true);
  const { id }: { id: string } = await response.json();
  await openScreen(page, "Music");
  await page
    .getByRole("navigation", { name: "Music views", exact: true })
    .getByRole("button", { name: "Playlists", exact: true })
    .click();
  const panel = page.getByRole("region", { name: "Playlists", exact: true });
  await expect(panel.getByRole("button", { name, exact: true })).toBeVisible();
  return { panel, id, name };
}

test("playlist creation drafts survive dismissal attempts and reload prompts", async ({ page }) => {
  const { panel } = await openPlaylists(page);
  await panel.getByRole("button", { name: "Create playlist", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create playlist", exact: true });
  const name = dialog.getByLabel("Playlist name", { exact: true });
  const type = dialog.getByRole("combobox", { name: "Type", exact: true });
  await name.fill("Unfinished playlist");
  await type.selectOption("smart");
  await expect(dialog.getByRole("button", { name: "Create playlist", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(name).toHaveValue("Unfinished playlist");
  await Promise.all([
    page.waitForEvent("dialog", { timeout: 5000 }).then(async (prompt) => {
      expect(prompt.type()).toBe("beforeunload");
      await prompt.dismiss();
    }),
    page.evaluate(() => window.location.reload()),
  ]);
  await expect(name).toHaveValue("Unfinished playlist");
  await name.fill("");
  await type.selectOption("manual");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await panel.getByRole("button", { name: "Create playlist", exact: true }).click();
  const createdName = `Created playlist ${randomUUID().slice(0, 8)}`;
  await name.fill(createdName);
  await type.selectOption("smart");
  await dialog.getByLabel("Contains", { exact: true }).fill("Track");
  await dialog.getByRole("button", { name: "Create playlist", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(panel.getByRole("heading", { name: createdName, exact: true })).toBeVisible();
  await page
    .getByRole("navigation", { name: "Main", exact: true })
    .getByRole("button", { name: "Library", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("playlist rule drafts protect dismissal while reverted edits close directly", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const { panel, id, name } = await openPlaylists(page);
  await panel.getByRole("button", { name, exact: true }).click();
  const editRules = panel.getByRole("button", { name: "Edit rules", exact: true });
  await editRules.click();
  const dialog = page.getByRole("dialog", { name: "Edit playlist", exact: true });
  const form = dialog.getByRole("form", { name: "Edit playlist", exact: true });
  const contains = form.getByLabel("Contains", { exact: true });
  const keep = dialog.getByRole("button", { name: "Keep editing", exact: true });
  const discard = dialog.getByRole("button", { name: "Discard changes", exact: true });
  await contains.fill("");
  await page.keyboard.press("Escape");
  await keep.click();
  await expect(contains).toBeFocused();
  await expect(contains).toHaveValue("");
  await page.setViewportSize({ width: 320, height: 844 });
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(keep).toBeFocused();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await discard.click();
  await expect(dialog).toHaveCount(0);
  await expect(panel.getByRole("heading", { name, exact: true })).toBeVisible();
  await editRules.click();
  await expect(contains).toHaveValue("Track");
  const nameField = form.getByLabel("Playlist name", { exact: true });
  const match = form.getByRole("combobox", { name: "Match", exact: true });
  await nameField.fill("Reverted name");
  await nameField.fill(name);
  await match.selectOption("any");
  await match.selectOption("all");
  await form.getByRole("button", { name: "Add rule", exact: true }).click();
  await form.getByRole("button", { name: "Remove rule 2", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await editRules.click();
  await contains.fill("Discard this");
  await page.keyboard.press("Escape");
  await discard.click();
  await expect(dialog).toHaveCount(0);
  const saved = await (await page.request.get(`/api/v1/music/playlists/${id}`)).json();
  expect(saved.name).toBe(name);
  expect(saved.rules.conditions).toEqual([{ field: "title", contains: "Track" }]);
  expect(saved.revision).toBe(1);
  expect(errors).toEqual([]);
});

test("failed playlist saves retain rules and a real retry prevents duplicate writes", async ({
  page,
}) => {
  const { panel, id, name } = await openPlaylists(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await panel.getByRole("button", { name, exact: true }).click();
  await panel.getByRole("button", { name: "Edit rules", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit playlist", exact: true });
  const form = dialog.getByRole("form", { name: "Edit playlist", exact: true });
  const savedName = `Retried playlist ${randomUUID().slice(0, 8)}`;
  await form.getByLabel("Playlist name", { exact: true }).fill(savedName);
  await form.getByLabel("Contains", { exact: true }).fill("Second");
  const routePattern = `**/api/v1/music/playlists/${id}`;
  await page.route(routePattern, async (route) => {
    if (route.request().method() === "PUT")
      await route.fulfill({ status: 503, json: { error: "service_unavailable" } });
    else await route.continue();
  });
  await form.getByRole("button", { name: "Save playlist", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(form.getByLabel("Playlist name", { exact: true })).toHaveValue(savedName);
  await expect(form.getByLabel("Contains", { exact: true })).toHaveValue("Second");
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
  await page.route(routePattern, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    writes++;
    const response = await route.fetch();
    expect(response.status()).toBe(204);
    received();
    await held;
    await route.fulfill({ response });
  });
  try {
    await form.getByRole("button", { name: "Save playlist", exact: true }).click();
    await responseReady;
    await expect(form).toHaveAttribute("aria-busy", "true");
    await expect(form.getByLabel("Playlist name", { exact: true })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeDisabled();
    await expect(
      panel.getByRole("button", { name: "Reload playlist", exact: true }),
    ).toBeDisabled();
    release();
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByRole("heading", { name: savedName, exact: true })).toBeVisible();
    expect(writes).toBe(1);
    const saved = await (await page.request.get(`/api/v1/music/playlists/${id}`)).json();
    expect(saved.name).toBe(savedName);
    expect(saved.rules.conditions).toEqual([{ field: "title", contains: "Second" }]);
    expect(saved.revision).toBe(2);
    await panel.getByRole("button", { name: "Edit rules", exact: true }).click();
    await expect(form.getByLabel("Contains", { exact: true })).toHaveValue("Second");
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await page
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("button", { name: "Library", exact: true })
      .click();
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
  }
});
