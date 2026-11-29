import type { Identity } from "@foxytail/contracts";
import { expect, test } from "./fixtures";
import { layoutFixture } from "./support/layout-fixture";

test("the watch party button shows who is watching and saves only changes", async ({ page }) => {
  await layoutFixture(page);
  const identity: Identity = {
    account_id: "layout-account",
    profile_id: "layout-profile",
    profile_name: "Layout review",
    username: "layout-review",
    session_id: "layout-session",
    permissions_version: "1",
    admin: true,
    adult: false,
    child: false,
    pin: false,
    settings_approved: true,
    settings_until: new Date(Date.now() + 3_600_000).toISOString(),
    device_settings: "open",
    shared: false,
    age_limit: null,
    party: [],
    unlock_minutes: 15,
    unlocked: false,
    csrf: "layout-csrf",
    server_time: new Date().toISOString(),
  };
  await page.route("**/api/v1/auth/me", (route) => route.fulfill({ json: identity }));
  await page.route("**/api/v1/auth/session/viewers", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: [{ id: "child", name: "Mia", child: true, avatar: null }] });
    identity.party = route.request().postDataJSON().accounts;
    identity.age_limit = identity.party.length ? 12 : null;
    await route.fulfill({ json: identity });
  });
  await page.goto("/");
  const party = page.getByRole("button", { name: "Watch party", exact: true });
  await expect(party).toHaveAttribute("aria-pressed", "false");
  await expect(party.locator(".party-count")).toHaveCount(0);

  await party.click();
  const dialog = page.getByRole("dialog", { name: "Watch party" });
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();
  await dialog.getByRole("button", { name: "Mia", exact: true }).click();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(party).toHaveAttribute("aria-pressed", "true");
  await expect(party.locator(".party-count")).toHaveText("1");
});
