import {
  test,
  expect,
  openScreen,
  openSettingsPage,
  showAdvancedSettings,
  respondToConfirmation,
  enterCredentials,
} from "./fixtures";
import type { Page } from "@playwright/test";
import type { Integration } from "@foxytail/contracts";
import { randomUUID } from "node:crypto";
import { newznabFixture } from "../fixtures/newznab";

async function signIn(page: Page) {
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/me")).json();
  return { "X-CSRF-Token": identity.csrf as string };
}

test("indexers are added, edited and removed", async ({ page }) => {
  const indexer = await newznabFixture("Indexer settings", "<unused/>");
  await signIn(page);
  const name = `Indexer ${randomUUID().slice(0, 8)}`;
  try {
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Indexers");
    await page.getByRole("button", { name: "Add indexer", exact: true }).click();
    const form = page.getByRole("form", { name: "Add indexer", exact: true });
    await form.getByLabel("Name", { exact: true }).fill(name);
    await form.getByLabel("URL", { exact: true }).fill(indexer.url);
    await form.getByLabel("API key", { exact: true }).fill(indexer.secret);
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
    await indexer.close();
  }
});

test("a chosen AI model without a sign-in is reported", async ({ page }) => {
  const headers = await signIn(page);
  const task = "/api/v1/ai/settings/tasks/assistant";
  try {
    const chosen = await page.request.put(task, {
      headers,
      data: { provider: "openai", model: "gpt-6.1-terra" },
    });
    expect(chosen.ok()).toBe(true);
    await openScreen(page, "Settings");
    await openSettingsPage(page, "AI");
    const notice = page.getByRole("alert").filter({ hasText: "Sign in under Providers." });
    await expect(notice).toBeVisible();
    await page.locator(".pp-ai-task").getByRole("button", { name: "Remove", exact: true }).click();
    await expect(notice).toHaveCount(0);
  } finally {
    await page.request.delete(task, { headers });
  }
});

test("advanced settings reveal expert pages and stay hidden by default", async ({ page }) => {
  await signIn(page);
  await openScreen(page, "Settings");
  await expect(page.getByRole("tab", { name: "Naming", exact: true })).toHaveCount(0);
  await openSettingsPage(page, "Server");
  await expect(page.getByRole("heading", { name: "Playback cache", exact: true })).toHaveCount(0);
  await showAdvancedSettings(page);
  await expect(page.getByRole("heading", { name: "Playback cache", exact: true })).toBeVisible();
  await openSettingsPage(page, "Naming");
  await page.reload();
  await expect(page.getByRole("tab", { name: "Naming", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByRole("switch", { name: "Advanced settings", exact: true }).uncheck();
  await expect(page.getByRole("tab", { name: "Naming", exact: true })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Account", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("metadata providers turn on with their switch", async ({ page }) => {
  const headers = await signIn(page);
  const providers = async () =>
    (
      (await (await page.request.get("/api/v1/integrations?limit=100")).json())
        .items as Integration[]
    ).filter((integration) => ["anilist", "musicbrainz"].includes(integration.kind));
  for (const integration of await providers())
    await page.request.delete(`/api/v1/integrations/${integration.id}`, { headers });
  try {
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Metadata");
    const card = (name: string) =>
      page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });
    const anilist = card("AniList").getByRole("switch", { name: "AniList", exact: true });
    await expect(anilist).not.toBeChecked();
    await anilist.check();
    await expect(card("AniList").getByRole("button", { name: "Test connection" })).toBeVisible();
    await expect(anilist).toBeChecked();
    const musicbrainz = card("MusicBrainz").getByRole("switch", {
      name: "MusicBrainz",
      exact: true,
    });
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
