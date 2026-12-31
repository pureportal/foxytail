import { randomUUID, randomInt } from "node:crypto";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import {
  test,
  expect,
  type Page,
  openScreen,
  openSettingsPage,
  enterCredentials,
} from "./fixtures";
import { withMusicLibrary } from "./music-fixture";
import { sectionFolder } from "../support/library-sections";

async function signIn(page: Page) {
  await page.goto("/");
  await enterCredentials(page);
  const signedIn = page.waitForResponse((response) =>
    response.url().endsWith("/auth/password/sign-in"),
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await signedIn).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  return (await page.request.get("/api/v1/me")).json();
}

test("server sign-out clears playing audio and OS media metadata", async ({ page }) => {
  await signIn(page);
  await withMusicLibrary(page, "Session expiry audio", async () => {
    await openScreen(page, "Music");
    await page
      .locator("article")
      .filter({ has: page.getByRole("heading", { name: "Test Album", exact: true }) })
      .getByRole("button", { name: /^Open / })
      .click();
    await page.getByRole("button", { name: "Play album", exact: true }).click();
    const dock = page.getByRole("region", { name: "Now playing", exact: true });
    const audio = dock.locator("audio");
    await expect
      .poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime))
      .toBeGreaterThan(0);
    await expect
      .poll(() => page.evaluate(() => navigator.mediaSession.metadata?.title))
      .toBe("Synthetic Track");
    expect(
      (
        await page.request.post("/auth/sign-out", {
          headers: { origin: new URL(page.url()).origin },
          data: {},
        })
      ).ok(),
    ).toBe(true);
    await expect(
      page.getByRole("heading", { name: "Sign in to Foxytail", exact: true }),
    ).toBeVisible({
      timeout: 25000,
    });
    await expect(dock).toHaveCount(0);
    await expect(page.locator("audio,video")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => navigator.mediaSession.metadata)).toBeNull();
    await expect(page.getByRole("navigation", { name: "Main", exact: true })).toHaveCount(0);
    await signIn(page);
  });
});

for (const change of ["session expires", "PIN resets"] as const) {
  test(`an idle protected view is purged when its ${change}`, async ({ page }) => {
    const schema = process.env.MEDIA_DB_SCHEMA!;
    if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid session test schema");
    const identity = await signIn(page);
    const headers = { "X-CSRF-Token": identity.csrf };
    const pin = String(randomInt(10_000_000, 100_000_000));
    expect(
      (
        await page.request.put("/api/v1/settings/protected-pin", {
          headers,
          data: { pin },
        })
      ).status(),
    ).toBe(200);
    const root = path.resolve("data", schema, `session-private-${randomUUID()}`);
    const folder = sectionFolder(root, "adult");
    await mkdir(folder, { recursive: true });
    await copyFile(
      path.resolve("data", schema, "adult", "Private Fixture.mp4"),
      path.join(folder, "Private Fixture.mp4"),
    );
    const created = await page.request.post("/api/v1/libraries", {
      headers,
      data: { name: "Session private library", roots: [{ folder: root }] },
    });
    expect(created.status()).toBe(201);
    const parent: { id: string } = await created.json();
    try {
      await page.getByRole("button", { name: "Unlock protected libraries", exact: true }).click();
      await page.getByLabel("PIN", { exact: true }).fill(pin);
      await page.getByRole("button", { name: "Unlock", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "Hide protected libraries", exact: true }),
      ).toBeVisible();
      const library = (
        (await (await page.request.get("/api/v1/libraries?limit=100")).json()) as {
          items: { id: string; parentId?: string | null }[];
        }
      ).items.find((entry) => entry.parentId === parent.id)!;
      await expect
        .poll(
          async () =>
            (await (await page.request.get(`/api/v1/movies?libraryId=${library.id}`)).json()).items
              .length,
          { timeout: 30000 },
        )
        .toBe(1);
      await openScreen(page, "Movies");
      await expect(
        page
          .getByRole("list", { name: "Movies", exact: true })
          .getByText("Private Fixture", { exact: true }),
      ).toBeVisible();
      if (change === "session expires") {
        expect(
          (
            await page.request.post("/auth/sign-out", {
              headers: { origin: new URL(page.url()).origin },
              data: {},
            })
          ).ok(),
        ).toBe(true);
      } else {
        expect(
          (
            await page.request.put("/api/v1/settings/protected-pin", {
              headers,
              data: { pin },
            })
          ).status(),
        ).toBe(200);
        const relocked = await page.request.get("/api/v1/me");
        expect(relocked.status()).toBe(200);
        const relockedIdentity = await relocked.json();
        expect(relockedIdentity.unlocked).toBe(false);
      }
      await expect(
        page.getByRole("heading", { name: "Sign in to Foxytail", exact: true }),
      ).toBeVisible({
        timeout: 25000,
      });
      await expect(page.locator("body")).not.toContainText("Private Fixture");
      await expect(page.locator("body")).not.toContainText("Session private library");
      await expect(page.getByLabel("PIN", { exact: true })).toHaveCount(0);
      if (change === "session expires") await signIn(page);
      else {
        await page.reload();
        await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
        expect((await (await page.request.get("/api/v1/me")).json()).sessionId).toBe(
          identity.sessionId,
        );
      }
      await expect(
        page.getByRole("button", { name: "Unlock protected libraries", exact: true }),
      ).toBeVisible();
      await expect(page.locator("body")).not.toContainText("Private Fixture");
    } finally {
      const database = new pg.Client({
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT),
        database: process.env.DB_NAME,
        user: process.env.DB_USERNAME,
        password: process.env.DB_PASSWORD,
      });
      await database.connect();
      try {
        await database.query(
          `DELETE FROM "${schema}".jobs WHERE payload->>'library_id' IN (SELECT id::text FROM "${schema}".libraries WHERE id=$1 OR parent_id=$1)`,
          [parent.id],
        );
        await database.query(`DELETE FROM "${schema}".libraries WHERE id=$1 OR parent_id=$1`, [
          parent.id,
        ]);
      } finally {
        await database.end();
      }
    }
  });
}

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("a four-digit PIN set in settings unlocks protected libraries from the phone sheet", async ({
    page,
  }) => {
    await signIn(page);
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Account");
    await page.getByRole("button", { name: "Change PIN", exact: true }).click();
    const pin = page.getByLabel("New PIN", { exact: true });
    await pin.fill("12");
    await page.getByRole("button", { name: "Save PIN", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Use 4 to 12 digits.");
    await pin.fill("2468");
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith("/settings/protected-pin") && response.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "Save PIN", exact: true }).click();
    expect((await saved).status()).toBe(200);
    await page.getByRole("button", { name: "Unlock protected libraries", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Unlock protected libraries", exact: true });
    await expect(sheet).toBeVisible();
    const width = await page.evaluate(() => window.innerWidth);
    await expect
      .poll(async () => {
        const box = await sheet.boundingBox();
        return box && [Math.round(box.x), Math.round(box.width)];
      })
      .toEqual([0, width]);
    await sheet.getByLabel("PIN", { exact: true }).fill("2468");
    await sheet.getByRole("button", { name: "Unlock", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Hide protected libraries", exact: true }),
    ).toBeVisible();
    expect((await (await page.request.get("/api/v1/me")).json()).unlocked).toBe(true);
  });
});
