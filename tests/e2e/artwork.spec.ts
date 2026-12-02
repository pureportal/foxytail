import { poster } from "../fixtures/artwork-media";
import {
  test,
  expect,
  type Page,
  changeServer,
  openScreen,
  recentlyAdded,
  signOut,
  createAccount,
  switchAccount,
} from "./fixtures";
import { copyFile, mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Item, Library } from "@foxytail/contracts";
import { removeMusicCatalog } from "../fixtures/music-catalog";
import { sectionFolder } from "../support/library-sections";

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
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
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

async function library(page: Page, csrf: string, access: "public" | "protected") {
  const root = path.join(data, `artwork-${randomUUID()}`);
  const folder = sectionFolder(root, access === "protected" ? "adult" : "movie");
  await mkdir(folder, { recursive: true });
  await copyFile(
    path.join(data, "movies", "Synthetic Movie.mp4"),
    path.join(folder, "Artwork sample.mp4"),
  );
  await poster(path.join(folder, "poster.jpg"), "teal");
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": csrf },
    data: { name: `Artwork ${access}`, roots: [{ folder: root }] },
  });
  expect(created.status()).toBe(200);
  return { id: (await created.json()).id as string, folder };
}

async function privateLibrary(page: Page, parent: string) {
  const libraries: Library[] = await (await page.request.get("/api/v1/libraries")).json();
  return libraries.find((library) => library.parent_id === parent)!.id;
}

async function protectedPoster(page: Page, title: string) {
  await openScreen(page, "Movies");
  await page.getByRole("searchbox", { name: "Search movies", exact: true }).fill(title);
  const image = page.getByRole("list", { name: "Movies", exact: true }).locator(".artwork img");
  await expect(image).toHaveCount(1);
  return image;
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
  const created = await library(page, csrf, "public");
  try {
    const item = await artworkItem(page, created.id);
    const image = (await recentlyAdded(page, "movies", item.title)).locator(".artwork img");
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBe(512);
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalHeight))
      .toBe(768);
    const source = await image.getAttribute("src");
    expect(source).toMatch(/^blob:/);
    const response = await page.request.get(
      `/api/v1/artwork/item/${item.id}?fingerprint=${item.artwork!.fingerprint}`,
    );
    expect(response.headers()["cache-control"]).toBe("private, no-store");
    expect(response.headers()["content-type"]).toBe("image/jpeg");
    await poster(path.join(created.folder, "poster.jpg"), "orange");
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
    await recentlyAdded(page, "movies", item.title);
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
  const created = await library(page, csrf, "protected");
  try {
    await unlockProtected(page, csrf);
    const item = await artworkItem(page, await privateLibrary(page, created.id));
    const image = await protectedPoster(page, item.title);
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBe(512);
    await page.getByRole("button", { name: "Hide protected libraries", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Unlock protected libraries", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".artwork img")).toHaveCount(0);
    await expect(page.getByRole("searchbox", { name: "Search movies", exact: true })).toHaveValue(
      "",
    );
    expect(
      (
        await page.request.get(
          `/api/v1/artwork/item/${item.id}?fingerprint=${item.artwork!.fingerprint}`,
        )
      ).status(),
    ).toBe(404);
    expect(
      (
        await page.request.head(
          `/api/v1/artwork/item/${item.id}?fingerprint=${item.artwork!.fingerprint}`,
        )
      ).status(),
    ).toBe(404);
  } finally {
    await removeMusicCatalog(schema, created.id);
  }
});

for (const transition of ["sign-out", "account", "servers"] as const) {
  test(`protected artwork and queries clear across ${transition}`, async ({ page }) => {
    const csrf = await signIn(page);
    const created = await library(page, csrf, "protected");
    try {
      await unlockProtected(page, csrf);
      const item = await artworkItem(page, await privateLibrary(page, created.id));
      const image = await protectedPoster(page, item.title);
      await expect
        .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
        .toBe(512);
      if (transition === "sign-out") {
        await signOut(page);
        await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
        await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
        await page.getByRole("button", { name: "Sign in", exact: true }).click();
      } else if (transition === "account") {
        const account = await createAccount(page, csrf, {
          username: `artwork-scope-${randomUUID().slice(0, 8)}`,
          adult: true,
        });
        await switchAccount(page, account.username);
      } else {
        await changeServer(page);
        await expect(
          page.getByRole("heading", { name: "Connect to server", exact: true }),
        ).toBeVisible();
        expect(
          (
            await page.request.get(
              `/api/v1/artwork/item/${item.id}?fingerprint=${item.artwork!.fingerprint}`,
            )
          ).status(),
        ).toBe(404);
        await page.getByRole("button", { name: "Cancel", exact: true }).click();
        await openScreen(page, "Home");
      }
      await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
      await expect(page.locator(".artwork img")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Unlock protected libraries", exact: true }),
      ).toBeVisible();
      expect(
        (
          await page.request.get(
            `/api/v1/artwork/item/${item.id}?fingerprint=${item.artwork!.fingerprint}`,
          )
        ).status(),
      ).toBe(404);
      await openScreen(page, "Movies");
      await expect(page).toHaveURL((url) => !url.searchParams.has("q"));
      await expect(page.getByRole("searchbox", { name: "Search movies", exact: true })).toHaveValue(
        "",
      );
      await expect(page.locator(".artwork img")).toHaveCount(0);
    } finally {
      await removeMusicCatalog(schema, created.id);
    }
  });
}
