import { test, expect, type Page, openScreen } from "./fixtures";
import type { Identity, RequestPolicy } from "@foxytail/contracts";
import AxeBuilder from "@axe-core/playwright";

async function openPolicy(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  const identity: Identity = await (await page.request.get("/api/v1/auth/me")).json();
  const created = await page.request.post("/api/v1/profiles", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "Policy draft profile", adult: true },
  });
  expect(created.ok()).toBe(true);
  const profile: { id: string } = await created.json();
  await openScreen(page, "Settings");
  await page.getByRole("tab", { name: "Requests", exact: true }).click();
  const panel = page.getByRole("region", { name: "Request policy", exact: true });
  const picker = panel.getByRole("combobox", { name: "Request profile", exact: true });
  await picker.selectOption(profile.id);
  await expect(panel.getByLabel("Unlimited", { exact: true })).toBeEnabled();
  return { identity, profile, panel, picker };
}

test("invalid request policy drafts survive canceled navigation, reloads and policy reloads", async ({
  page,
}) => {
  const { panel } = await openPolicy(page);
  const unlimited = panel.getByLabel("Unlimited", { exact: true });
  await unlimited.uncheck();
  const limit = panel.getByLabel("Requests per 24 hours", { exact: true });
  await expect(limit).toHaveValue("");
  await expect(panel.getByRole("button", { name: "Save policy", exact: true })).toBeDisabled();
  const library = page
    .getByRole("navigation", { name: "Main", exact: true })
    .getByRole("button", { name: "Library", exact: true });
  await library.click();
  const confirmation = page.getByRole("dialog", { name: "Discard changes", exact: true });
  await expect(confirmation).toBeVisible();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.screenshot({ path: "artifacts/ux/after/request-policy-draft-confirmation-390.png" });
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(limit).toHaveValue("");
  await page.getByRole("tab", { name: "About", exact: true }).click();
  await page.getByRole("tab", { name: "Requests", exact: true }).click();
  await expect(limit).toHaveValue("");
  await Promise.all([
    page.waitForEvent("dialog", { timeout: 5000 }).then(async (prompt) => {
      expect(prompt.type()).toBe("beforeunload");
      await prompt.dismiss();
    }),
    page.evaluate(() => window.location.reload()),
  ]);
  await expect(limit).toHaveValue("");
  await limit.fill("7");
  const reload = panel.getByRole("button", { name: "Reload policy", exact: true });
  await reload.click();
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(reload).toBeFocused();
  await expect(limit).toHaveValue("7");
  await reload.click();
  await confirmation.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(unlimited).toBeChecked();
  await library.click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await expect(confirmation).toHaveCount(0);
});

test("request policy profile and protected scope changes require discarding the current draft", async ({
  page,
}) => {
  const { identity, profile, panel, picker } = await openPolicy(page);
  const automatic = panel.getByLabel("Auto-approve requests", { exact: true });
  await automatic.check();
  await picker.selectOption(identity.profile_id);
  const confirmation = page.getByRole("dialog", { name: "Discard changes", exact: true });
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(picker).toHaveValue(profile.id);
  await expect(automatic).toBeChecked();
  await picker.selectOption(identity.profile_id);
  await confirmation.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(picker).toHaveValue(identity.profile_id);
  await expect(automatic).not.toBeChecked();
  const pin = "728491";
  expect(
    (
      await page.request.put("/api/v1/protected/pin", {
        headers: { "X-CSRF-Token": identity.csrf },
        data: { password: process.env.E2E_ADMIN_PASSWORD!, pin },
      })
    ).ok(),
  ).toBe(true);
  await page.getByRole("button", { name: "Unlock protected libraries", exact: true }).click();
  await page.getByLabel("PIN", { exact: true }).fill(pin);
  await page.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Hide protected libraries", exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Requests", exact: true }).click();
  const protectedScope = panel.getByLabel("Protected requests", { exact: true });
  await expect(automatic).toBeEnabled();
  await automatic.check();
  await protectedScope.click();
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(protectedScope).not.toBeChecked();
  await expect(automatic).toBeChecked();
  await protectedScope.click();
  await confirmation.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(protectedScope).toBeChecked();
  await expect(automatic).not.toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("request policy saves prevent duplicate writes and keep the target fixed until completion", async ({
  page,
}) => {
  const { profile, panel, picker } = await openPolicy(page);
  await panel.getByLabel("Unlimited", { exact: true }).uncheck();
  await panel.getByLabel("Requests per 24 hours", { exact: true }).fill("7");
  const route = `/api/v1/profiles/${profile.id}/request-policy`;
  let release!: () => void;
  let received!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const responseReady = new Promise<void>((resolve) => {
    received = resolve;
  });
  let writes = 0;
  await page.route(`**${route}*`, async (request) => {
    if (request.request().method() !== "PUT") {
      await request.continue();
      return;
    }
    writes++;
    const response = await request.fetch();
    received();
    await held;
    await request.fulfill({ response });
  });
  try {
    const submit = panel.getByRole("button", { name: "Save policy", exact: true });
    await submit.click();
    await responseReady;
    await expect(submit).toBeDisabled();
    await expect(picker).toBeDisabled();
    await expect(panel.getByRole("button", { name: "Reload policy", exact: true })).toBeDisabled();
    await panel
      .getByRole("form", { name: "Request policy", exact: true })
      .evaluate((form: HTMLFormElement) => {
        form.requestSubmit();
        form.requestSubmit();
      });
    release();
    await expect(panel.getByRole("status")).toHaveText("Policy saved.");
    await expect(picker).toBeEnabled();
    await expect(submit).toBeDisabled();
    expect(writes).toBe(1);
    const saved: RequestPolicy = await (await page.request.get(route)).json();
    expect(saved.daily_limit).toBe(7);
    await page.setViewportSize({ width: 320, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({
      path: "artifacts/ux/after/request-policy-saved-320.png",
      fullPage: true,
    });
    await page
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("button", { name: "Library", exact: true })
      .click();
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
  }
});

test("switching the signed-in profile protects drafts across settings sections", async ({
  page,
}) => {
  const { identity, profile, panel } = await openPolicy(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await panel.getByLabel("Unlimited", { exact: true }).uncheck();
  await page.getByRole("tab", { name: "Profiles", exact: true }).click();
  const picker = page.getByRole("tabpanel").getByRole("combobox", { name: "Profile", exact: true });
  await picker.selectOption(profile.id);
  const confirmation = page.getByRole("dialog", { name: "Discard changes", exact: true });
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(picker).toHaveValue(identity.profile_id);
  const retained: Identity = await (await page.request.get("/api/v1/auth/me")).json();
  expect(retained.profile_id).toBe(identity.profile_id);
  await page.getByRole("tab", { name: "Requests", exact: true }).click();
  await expect(panel.getByLabel("Unlimited", { exact: true })).not.toBeChecked();
  await expect(panel.getByLabel("Requests per 24 hours", { exact: true })).toHaveValue("");
  await page.getByRole("tab", { name: "Profiles", exact: true }).click();
  await picker.selectOption(profile.id);
  await confirmation.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(picker).toHaveValue(profile.id);
  const switched: Identity = await (await page.request.get("/api/v1/auth/me")).json();
  expect(switched.profile_id).toBe(profile.id);
  await page.getByRole("tab", { name: "Requests", exact: true }).click();
  await expect(panel.getByLabel("Unlimited", { exact: true })).toBeChecked();
});
