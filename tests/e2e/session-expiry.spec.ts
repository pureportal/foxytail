import { randomUUID, randomInt } from "node:crypto";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { test, expect, type Page, openScreen, openSettingsPage } from "./fixtures";
import { withMusicLibrary } from "./music-fixture";

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  const signedIn = page.waitForResponse((response) => response.url().endsWith("/auth/login"));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await signedIn).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  return (await page.request.get("/api/v1/auth/me")).json();
}

test("server sign-out clears playing audio and OS media metadata", async ({ page }) => {
  const identity = await signIn(page);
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
        await page.request.post("/api/v1/auth/logout", {
          headers: { "X-CSRF-Token": identity.csrf },
        })
      ).status(),
    ).toBe(204);
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible({
      timeout: 25000,
    });
    await expect(dock).toHaveCount(0);
    await expect(page.locator("audio,video")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => navigator.mediaSession.metadata)).toBeNull();
    await expect(page.getByRole("navigation", { name: "Main", exact: true })).toHaveCount(0);
    await signIn(page);
  });
});

for (const change of ["session expires", "PIN resets", "library grant is removed"] as const) {
  test(`an idle protected view is purged when its ${change}`, async ({ page }) => {
    const schema = process.env.MEDIA_DB_SCHEMA!;
    if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid session test schema");
    const identity = await signIn(page);
    const headers = { "X-CSRF-Token": identity.csrf };
    const pin = String(randomInt(10_000_000, 100_000_000));
    expect(
      (
        await page.request.put("/api/v1/protected/pin", {
          headers,
          data: { password: process.env.E2E_ADMIN_PASSWORD, pin },
        })
      ).status(),
    ).toBe(204);
    const root = path.resolve("data", schema, `session-private-${randomUUID()}`);
    await mkdir(root);
    await copyFile(
      path.resolve("data", schema, "adult", "Private Fixture.mp4"),
      path.join(root, "Private Fixture.mp4"),
    );
    const created = await page.request.post("/api/v1/libraries", {
      headers,
      data: {
        name: "Session private library",
        protected: true,
        folders: [{ kind: "movie", path: root }],
      },
    });
    expect(created.status()).toBe(200);
    const library = await created.json();
    try {
      await page.getByRole("button", { name: "Unlock protected libraries", exact: true }).click();
      await page.getByLabel("PIN", { exact: true }).fill(pin);
      await page.getByRole("button", { name: "Unlock", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "Hide protected libraries", exact: true }),
      ).toBeVisible();
      await expect
        .poll(
          async () =>
            (await (await page.request.get(`/api/v1/movies?library_id=${library.id}`)).json()).items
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
        expect((await page.request.post("/api/v1/auth/logout", { headers })).status()).toBe(204);
      } else {
        if (change === "library grant is removed") {
          expect(
            (
              await page.request.put(`/api/v1/libraries/${library.id}/grants`, {
                headers,
                data: { account_id: identity.account_id, allow: false },
              })
            ).status(),
          ).toBe(204);
        } else
          expect(
            (
              await page.request.put("/api/v1/protected/pin", {
                headers,
                data: { password: process.env.E2E_ADMIN_PASSWORD, pin },
              })
            ).status(),
          ).toBe(204);
        const relocked = await page.request.get("/api/v1/auth/me");
        expect(relocked.status()).toBe(200);
        const relockedIdentity = await relocked.json();
        expect(relockedIdentity.unlocked).toBe(false);
        if (change === "library grant is removed") {
          expect(relockedIdentity.session_id).toBe(identity.session_id);
          expect(relockedIdentity.permissions_version).not.toBe(identity.permissions_version);
        }
      }
      await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible({
        timeout: 25000,
      });
      await expect(page.locator("body")).not.toContainText("Private Fixture");
      await expect(page.locator("body")).not.toContainText("Session private library");
      await expect(page.getByLabel("PIN", { exact: true })).toHaveCount(0);
      if (change === "session expires") await signIn(page);
      else {
        await page.reload();
        await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
        expect((await (await page.request.get("/api/v1/auth/me")).json()).session_id).toBe(
          identity.session_id,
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
        await database.query(`DELETE FROM "${schema}".jobs WHERE payload->>'library_id'=$1`, [
          library.id,
        ]);
        await database.query(`DELETE FROM "${schema}".libraries WHERE id=$1`, [library.id]);
      } finally {
        await database.end();
      }
    }
  });
}

test("a rejected PIN-change password preserves the signed-in session", async ({ page }) => {
  const identity = await signIn(page);
  await openScreen(page, "Settings");
  await page.getByRole("button", { name: "Change PIN", exact: true }).click();
  await page
    .getByLabel("New PIN", { exact: true })
    .fill(String(randomInt(10_000_000, 100_000_000)));
  await page.getByLabel("Account password", { exact: true }).fill("incorrect-test-password");
  const rejected = page.waitForResponse(
    (response) =>
      response.url().endsWith("/protected/pin") && response.request().method() === "PUT",
  );
  await page.getByRole("button", { name: "Save PIN", exact: true }).click();
  expect((await rejected).status()).toBe(401);
  await expect(page.getByRole("alert")).toContainText("Username or password is incorrect");
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
  expect((await (await page.request.get("/api/v1/auth/me")).json()).session_id).toBe(
    identity.session_id,
  );
});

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
    await page
      .getByLabel("Account password", { exact: true })
      .fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Save PIN", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Use 4 to 12 digits.");
    await pin.fill("2468");
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith("/protected/pin") && response.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "Save PIN", exact: true }).click();
    expect((await saved).status()).toBe(204);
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
    expect((await (await page.request.get("/api/v1/auth/me")).json()).unlocked).toBe(true);
  });
});
