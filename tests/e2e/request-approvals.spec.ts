import {
  test,
  expect,
  openScreen,
  openSettingsPage,
  openRequestForm,
  createAccount,
  switchAccount,
  enterCredentials,
} from "./fixtures";
import type { Identity, RequestPolicy } from "@foxytail/contracts";

test("an account's saved auto-approval policy advances its requests to monitoring", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await enterCredentials(page);
  const login = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/auth/password/sign-in" &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await login).status()).toBe(200);
  const identity: Identity = await (await page.request.get("/api/v1/me")).json();
  const account = await createAccount(page, identity.csrf, {
    name: "Auto-approved requests",
  });
  const profile = { id: account.profile };
  await openScreen(page, "Settings");
  await openSettingsPage(page, "Requests");
  const panel = page.getByRole("region", { name: "Request policy", exact: true });
  await panel.getByRole("combobox", { name: "Account", exact: true }).selectOption(profile.id);
  const automatic = panel.getByRole("switch", { name: "Auto-approve requests", exact: true });
  await expect(automatic).not.toBeChecked();
  await automatic.check();
  const route = `/api/v1/profiles/${profile.id}/request-policy`;
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === route && response.request().method() === "PUT",
  );
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  expect((await saved).status()).toBe(200);
  await page.reload();
  await panel.getByRole("combobox", { name: "Account", exact: true }).selectOption(profile.id);
  await expect(automatic).toBeChecked();
  await expect(panel.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  const policy: RequestPolicy = await (await page.request.get(route)).json();
  expect(policy.autoApprove).toBe(true);
  expect(policy.dailyLimit).toBeNull();
  expect(
    (
      (await (
        await page.request.get(`/api/v1/profiles/${identity.profileId}/request-policy`)
      ).json()) as RequestPolicy
    ).autoApprove,
  ).toBe(false);
  await panel.screenshot({ path: "test-results/request-approval-policy-mobile.png" });
  await switchAccount(page, account);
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
  expect(response.status()).toBe(201);
  expect((await response.json()).status).toBe("monitoring");
  const card = page.getByRole("listitem").filter({
    has: page.getByRole("heading", { name: "Approved by profile policy", exact: true }),
  });
  await expect(card.getByText("Waiting to search", { exact: true })).toBeVisible();
  expect((await page.request.get(route)).status()).toBe(403);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
