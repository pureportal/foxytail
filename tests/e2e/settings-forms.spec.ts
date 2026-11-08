import {
  test,
  expect,
  type Page,
  type BrowserContext,
  openScreen,
  openSettingsPage,
  showAdvancedSettings,
  createAccount,
  accountPassword,
} from "./fixtures";
import AxeBuilder from "@axe-core/playwright";
import type { Identity, components } from "@foxytail/contracts";
import { randomUUID } from "node:crypto";
import path from "node:path";

let cookies: Awaited<ReturnType<BrowserContext["cookies"]>> = [];

async function openSettings(page: Page) {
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
  await openScreen(page, "Settings");
  await openSettingsPage(page, "Users");
  await expect(page.getByRole("tabpanel")).toHaveAttribute("aria-busy", "false");
}

test("reverting text, checkbox and select edits allows leaving settings without confirmation", async ({
  page,
}) => {
  await openSettings(page);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  const account = page.getByRole("form", { name: "Create account", exact: true });
  await account.getByLabel("Name", { exact: true }).fill("Reverted draft");
  await account.getByLabel("Name", { exact: true }).fill("");
  await account.getByRole("combobox", { name: "Type", exact: true }).selectOption("child");
  await account.getByRole("combobox", { name: "Type", exact: true }).selectOption("standard");
  await page.keyboard.press("Escape");
  await expect(account).toHaveCount(0);
  await openSettingsPage(page, "Libraries");
  await page.getByRole("button", { name: "Add library", exact: true }).click();
  const library = page.getByRole("form", { name: "Add library", exact: true });
  await library.getByRole("combobox", { name: "Folder type", exact: true }).selectOption("music");
  await library.getByRole("combobox", { name: "Folder type", exact: true }).selectOption("movie");
  await page.keyboard.press("Escape");
  await expect(library).toHaveCount(0);
  await openSettingsPage(page, "Indexers");
  await page.getByRole("button", { name: "Add indexer", exact: true }).click();
  const integration = page.getByRole("form", { name: "Add indexer", exact: true });
  await integration.getByLabel("Name", { exact: true }).fill("Draft indexer");
  await integration.getByLabel("Name", { exact: true }).fill("");
  await page.keyboard.press("Escape");
  await expect(integration).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Main", exact: true })
    .getByRole("button", { name: "Library", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible({
    timeout: 5000,
  });
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("metadata provider settings reject an invalid cache duration without saving", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await openSettings(page);
  await showAdvancedSettings(page);
  await openSettingsPage(page, "Metadata");
  const tmdb = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: "TMDB", exact: true }) });
  await tmdb.getByRole("button", { name: "Edit", exact: true }).click();
  const form = page.getByRole("form", { name: "Save provider", exact: true });
  const duration = form.getByLabel("Cache duration (hours)", { exact: true });
  await duration.fill("25");
  let writes = 0;
  page.on("request", (request) => {
    if (
      request.method() === "PUT" &&
      new URL(request.url()).pathname.startsWith("/api/v1/integrations/")
    )
      writes++;
  });
  await form.getByRole("button", { name: "Save provider", exact: true }).click();
  await expect(duration).toBeFocused();
  expect(writes).toBe(0);
  expect(await duration.evaluate((input: HTMLInputElement) => input.validity.rangeOverflow)).toBe(
    true,
  );
  await page.setViewportSize({ width: 320, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await duration.fill("12");
  expect(await duration.evaluate((input: HTMLInputElement) => input.checkValidity())).toBe(true);
  expect(errors).toEqual([]);
});

test("failed account saves retain drafts and successful retries reset without duplicate writes", async ({
  page,
}) => {
  await openSettings(page);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  const form = page.getByRole("form", { name: "Create account", exact: true });
  const name = form.getByLabel("Name", { exact: true });
  const profileName = `Form retry ${randomUUID().slice(0, 8)}`;
  await name.fill(profileName);
  await form.getByLabel("Username", { exact: true }).fill(`retry-${randomUUID().slice(0, 8)}`);
  await form.getByLabel("Password", { exact: true }).fill(accountPassword);
  const submit = form.getByRole("button", { name: "Create account", exact: true });
  await page.route("**/api/v1/accounts", async (route) => {
    if (route.request().method() === "POST")
      await route.fulfill({ status: 503, json: { error: "service_unavailable" } });
    else await route.continue();
  });
  await submit.click();
  await expect(form.getByRole("alert")).toBeVisible();
  await expect(name).toHaveValue(profileName);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(name).toHaveValue(profileName);
  const library = page
    .getByRole("navigation", { name: "Main", exact: true })
    .getByRole("button", { name: "Library", exact: true });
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
  await page.route("**/api/v1/accounts", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    writes++;
    const response = await route.fetch();
    received();
    await held;
    await route.fulfill({ response });
  });
  try {
    await submit.click();
    await responseReady;
    await expect(form).toHaveAttribute("aria-busy", "true");
    await expect(name).toBeDisabled();
    await expect(submit).toBeDisabled();
    await form.evaluate((element: HTMLFormElement) => {
      element.requestSubmit();
      element.requestSubmit();
    });
    release();
    await expect(form).toHaveCount(0);
    expect(writes).toBe(1);
    const accounts: components["schemas"]["Account"][] = await (
      await page.request.get("/api/v1/accounts")
    ).json();
    expect(accounts.filter((account) => account.name === profileName)).toHaveLength(1);
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await expect(name).toHaveValue("");
    await page.keyboard.press("Escape");
    await expect(form).toHaveCount(0);
    await library.click();
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
  }
});

