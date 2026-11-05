import {
  test,
  expect,
  openScreen,
  openSettingsPage,
  showAdvancedSettings,
  respondToConfirmation,
} from "./fixtures";
import type { Page } from "@playwright/test";
import type { Integration } from "@foxytail/contracts";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { removeTestLibraries } from "./support/library-cleanup";

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  return { "X-CSRF-Token": identity.csrf as string };
}

async function fakeSabnzbd() {
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const mode = new URLSearchParams(body).get("mode");
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify(
        mode === "version"
          ? { version: "4.3.2" }
          : mode === "get_cats"
            ? { categories: ["*", "movies", "tv"] }
            : { status: false },
      ),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

function address(server: Server) {
  return `127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test("SABnzbd connects from its own page and remembers the default category", async ({ page }) => {
  const sab = await fakeSabnzbd();
  const headers = await signIn(page);
  try {
    const existing = await (await page.request.get("/api/v1/integrations")).json();
    for (const integration of existing.filter(
      (entry: { kind: string }) => entry.kind === "sabnzbd",
    ))
      await page.request.delete(`/api/v1/integrations/${integration.id}`, { headers });
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Downloaders");
    const form = page.getByRole("form", { name: "Connect downloader", exact: true });
    await form.getByRole("combobox", { name: "Downloader", exact: true }).selectOption("sabnzbd");
    await expect(form.getByLabel("Name", { exact: true })).toHaveCount(0);
    await form.getByLabel("Address", { exact: true }).fill(address(sab));
    await form.getByLabel("API key", { exact: true }).fill(randomUUID().replaceAll("-", ""));
    await form.getByRole("button", { name: "Connect downloader", exact: true }).click();
    const card = page
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: "SABnzbd", exact: true }) });
    await expect(card.getByRole("status")).toHaveText("Connected · 4.3.2", { timeout: 30000 });
    const category = card.getByRole("combobox", { name: "Default category", exact: true });
    await expect(category.locator("option")).toHaveText(["Downloader default", "movies", "tv"]);
    await category.selectOption("tv");
    await expect
      .poll(async () => {
        const integrations = await (await page.request.get("/api/v1/integrations")).json();
        return integrations.find((entry: { kind: string }) => entry.kind === "sabnzbd")?.category;
      })
      .toBe("tv");
    await expect(page.getByRole("button", { name: "Add downloader", exact: true })).toHaveCount(0);
    await showAdvancedSettings(page);
    await openSettingsPage(page, "Downloaders");
    await expect(page.getByRole("button", { name: "Add downloader", exact: true })).toBeVisible();
    await card.getByRole("switch", { name: "Enabled", exact: true }).click();
    await respondToConfirmation(page, true);
    await expect(card.getByRole("switch", { name: "Enabled", exact: true })).not.toBeChecked();
    await card.getByRole("button", { name: "Remove SABnzbd", exact: true }).click();
    await respondToConfirmation(page, true);
    await expect(page.getByRole("form", { name: "Connect downloader", exact: true })).toBeVisible();
  } finally {
    sab.close();
  }
});

test("indexers are added, edited and removed", async ({ page }) => {
  const server = await fakeSabnzbd();
  await signIn(page);
  const name = `Indexer ${randomUUID().slice(0, 8)}`;
  try {
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Indexers");
    await page.getByRole("button", { name: "Add indexer", exact: true }).click();
    const form = page.getByRole("form", { name: "Add indexer", exact: true });
    await form.getByLabel("Name", { exact: true }).fill(name);
    await form.getByLabel("URL", { exact: true }).fill(`http://${address(server)}`);
    await form.getByLabel("API key", { exact: true }).fill("indexer-key");
    await form.getByRole("button", { name: "Add indexer", exact: true }).click();
    const card = page
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name, exact: true }) });
    await expect(card).toBeVisible();
    await card.getByRole("button", { name: "Edit", exact: true }).click();
    const edit = page.getByRole("form", { name: "Save indexer", exact: true });
    await expect(edit.getByLabel("API key", { exact: true })).toHaveAttribute(
      "placeholder",
      "Unchanged",
    );
    await edit.getByLabel("Name", { exact: true }).fill(`${name} renamed`);
    await edit.getByRole("button", { name: "Save indexer", exact: true }).click();
    const renamed = page
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: `${name} renamed`, exact: true }) });
    await expect(renamed).toBeVisible();
    await renamed.getByRole("button", { name: `Remove ${name} renamed`, exact: true }).click();
    await respondToConfirmation(page, true);
    await expect(renamed).toHaveCount(0);
  } finally {
    server.close();
  }
});

