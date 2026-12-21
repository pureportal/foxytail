import { expect, test } from "@pureportal/parity/playwright";
import type { Page, Response } from "@playwright/test";
import { openRequestForm, openScreen, signInAsAdmin } from "../e2e/fixtures";

function apiResponse(page: Page, method: string, path: RegExp): Promise<Response> {
  return page.waitForResponse(
    (response) =>
      response.request().method() === method && path.test(new URL(response.url()).pathname),
  );
}

test("the library, requests and agent settings use only agent-reachable operations", async ({
  page,
}) => {
  await signInAsAdmin(page);
  for (const screen of ["Movies", "Series", "Music", "Books", "Collections", "Downloads"])
    await openScreen(page, screen);

  await openScreen(page, "Requests");
  const form = await openRequestForm(page);
  await form.getByLabel("Title", { exact: true }).fill("Parity premiere");
  const requested = apiResponse(page, "POST", /^\/api\/v1\/requests$/);
  await form.getByRole("button", { name: "Request", exact: true }).click();
  expect((await requested).status()).toBe(201);

  await page.goto("/settings/connect-agent");
  await expect(page.getByRole("heading", { name: "Connect an agent", exact: true })).toBeVisible();

  await page.goto("/settings/access-tokens");
  await page.getByLabel("Name", { exact: true }).fill("Parity token");
  const created = apiResponse(page, "POST", /^\/api\/v1\/access-tokens$/);
  await page.getByRole("button", { name: "Create token", exact: true }).click();
  expect((await created).status()).toBe(201);
  await page.getByRole("button", { name: "Done", exact: true }).click();

  await page.goto("/settings/webhooks");
  await page.getByLabel("URL", { exact: true }).fill("https://hooks.example.test/foxytail");
  await page.getByLabel("foxytail.request.created", { exact: true }).check();
  const subscribed = apiResponse(page, "POST", /^\/api\/v1\/webhook-subscriptions$/);
  await page.getByRole("button", { name: "Add webhook", exact: true }).click();
  expect((await subscribed).status()).toBe(201);
  await page.getByRole("button", { name: "Done", exact: true }).click();

  await page.goto("/settings/connected-apps");
  const app = page.getByRole("listitem").filter({ hasText: "Parity token" });
  await app.getByRole("button", { name: "Disconnect", exact: true }).click();
  const revoked = apiResponse(page, "DELETE", /^\/auth\/connected-apps\//);
  await page.getByRole("button", { name: "Disconnect app", exact: true }).click();
  expect((await revoked).ok()).toBe(true);
  await expect(app).toHaveCount(0);
});
