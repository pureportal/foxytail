import type { Identity } from "@foxytail/contracts";
import { expect, test } from "./fixtures";
import { layoutFixture } from "./support/layout-fixture";

test("the watch party button shows who is watching and saves only changes", async ({ page }) => {
  await layoutFixture(page);
  const identity: Identity = {
    accountId: "layout-account",
    profileId: "layout-profile",
    profileName: "Layout review",
    sessionId: "layout-session",
    permissionsVersion: "1",
    admin: true,
    adult: false,
    child: false,
    pin: false,
    settingsApproved: true,
    settingsUntil: new Date(Date.now() + 3_600_000).toISOString(),
    deviceSettings: "open",
    shared: false,
    ageLimit: null,
    party: [],
    unlockMinutes: 15,
    unlocked: false,
    csrf: "layout-csrf",
    serverTime: new Date().toISOString(),
  };
  await page.route("**/api/v1/me", (route) => route.fulfill({ json: identity }));
  await page.route(
    (url) => url.pathname === "/api/v1/sessions/viewers",
    async (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({
          json: {
            items: [{ id: "child", name: "Mia", child: true, avatar: null }],
            nextCursor: null,
          },
        });
      identity.party = route.request().postDataJSON().accounts;
      identity.ageLimit = identity.party.length ? 12 : null;
      await route.fulfill({ json: identity });
    },
  );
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
