import { openScreen, openSettingsPage } from "./fixtures";
import { test, expect, type Page } from "@playwright/test";

async function mockServer(page: Page, waitForIdentity: Promise<void> = Promise.resolve()) {
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = [];
    if (path === "/api/v1/me") {
      await waitForIdentity;
      body = {
        accountId: "brand-account",
        sessionId: "brand-session",
        profileId: "brand-profile",
        profileName: "Test",
        csrf: "test-csrf",
        permissionsVersion: "1",
        admin: true,
        adult: true,
        child: false,
        pin: true,
        settingsApproved: true,
        settingsUntil: new Date(Date.now() + 3_600_000).toISOString(),
        deviceSettings: "open",
        temporary: false,
        unlockMinutes: 15,
        unlocked: false,
        unlockedUntil: null,
        serverTime: new Date().toISOString(),
      };
    } else if (path === "/api/v1/items") {
      body = { items: [], nextCursor: null };
    } else if (path === "/api/v1/server/connection-options") {
      body = { public_url: "https://media.example.com" };
    } else if (path === "/api/v1/profiles") {
      body = { items: [], nextCursor: null };
    } else if (path === "/api/v1/profiles/brand-profile/request-policy") {
      body = {
        profileId: "brand-profile",
        protected: false,
        revision: "brand-policy",
        dailyLimit: null,
        autoApprove: false,
      };
    } else if (path === "/api/v1/settings/pairing") {
      body = { revision: "brand-pairing", enabled: true, approvers: { mode: "all" } };
    } else if (path === "/api/v1/settings/playback-cache") {
      body = {
        policy: {
          maxBytes: 8 * 1024 ** 3,
          minFreeBytes: 1024 ** 3,
          retentionSeconds: 86400,
          revision: 1,
        },
        usedBytes: 0,
        reservedBytes: 0,
        freeBytes: 64 * 1024 ** 3,
      };
    }
    await route.fulfill({ json: body });
  });
}

test("SVG identity and install icons load on desktop and mobile", async ({ page }) => {
  await mockServer(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const brand = page.getByRole("link", { name: "Foxytail", exact: true });
  await expect(brand).toBeVisible();
  const images = brand.locator("img");
  await expect(images).toHaveCount(2);
  await expect
    .poll(() =>
      images.evaluateAll((images: HTMLImageElement[]) =>
        images.every((image) => image.complete && image.naturalWidth > 0),
      ),
    )
    .toBe(true);
  const favicon = await page.locator('link[rel="icon"]').getAttribute("href");
  expect(favicon).toBe("/brand/foxytail.svg");
  const response = await page.request.get(favicon!);
  expect(response.headers()["content-type"]).toContain("image/svg+xml");
  expect(await response.text()).toContain("<path");
  const manifest = await (await page.request.get("/manifest.webmanifest")).json();
  for (const icon of manifest.icons) {
    const response = await page.request.get(icon.src);
    expect(response.ok()).toBe(true);
    expect(response.headers()["content-type"]).toContain("image/png");
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(brand).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test("tail spinner rotates and responds to reduced motion while mounted", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await mockServer(page, held);
  try {
    await page.goto("/");
    const spinner = page.getByRole("status", { name: "Loading", exact: true });
    await expect(spinner).toBeVisible();
    const tail = spinner.locator("img");
    const transform = () => tail.evaluate((element) => getComputedStyle(element).transform);
    const initial = await transform();
    await expect.poll(transform).not.toBe(initial);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(transform).toBe("none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect.poll(transform).not.toBe("none");
    release();
    await expect(spinner).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  } finally {
    release();
  }
});

test("show and hide complete, survive interruption, and honor reduced motion", async ({ page }) => {
  await mockServer(page);
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "Unlock protected libraries", exact: true });
  await toggle.click();
  await expect(page.getByLabel("PIN", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("PIN", { exact: true })).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await toggle.click();
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await toggle.click();
  await expect(page.getByLabel("PIN", { exact: true })).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-haspopup", "dialog");
  await page.keyboard.press("Escape");
  await openScreen(page, "Settings");
  await openSettingsPage(page, "Server");
  await page.getByRole("button", { name: "Show QR", exact: true }).click();
  const qr = page.locator('img[alt="Server address QR code"]');
  await expect(qr).toBeVisible();
  await page.getByRole("button", { name: "Hide QR", exact: true }).click();
  await expect(qr).toBeHidden();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Show QR", exact: true }).click();
  await expect(qr).toBeVisible();
  await page.getByRole("button", { name: "Hide QR", exact: true }).click();
  await expect(qr).toBeHidden();
});
