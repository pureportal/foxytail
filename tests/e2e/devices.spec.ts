import type { Device } from "@foxytail/contracts";
import { test, expect, openScreen, openSettingsPage, respondToConfirmation } from "./fixtures";
import { layoutFixture } from "./support/layout-fixture";

for (const width of [1280, 390]) {
  test(`device details and revocation keep the current browser at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await layoutFixture(page);
    let devices: Device[] = ["current", "other", "tv"].map((id) => ({
      id,
      name: id === "tv" ? "Living room TV" : "Browser",
      current: id === "current",
      device: id === "tv",
      revoked: false,
      administration: id !== "tv",
      username: "alex",
      profile_name: "Family",
      shared: false,
      viewers: [],
      user_agent:
        id === "tv"
          ? null
          : "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/142.0.0.0 Safari/537.36",
      created_at: "2026-11-05T10:00:00Z",
      last_seen: "2026-11-05T11:00:00Z",
      expires_at: "2026-11-12T10:00:00Z",
    }));
    const revoked: string[] = [];
    await page.route("**/api/v1/devices**", async (route) => {
      if (route.request().method() === "DELETE") {
        const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
        revoked.push(id);
        devices = devices.filter((device) => device.id !== id);
        await route.fulfill({ status: 204 });
      } else await route.fulfill({ json: devices });
    });
    await page.goto("/");
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Devices");
    const rows = page.locator(".device-list > li");
    await expect(rows).toHaveCount(3);
    const current = rows.filter({ hasText: "This device" });
    await expect(current).toContainText("Chrome on Windows");
    await expect(current).toContainText("alex · Family");
    await expect(current.getByRole("button", { name: "Revoke device", exact: true })).toHaveCount(
      0,
    );
    await current.locator("summary").click();
    await expect(current.locator("dl")).toContainText("Chrome 142.0.0.0");
    await expect(current.locator("dl")).toContainText("Administrator");
    await expect(current.locator("dl")).toContainText("Signed in");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.getByRole("button", { name: "Revoke other devices", exact: true }).click();
    await respondToConfirmation(page, false);
    await page.screenshot({ path: test.info().outputPath(`devices-${width}.png`), fullPage: true });
    expect(revoked).toEqual([]);
    await page.getByRole("button", { name: "Revoke other devices", exact: true }).click();
    await respondToConfirmation(page, true);
    await expect(rows).toHaveCount(1);
    await expect(current).toBeVisible();
    expect(revoked).toEqual(["other", "tv"]);
    await expect(
      page.getByRole("button", { name: "Revoke other devices", exact: true }),
    ).toHaveCount(0);
  });
}
