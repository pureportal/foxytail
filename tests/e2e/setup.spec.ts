import { test, expect } from "./fixtures";

test("setup status failure offers a retry without guessing the account state", async ({ page }) => {
  await page.route("**/auth/config", (route) => route.abort(), { times: 1 });
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("Could not reach the server");
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Sign in to Foxytail", exact: true }),
  ).toBeVisible();
});
