import {
  test as base,
  expect,
  type APIRequestContext,
  type APIResponse,
  type Locator,
  type Page,
} from "@playwright/test";
import { spawn } from "node:child_process";
import path from "node:path";

export { expect } from "@playwright/test";
export type { Page, BrowserContext } from "@playwright/test";

type Send = (url: string, options?: { headers?: Record<string, string> }) => Promise<APIResponse>;

export function sendAppOrigin(request: APIRequestContext, origin: string) {
  for (const method of ["post", "put", "patch", "delete", "fetch"] as const) {
    const send = request[method].bind(request) as Send;
    Object.assign(request, {
      [method]: ((url, options = {}) =>
        send(url, { ...options, headers: { Origin: origin, ...options.headers } })) satisfies Send,
    });
  }
}

export const test = base.extend({
  context: async ({ context, baseURL }, use) => {
    sendAppOrigin(context.request, new URL(baseURL!).origin);
    await use(context);
  },
});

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

export function signOutButton(page: Page) {
  return page.locator(".account-actions").getByRole("button", { name: "Sign out", exact: true });
}

export async function signOut(page: Page) {
  await openAccountSettings(page);
  await signOutButton(page).click();
}

export const adminEmail = process.env.E2E_ADMIN_EMAIL!;

export async function enterCredentials(
  page: Page,
  email = adminEmail,
  password = process.env.E2E_ADMIN_PASSWORD!,
) {
  await page.getByLabel("Email address or username", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Password", { exact: true }).fill(password);
}

export async function signInAsAdmin(page: Page) {
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Main", exact: true })).toBeVisible();
}

export interface HouseholdAccount {
  id: string;
  profile: string;
  name: string;
  email: string;
}

export async function recoveryLink(email: string, account?: string) {
  const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
  const origin = new URL(test.info().project.use.baseURL!).origin;
  const output = await new Promise<string>((resolve, reject) => {
    const child = spawn(
      path.join(data, process.platform === "win32" ? "media-server.exe" : "media-server"),
      ["admin", "recovery-link", email, ...(account ? ["--account", account] : [])],
      {
        env: {
          ...process.env,
          MEDIA_DATA_ROOT: data,
          MEDIA_PUBLIC_BASE_URL: origin,
          MEDIA_ALLOW_LOCAL_HTTP: "true",
          MEDIA_AUTO_MIGRATE: "false",
        },
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk));
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve(stdout) : reject(new Error(`Recovery link failed: ${stderr}`)),
    );
  });
  const link = output
    .split("\n")
    .map((line) => line.trim())
    .findLast((line) => line.startsWith(`${origin}/auth-action#`));
  expect(link).toBeTruthy();
  return link!;
}

export async function createAccount(
  page: Page,
  csrf: string,
  account: { name: string; adult?: boolean; child?: boolean },
): Promise<HouseholdAccount> {
  const created = await page.request.post("/api/v1/accounts", {
    headers: { "X-CSRF-Token": csrf },
    data: {
      name: account.name,
      adult: account.adult ?? false,
      child: account.child ?? false,
    },
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const directory = (await (
    await page.request.get(`/api/v1/profiles?query=${encodeURIComponent(account.name)}`)
  ).json()) as { items: { id: string; accountName: string }[] };
  const profile = directory.items.find((item) => item.accountName === account.name)?.id;
  expect(profile).toBeTruthy();
  const email = `${id}@example.test`;
  await recoveryLink(email, account.name);
  return { id, profile: profile!, name: account.name, email };
}

export async function switchAccount(page: Page, account: HouseholdAccount) {
  await signOut(page);
  await page.goto(await recoveryLink(account.email));
  await expect(page.getByRole("navigation", { name: "Main", exact: true })).toBeVisible();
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

export async function addCollectionItems(
  page: Page,
  titles: string[],
  type?: "Movies" | "Series" | "Music" | "Books",
) {
  const saved = page.getByRole("region", { name: "Saved library" });
  await saved.getByRole("button", { name: "Add items", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add items", exact: true });
  if (type)
    await dialog
      .getByRole("navigation", { name: "Type", exact: true })
      .getByRole("button", { name: type, exact: true })
      .click();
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
