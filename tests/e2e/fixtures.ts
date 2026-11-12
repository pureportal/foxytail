import { test as base, expect, type Locator, type Page, type Request } from "@playwright/test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export { expect } from "@playwright/test";
export type { Page, BrowserContext } from "@playwright/test";

export async function openScreen(page: Page, name: string) {
  const navigation = page.getByRole("navigation", { name: "Main", exact: true });
  const destination = navigation.getByRole("button", { name, exact: true });
  await expect(navigation).toBeVisible();
  if (!(await destination.isVisible()))
    await navigation.getByRole("button", { name: "More", exact: true }).click();
  await destination.click();
}

export async function playFromCard(page: Page, card: Locator) {
  const play = page.getByRole("menuitem", { name: /^(Play|Resume)$/ });
  await expect(async () => {
    if (!(await play.isVisible())) await card.getByRole("button", { name: /^More for / }).click();
    await expect(play).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
  await play.click();
}

export async function recentlyAdded(
  page: Page,
  shelf: "movies" | "series" | "music" | "books",
  title: string,
) {
  await page.goto("/");
  const card = page
    .getByRole("region", { name: `Recently added ${shelf}`, exact: true })
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: title, exact: true }) });
  await expect(card).toBeVisible();
  return card;
}

export async function cardAction(page: Page, card: Locator, name: string) {
  const action = page.getByRole("menuitem", { name, exact: true });
  await expect(async () => {
    if (!(await action.isVisible())) await card.getByRole("button", { name: /^More for / }).click();
    await expect(action).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
  await action.click();
}

export async function openSettingsPage(page: Page, name: string) {
  const tab = page.getByRole("tab", { name, exact: true });
  const index = page.getByRole("button", { name: "All settings", exact: true });
  await expect(tab.or(index)).toBeVisible();
  if (!(await tab.isVisible())) await index.click();
  await tab.click();
}

export async function showAdvancedSettings(page: Page) {
  const toggle = page.getByRole("switch", { name: "Advanced settings", exact: true });
  const index = page.getByRole("button", { name: "All settings", exact: true });
  await expect(toggle.or(index)).toBeVisible();
  if (!(await toggle.isVisible())) await index.click();
  await toggle.check();
}

export async function openSabnzbdForm(page: Page) {
  await openScreen(page, "Settings");
  await showAdvancedSettings(page);
  await openSettingsPage(page, "Downloaders");
  const add = page.getByRole("button", { name: "Add downloader", exact: true });
  const form = page.getByRole("form", { name: "Connect downloader", exact: true });
  await expect(add.or(form)).toBeVisible();
  if (await add.isVisible()) await add.click();
  await form.getByRole("combobox", { name: "Downloader", exact: true }).selectOption("sabnzbd");
  return form;
}

async function openAccountSettings(page: Page) {
  await openScreen(page, "Settings");
  await openSettingsPage(page, "Account");
}

export async function signOut(page: Page) {
  await openAccountSettings(page);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
}

export const accountPassword = "E2E household account password";

export async function createAccount(
  page: Page,
  csrf: string,
  account: { username: string; name?: string; adult?: boolean; child?: boolean },
) {
  const created = await page.request.post("/api/v1/accounts", {
    headers: { "X-CSRF-Token": csrf },
    data: {
      username: account.username,
      name: account.name ?? account.username,
      password: accountPassword,
      adult: account.adult ?? false,
      child: account.child ?? false,
    },
  });
  expect(created.status()).toBe(200);
  const { id } = (await created.json()) as { id: string };
  const directory = (await (
    await page.request.get(
      `/api/v1/request-policy-profiles?query=${encodeURIComponent(account.username)}`,
    )
  ).json()) as { items: { id: string; account_name: string }[] };
  const profile = directory.items.find((item) => item.account_name === account.username)?.id;
  expect(profile).toBeTruthy();
  return { id, profile: profile!, username: account.username };
}

export async function signInAs(page: Page, username: string, password = accountPassword) {
  await page.getByLabel("Username", { exact: true }).fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Main", exact: true })).toBeVisible();
}

export async function switchAccount(page: Page, username: string, password = accountPassword) {
  await signOut(page);
  await signInAs(page, username, password);
}

export async function changeServer(page: Page) {
  await openAccountSettings(page);
  await page.getByRole("button", { name: "Change server", exact: true }).click();
}

export async function createCollection(page: Page, name: string, library: string) {
  const saved = page.getByRole("region", { name: "Saved library" });
  await saved.getByRole("button", { name: "Create collection", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create collection", exact: true });
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByRole("combobox", { name: "Library", exact: true }).selectOption(library);
  await dialog.getByRole("button", { name: "Create collection", exact: true }).click();
  await expect(saved.getByRole("heading", { name, exact: true })).toBeVisible();
}

export async function addCollectionItems(page: Page, titles: string[]) {
  const saved = page.getByRole("region", { name: "Saved library" });
  await saved.getByRole("button", { name: "Add items", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add items", exact: true });
  for (const title of titles) {
    await dialog.getByRole("button", { name: `Add ${title}`, exact: true }).click();
    await expect(
      dialog.getByRole("button", { name: `${title} added`, exact: true }),
    ).toBeDisabled();
  }
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

export async function openRequestForm(page: Page) {
  await page.getByRole("button", { name: "Request a title", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Request a title", exact: true });
  const form = dialog.getByRole("form", { name: "Request a title", exact: true });
  const manual = dialog.getByRole("button", { name: "Enter a title", exact: true });
  await expect(form.or(manual)).toBeVisible();
  if (await manual.isVisible()) await manual.click();
  await expect(form).toBeVisible();
  return form;
}

export async function openFilters(page: Page) {
  await page.getByRole("button", { name: /^Filters/ }).click();
  const sheet = page.getByRole("dialog", { name: "Filters", exact: true });
  await expect(sheet).toBeVisible();
  return sheet;
}

export async function browseLibrary(page: Page, screen: "Movies" | "Series", library: string) {
  await page.goto(`/${screen.toLowerCase()}?${new URLSearchParams({ library })}`);
  await expect(page.getByRole("heading", { level: 1, name: screen, exact: true })).toBeVisible();
}

export async function openDownloads(page: Page, service: string) {
  await openScreen(page, "Downloads");
  const toolbar = page.locator(".download-toolbar");
  await expect(toolbar).toBeVisible();
  const picker = toolbar.getByRole("combobox", { name: "Service", exact: true });
  if (await picker.count()) await picker.selectOption(service);
}

export async function openPlayerTracks(player: Locator) {
  const toggle = player.getByRole("button", { name: "Audio and subtitles", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}

export function subtitleChoices(player: Locator) {
  return player.getByRole("group", { name: "Subtitles", exact: true });
}

export function audioChoices(player: Locator) {
  return player.getByRole("group", { name: "Audio", exact: true });
}

export function nowPlaying(page: Page, title: string) {
  return page
    .getByRole("region", { name: "Now playing", exact: true })
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
}

export async function openDockExtras(dock: Locator) {
  await dock.getByRole("button", { name: "More player options", exact: true }).click();
}

export async function respondToConfirmation(page: Page, accept: boolean) {
  const dialog = page.getByRole("dialog").last();
  const name = accept ? await dialog.getByRole("heading").innerText() : "Cancel";
  await dialog.getByRole("button", { name, exact: true }).click();
}

const windowMilliseconds = 61000;
const attemptsFile = path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "login-attempts.json");

function recentAdminAttempts() {
  if (!existsSync(attemptsFile)) return [];
  const attempts: number[] = JSON.parse(readFileSync(attemptsFile, "utf8"));
  return attempts.filter((attempt) => Date.now() - attempt < windowMilliseconds);
}

async function waitForLoginBudget() {
  while (true) {
    const attempts = recentAdminAttempts();
    if (attempts.length < 6) return;
    await delay(Math.max(1, attempts[0]! + windowMilliseconds - Date.now()));
  }
}

export const test = base.extend<{ loginBudget: void }>({
  loginBudget: [
    async ({ page, baseURL }, use) => {
      await waitForLoginBudget();
      const origin = new URL(baseURL!).origin;
      const record = (request: Request) => {
        const url = new URL(request.url());
        if (
          url.origin === origin &&
          url.pathname === "/api/v1/auth/login" &&
          request.method() === "POST" &&
          request.postDataJSON()?.username === "e2e-admin"
        )
          writeFileSync(attemptsFile, JSON.stringify([...recentAdminAttempts(), Date.now()]));
      };
      page.on("request", record);
      try {
        await use();
      } finally {
        page.off("request", record);
      }
    },
    { auto: true, timeout: 75000 },
  ],
});
