import { poster } from "../fixtures/artwork-media";
import { test, expect, type Page, changeServer, openScreen, signOut } from "./fixtures";
import { copyFile, mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Item } from "@foxytail/contracts";
import { removeMusicCatalog } from "../fixtures/music-catalog";

const schema = process.env.MEDIA_DB_SCHEMA!;
const data = path.resolve("data", schema);

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  const signedIn = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/auth/login" &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await signedIn).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  return (await (await page.request.get("/api/v1/auth/me")).json()).csrf as string;
}

async function unlockProtected(page: Page, csrf: string) {
  expect(
    (
      await page.request.put("/api/v1/protected/pin", {
        headers: { "X-CSRF-Token": csrf },
        data: { pin: "654321", password: process.env.E2E_ADMIN_PASSWORD! },
      })
    ).status(),
  ).toBe(204);
  await page.getByRole("button", { name: "Unlock protected libraries", exact: true }).click();
  await page.getByLabel("PIN", { exact: true }).fill("654321");
  await page.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Hide protected libraries", exact: true }),
  ).toBeVisible();
}

async function library(page: Page, csrf: string, kind: "movie" | "adult") {
  const root = path.join(data, `artwork-${randomUUID()}`);
  await mkdir(root);
  await copyFile(
    path.join(data, "movies", "Synthetic Movie.mp4"),
    path.join(root, "Artwork sample.mp4"),
  );
  await poster(path.join(root, "poster.jpg"), "teal");
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": csrf },
    data: { name: `Artwork ${kind}`, folders: [{ kind, path: root }] },
  });
  expect(created.status()).toBe(200);
  return { id: (await created.json()).id as string, root };
}

async function artworkItem(page: Page, id: string) {
  let found: Item | undefined;
  await expect
    .poll(
      async () => {
        const response = await page.request.get(`/api/v1/items?library_id=${id}`);
        found = (await response.json()).items?.[0];
        return found?.artwork?.fingerprint;
      },
      { timeout: 30000 },
    )
    .toMatch(/^[a-f0-9]{64}$/);
  return found!;
}

test("catalog artwork decodes real local posters and replaces them after a rescan", async ({
  page,
}) => {
  const csrf = await signIn(page);
  const created = await library(page, csrf, "movie");
  try {
    const item = await artworkItem(page, created.id);
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.getByRole("combobox", { name: "Library", exact: true }).selectOption(created.id);
    const image = page.locator(".grid article .artwork img");
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBe(512);
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalHeight))
      .toBe(768);
    const source = await image.getAttribute("src");
    expect(source).toMatch(/^data:image\/jpeg;base64,/);
    const response = await page.request.get(`/api/v1/artwork/item/${item.id}`);
    expect(response.headers()["cache-control"]).toBe("private, no-store");
    expect((await response.json()).fingerprint).toBe(item.artwork!.fingerprint);
    await poster(path.join(created.root, "poster.jpg"), "orange");
    const scanned = await page.request.post(`/api/v1/libraries/${created.id}/scan`, {
      headers: { "X-CSRF-Token": csrf },
    });
    expect(scanned.status()).toBe(200);
    await expect
      .poll(async () => {
        const items = await (
          await page.request.get(`/api/v1/items?library_id=${created.id}`)
        ).json();
        const fingerprint = items.items[0].artwork?.fingerprint;
        return typeof fingerprint === "string" && fingerprint !== item.artwork!.fingerprint;
      })
      .toBe(true);
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(image).toBeVisible();
    await expect(image).not.toHaveAttribute("src", source!);
    await signOut(page);
    await expect(page.locator(".artwork img")).toHaveCount(0);
  } finally {
    await removeMusicCatalog(schema, created.id);
  }
});

test("protected artwork leaves the DOM on hide and rejects subsequent authenticated fetches", async ({
  page,
}) => {
  const csrf = await signIn(page);
  const created = await library(page, csrf, "adult");
  try {
    await unlockProtected(page, csrf);
    const item = await artworkItem(page, created.id);
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.getByRole("combobox", { name: "Library", exact: true }).selectOption(created.id);
    await page.getByRole("searchbox", { name: "Search", exact: true }).fill(item.title);
    const image = page.locator(".grid article .artwork img");
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBe(512);
    await page.getByRole("button", { name: "Hide protected libraries", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Unlock protected libraries", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".artwork img")).toHaveCount(0);
    await expect(page.getByRole("searchbox", { name: "Search", exact: true })).toHaveValue("");
    expect((await page.request.get(`/api/v1/artwork/item/${item.id}`)).status()).toBe(404);
    expect((await page.request.head(`/api/v1/artwork/item/${item.id}`)).status()).toBe(404);
  } finally {
    await removeMusicCatalog(schema, created.id);
  }
});

for (const transition of ["sign-out", "profile", "servers"] as const) {
  test(`protected artwork and queries clear across ${transition}`, async ({ page }) => {
    const csrf = await signIn(page);
    const created = await library(page, csrf, "adult");
    try {
      await unlockProtected(page, csrf);
      const item = await artworkItem(page, created.id);
      await page.getByRole("button", { name: "Refresh", exact: true }).click();
      await page.getByRole("combobox", { name: "Library", exact: true }).selectOption(created.id);
      await page.getByRole("searchbox", { name: "Search", exact: true }).fill(item.title);
      const image = page.locator(".grid article .artwork img");
      await expect
        .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
        .toBe(512);
      if (transition === "sign-out") {
        await signOut(page);
        await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
        await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
        await page.getByRole("button", { name: "Sign in", exact: true }).click();
      } else if (transition === "profile") {
        const profile = await page.request.post("/api/v1/profiles", {
          headers: { "X-CSRF-Token": csrf },
          data: { name: `zz Artwork scope ${randomUUID().slice(0, 8)}`, adult: true },
        });
        expect(profile.status()).toBe(200);
        const id = (await profile.json()).id as string;
        await openScreen(page, "Settings");
        const chooser = page
          .locator("section")
          .filter({ has: page.getByRole("heading", { name: "Profiles", exact: true }) })
          .getByRole("combobox", { name: "Profile", exact: true });
        await chooser.selectOption(id);
        await expect(chooser).toHaveValue(id);
        await page.getByRole("button", { name: "Library", exact: true }).click();
      } else {
        await changeServer(page);
        await expect(
          page.getByRole("heading", { name: "Connect to server", exact: true }),
        ).toBeVisible();
        expect((await page.request.get(`/api/v1/artwork/item/${item.id}`)).status()).toBe(404);
        await page.getByRole("button", { name: "Cancel", exact: true }).click();
        await openScreen(page, "Library");
      }
      await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
      await expect(page.getByRole("searchbox", { name: "Search", exact: true })).toHaveValue("");
      await expect(page).toHaveURL((url) => !url.searchParams.has("library"));
      await expect(page.locator(".artwork img")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Unlock protected libraries", exact: true }),
      ).toBeVisible();
      expect((await page.request.get(`/api/v1/artwork/item/${item.id}`)).status()).toBe(404);
    } finally {
      await removeMusicCatalog(schema, created.id);
    }
  });
}
