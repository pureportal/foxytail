import { test, expect, openScreen, openRequestForm } from "./fixtures";
import type { Identity, RequestPolicy } from "@foxytail/contracts";

test("a profile's saved auto-approval policy advances its requests to monitoring", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  const login = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/auth/login" &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await login).status()).toBe(200);
  const identity: Identity = await (await page.request.get("/api/v1/auth/me")).json();
  const created = await page.request.post("/api/v1/profiles", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "Auto-approved requests", adult: false },
  });
  expect(created.status()).toBe(200);
  const profile: { id: string } = await created.json();
  await openScreen(page, "Settings");
  await page.getByRole("tab", { name: "Requests", exact: true }).click();
  const panel = page.getByRole("region", { name: "Request policy", exact: true });
  await panel
    .getByRole("combobox", { name: "Request profile", exact: true })
    .selectOption(profile.id);
  const automatic = panel.getByRole("checkbox", { name: "Auto-approve requests", exact: true });
  await expect(automatic).not.toBeChecked();
  await automatic.check();
  const route = `/api/v1/profiles/${profile.id}/request-policy`;
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === route && response.request().method() === "PUT",
  );
  await panel.getByRole("button", { name: "Save policy", exact: true }).click();
  expect((await saved).status()).toBe(200);
  await panel.getByRole("button", { name: "Reload policy", exact: true }).click();
  await expect(automatic).toBeChecked();
  await expect(panel.getByRole("button", { name: "Save policy", exact: true })).toBeDisabled();
  const policy: RequestPolicy = await (await page.request.get(route)).json();
  expect(policy.auto_approve).toBe(true);
  expect(policy.daily_limit).toBeNull();
  expect(
    (
      (await (
        await page.request.get(`/api/v1/profiles/${identity.profile_id}/request-policy`)
      ).json()) as RequestPolicy
    ).auto_approve,
  ).toBe(false);
  await panel.screenshot({ path: "test-results/request-approval-policy-mobile.png" });
  await page.getByRole("tab", { name: "Profiles", exact: true }).click();
  const profiles = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Profiles", exact: true }) });
  await profiles.getByRole("combobox", { name: "Profile", exact: true }).selectOption(profile.id);
  await expect(panel).toHaveCount(0);
  await openScreen(page, "Requests");
  const form = await openRequestForm(page);
  await form.getByLabel("Title", { exact: true }).fill("Approved by profile policy");
  const submitted = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/requests" &&
      response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Request", exact: true }).click();
  const response = await submitted;
  expect(response.status()).toBe(200);
  expect((await response.json()).status).toBe("monitoring");
  const card = page.getByRole("listitem").filter({
    has: page.getByRole("heading", { name: "Approved by profile policy", exact: true }),
  });
  await expect(card.getByText("Ready for a release", { exact: true })).toBeVisible();
  expect((await page.request.get(route)).status()).toBe(403);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