test("users get library access on creation and administrators can reset passwords", async ({
  page,
  playwright,
  baseURL,
}) => {
  const headers = await signIn(page);
  const libraryName = `Shared ${randomUUID().slice(0, 8)}`;
  const folder = path.resolve("data", process.env.MEDIA_DB_SCHEMA!, libraryName);
  await mkdir(folder, { recursive: true });
  const library = await page.request.post("/api/v1/libraries", {
    headers,
    data: { name: libraryName, folders: [{ kind: "movie", path: folder }] },
  });
  expect(library.ok()).toBe(true);
  const { id: libraryId } = await library.json();
  try {
    const username = `user-${randomUUID().slice(0, 8)}`;
    await page.setViewportSize({ width: 390, height: 844 });
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Users");
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    const form = page.getByRole("form", { name: "Create account", exact: true });
    await form.getByLabel("Username", { exact: true }).fill(username);
    await form.getByLabel("Password", { exact: true }).fill("first-password-123");
    await expect(form.getByRole("checkbox", { name: libraryName, exact: true })).toBeChecked();
    await expect(form.getByLabel("Administrator", { exact: true })).toHaveCount(0);
    await form.getByRole("button", { name: "Create account", exact: true }).click();
    await expect(form).toHaveCount(0);
    const card = page
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: username, exact: true }) });
    const access = card.getByRole("checkbox", { name: libraryName, exact: true });
    await expect(access).toBeChecked();
    await access.uncheck();
    await expect(access).toBeEnabled();
    const granted = async () => {
      const accounts: { username: string; profiles: { libraries: string[] }[] }[] = await (
        await page.request.get("/api/v1/accounts")
      ).json();
      return accounts
        .find((account) => account.username === username)!
        .profiles[0]!.libraries.includes(libraryId);
    };
    await expect.poll(granted).toBe(false);
    await card.getByRole("button", { name: "Reset password", exact: true }).click();
    const reset = page.getByRole("form", { name: "Reset password", exact: true });
    await reset.getByLabel("Password", { exact: true }).fill("second-password-123");
    await reset.getByRole("button", { name: "Reset password", exact: true }).click();
    await expect(reset).toHaveCount(0);
    const client = await playwright.request.newContext({ baseURL });
    try {
      const signedIn = await client.post("/api/v1/auth/login", {
        data: { username, password: "second-password-123" },
      });
      expect(signedIn.ok()).toBe(true);
    } finally {
      await client.dispose();
    }
  } finally {
    await removeTestLibraries([libraryId]);
  }
});

test("advanced settings reveal expert pages and stay hidden by default", async ({ page }) => {
  await signIn(page);
  await openScreen(page, "Settings");
  await expect(page.getByRole("tab", { name: "Decisions", exact: true })).toHaveCount(0);
  await openSettingsPage(page, "Server");
  await expect(page.getByRole("heading", { name: "Playback cache", exact: true })).toHaveCount(0);
  await showAdvancedSettings(page);
  await expect(page.getByRole("heading", { name: "Playback cache", exact: true })).toBeVisible();
  await openSettingsPage(page, "Decisions");
  await page.reload();
  await expect(page.getByRole("tab", { name: "Decisions", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByRole("switch", { name: "Advanced settings", exact: true }).uncheck();
  await expect(page.getByRole("tab", { name: "Decisions", exact: true })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Profiles", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("metadata providers turn on with their switch", async ({ page }) => {
  const headers = await signIn(page);
  const providers = async () =>
    ((await (await page.request.get("/api/v1/integrations")).json()) as Integration[]).filter(
      (integration) => ["anilist", "musicbrainz"].includes(integration.kind),
    );
  for (const integration of await providers())
    await page.request.delete(`/api/v1/integrations/${integration.id}`, { headers });
  try {
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Metadata");
    const card = (name: string) =>
      page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });
    const anilist = card("AniList").getByRole("switch", { name: "Enabled", exact: true });
    await expect(anilist).not.toBeChecked();
    await anilist.check();
    await expect(card("AniList").getByRole("button", { name: "Test connection" })).toBeVisible();
    await expect(anilist).toBeChecked();
    const musicbrainz = card("MusicBrainz").getByRole("switch", { name: "Enabled", exact: true });
    await musicbrainz.click();
    const dialog = page.getByRole("dialog", { name: "Enable MusicBrainz", exact: true });
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(musicbrainz).not.toBeChecked();
    await musicbrainz.click();
    await dialog.getByLabel("Contact email", { exact: true }).fill("media@example.com");
    await dialog.getByRole("button", { name: "Enable MusicBrainz", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      card("MusicBrainz").getByRole("button", { name: "Test connection" }),
    ).toBeVisible();
    expect(
      (await providers()).map(({ kind, enabled, contact }) => ({ kind, enabled, contact })),
    ).toEqual([
      { kind: "anilist", enabled: true, contact: null },
      { kind: "musicbrainz", enabled: true, contact: "media@example.com" },
    ]);
    await anilist.uncheck();
    await expect(anilist).not.toBeChecked();
    await expect(anilist).toBeEnabled();
    expect((await providers()).find((entry) => entry.kind === "anilist")?.enabled).toBe(false);
    for (const integration of await providers())
      await page.request.delete(`/api/v1/integrations/${integration.id}`, { headers });
    await page.reload();
    await showAdvancedSettings(page);
    for (const name of ["TMDB", "AniList", "MusicBrainz"])
      await expect(card(name).getByRole("button", { name: "Edit", exact: true })).toBeVisible();
    await card("MusicBrainz").getByRole("button", { name: "Edit", exact: true }).click();
    const edit = page.getByRole("form", { name: "Save provider", exact: true });
    await edit.getByLabel("Contact email", { exact: true }).fill("music@example.com");
    await edit.getByRole("button", { name: "Save provider", exact: true }).click();
    await expect(edit).toHaveCount(0);
    await expect(musicbrainz).not.toBeChecked();
    expect(
      (await providers()).map(({ kind, enabled, contact }) => ({ kind, enabled, contact })),
    ).toEqual([{ kind: "musicbrainz", enabled: false, contact: "music@example.com" }]);
    await musicbrainz.check();
    await expect(dialog).toHaveCount(0);
    await expect(
      card("MusicBrainz").getByRole("button", { name: "Test connection" }),
    ).toBeVisible();
  } finally {
    for (const integration of await providers())
      await page.request.delete(`/api/v1/integrations/${integration.id}`, { headers });
  }
});