test("saved access selections become the new baseline and other form drafts stay protected", async ({
  page,
}) => {
  await openSettings(page);
  const identity: Identity = await (await page.request.get("/api/v1/auth/me")).json();
  const headers = { "X-CSRF-Token": identity.csrf };
  const profileName = `Access form ${randomUUID().slice(0, 8)}`;
  const profile = await createAccount(page, identity.csrf, {
    username: `access-${randomUUID().slice(0, 8)}`,
    name: profileName,
  });
  const libraryName = `Access form ${randomUUID().slice(0, 8)}`;
  const libraryResponse = await page.request.post("/api/v1/libraries", {
    headers,
    data: {
      name: libraryName,
      folders: [
        { kind: "movie", path: path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "incoming") },
      ],
    },
  });
  expect(libraryResponse.ok()).toBe(true);
  const createdLibrary: { id: string } = await libraryResponse.json();
  await openSettingsPage(page, "Devices");
  await page.getByRole("button", { name: "Refresh devices", exact: true }).click();
  await openSettingsPage(page, "Users");
  const access = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: profileName, exact: true }) })
    .getByRole("group", { name: "Libraries", exact: true });
  const option = access.getByRole("checkbox", { name: libraryName, exact: true });
  await expect(option).not.toBeChecked();
  await option.check();
  await expect(option).toBeEnabled();
  await expect
    .poll(async () => {
      const accounts: components["schemas"]["Account"][] = await (
        await page.request.get("/api/v1/accounts")
      ).json();
      return accounts
        .find((entry) => entry.id === profile.id)
        ?.libraries.includes(createdLibrary.id);
    })
    .toBe(true);
  await openSettingsPage(page, "Account");
  await page.getByRole("button", { name: /^(Set|Change) PIN$/ }).click();
  const pin = page.getByLabel("New PIN", { exact: true });
  await pin.fill("123456");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(pin).toHaveValue("123456");
  await pin.fill("");
  await page.keyboard.press("Escape");
  await expect(pin).toHaveCount(0);
  const library = page
    .getByRole("navigation", { name: "Main", exact: true })
    .getByRole("button", { name: "Library", exact: true });
  await library.click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
