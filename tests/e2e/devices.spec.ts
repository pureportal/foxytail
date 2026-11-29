import type { Device } from "@foxytail/contracts";
import { test, expect, openScreen, openSettingsPage, respondToConfirmation } from "./fixtures";
import { layoutFixture } from "./support/layout-fixture";

for (const width of [1280, 390]) {
  test(`device details and revocation keep the current browser at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await layoutFixture(page);
    const token: Device = {
      id: "hearth",
      name: "Hearth",
      current: false,
      device: false,
      revoked: false,
      administration: true,
      account_id: "layout-account",
      username: "alex",
      profile_name: "Family",
      shared: false,
      api_token: true,
      viewers: [],
      settings: null,
      buffer_limited: false,
      user_agent: null,
      created_at: "2026-11-05T10:00:00Z",
      last_seen: "2026-11-05T10:00:00Z",
      expires_at: "9999-12-31T00:00:00Z",
    };
    let devices: Device[] = ["current", "other", "tv"].map((id) => ({
      id,
      name: id === "tv" ? "Living room TV" : "Browser",
      current: id === "current",
      device: id === "tv",
      revoked: false,
      administration: id !== "tv",
      account_id: "layout-account",
      username: "alex",
      profile_name: "Family",
      shared: false,
      api_token: false,
      viewers: [],
      settings: null,
      buffer_limited: false,
      user_agent:
        id === "tv"
          ? null
          : "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/142.0.0.0 Safari/537.36",
      created_at: "2026-11-05T10:00:00Z",
      last_seen: "2026-11-05T11:00:00Z",
      expires_at: "2026-11-12T10:00:00Z",
    }));
    devices.push(token);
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
    await expect(rows).toHaveCount(4);
    const tokenRow = rows.filter({ hasText: "Hearth" });
    await expect(tokenRow).toContainText("Never used");
    await expect(tokenRow.getByRole("button", { name: "Revoke token", exact: true })).toBeVisible();
    await tokenRow.locator("summary").click();
    await expect(tokenRow.locator("dl")).toContainText("API token");
    await expect(tokenRow.locator("dl")).toContainText("Never");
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
    await expect(rows).toHaveCount(2);
    await expect(current).toBeVisible();
    await expect(tokenRow).toBeVisible();
    expect(revoked).toEqual(["other", "tv"]);
    await expect(
      page.getByRole("button", { name: "Revoke other devices", exact: true }),
    ).toHaveCount(0);
  });
}

test("administrators reassign a paired device of another account to shared use", async ({
  page,
}) => {
  await layoutFixture(page);
  const accounts = ["layout-account", "sam"].map((id) => ({
    id,
    name: id === "sam" ? "Sam" : "Alex",
    username: id,
    admin: id !== "sam",
    adult: true,
    child: false,
    pin: false,
    rating_offset: 0,
  }));
  const tv: Device = {
    id: "tv",
    name: "Sam's TV",
    current: false,
    device: true,
    revoked: false,
    administration: false,
    account_id: "sam",
    username: "sam",
    profile_name: "Sam",
    shared: false,
    api_token: false,
    viewers: [],
    settings: null,
    buffer_limited: false,
    user_agent: null,
    created_at: "2026-11-05T10:00:00Z",
    last_seen: "2026-11-05T11:00:00Z",
    expires_at: "2026-11-12T10:00:00Z",
  };
  const saved: unknown[] = [];
  await page.route("**/api/v1/accounts", (route) => route.fulfill({ json: accounts }));
  await page.route("**/api/v1/devices**", async (route) => {
    if (route.request().method() === "PUT") {
      saved.push(route.request().postDataJSON());
      await route.fulfill({ status: 204 });
    } else await route.fulfill({ json: [tv] });
  });
  await page.goto("/");
  await openScreen(page, "Settings");
  await openSettingsPage(page, "Devices");
  const household = page.locator(".settings-list").filter({
    has: page.getByRole("heading", { name: "Household devices", exact: true }),
  });
  await household.getByRole("button", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Sam's TV", exact: true });
  await expect(dialog.getByRole("combobox", { name: "Account", exact: true })).toHaveValue("sam");
  await expect(dialog.getByLabel("Administration", { exact: true })).toHaveCount(0);
  await dialog.getByLabel("Name", { exact: true }).fill("Living room");
  await dialog.getByLabel("Shared", { exact: true }).check();
  await dialog.getByLabel("Alex", { exact: true }).check();
  await expect(
    dialog.getByText("Playback on this device stops and it asks who is watching."),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(saved).toEqual([
    { name: "Living room", access: { mode: "shared", viewers: ["sam", "layout-account"] } },
  ]);
});

test("administrators fix buffering on a paired TV from its remote settings", async ({ page }) => {
  await layoutFixture(page);
  const tv: Device = {
    id: "tv",
    name: "Living room",
    current: false,
    device: true,
    revoked: false,
    administration: false,
    account_id: "sam",
    username: "sam",
    profile_name: "Sam",
    shared: true,
    api_token: false,
    viewers: ["sam"],
    settings: "android_tv",
    buffer_limited: true,
    user_agent: null,
    created_at: "2026-11-05T10:00:00Z",
    last_seen: "2026-11-05T11:00:00Z",
    expires_at: "2026-11-12T10:00:00Z",
  };
  const language = {
    audio_language: "en",
    subtitle_language: "",
    forced_subtitles: false,
  };
  const playback = {
    languages: { movies: language, series: language, anime: language },
    autoplay_next: true,
    skip_intros: false,
    max_quality: 0,
    subtitle_size: 100,
    subtitle_position: "bottom",
    subtitle_style: "system",
    subtitle_color: "white",
    subtitle_font: "sans-serif",
    buffer_ahead: 30,
    buffer_behind: 30,
  };
  let settings = {
    platform: "android_tv",
    revision: 3,
    settings: { playback, updates: { automatic: true } },
    buffer_limited: true,
  };
  const saved: unknown[] = [];
  await page.route("**/api/v1/devices**", async (route) => {
    const request = route.request();
    if (!request.url().endsWith("/settings")) return route.fulfill({ json: [tv] });
    if (request.method() === "PUT") {
      const changes = request.postDataJSON();
      saved.push(changes);
      settings = {
        ...settings,
        revision: settings.revision + 1,
        settings: { ...settings.settings, ...changes },
        buffer_limited: false,
      };
    }
    await route.fulfill({ json: settings });
  });
  await page.goto("/");
  await openScreen(page, "Settings");
  await openSettingsPage(page, "Devices");
  await expect(page.getByText("Playback keeps pausing to buffer", { exact: true })).toBeVisible();
  await page
    .getByRole("tabpanel", { name: "Devices" })
    .getByRole("button", { name: "Settings", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Living room settings",
    exact: true,
  });
  await expect(dialog.getByRole("combobox", { name: "Style", exact: true })).toHaveValue("system");
  await expect(dialog.getByLabel("Automatic updates", { exact: true })).toBeChecked();
  await dialog.getByRole("button", { name: "Set Keep behind to 0 seconds", exact: true }).click();
  await expect(dialog.getByRole("combobox", { name: "Keep behind", exact: true })).toHaveValue("0");
  await expect(dialog.getByRole("status")).toHaveCount(0);
  expect(saved).toEqual([{ playback: { ...playback, buffer_behind: 0 } }]);
});
