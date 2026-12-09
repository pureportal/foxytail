import type { Identity } from "@foxytail/contracts";
import { test, expect, createAccount, recoveryLink, signInAsAdmin, signOut } from "./fixtures";

test("an operator recovery link signs a household account in once", async ({ page }) => {
  await signInAsAdmin(page);
  const administrator: Identity = await (await page.request.get("/api/v1/auth/me")).json();
  const account = await createAccount(page, administrator.csrf, {
    name: "Recovered account",
    adult: true,
  });
  await signOut(page);
  const link = await recoveryLink(account.email);
  await page.goto(link);
  await expect(page).toHaveURL(/\/settings\/account$/);
  await expect(page.getByRole("navigation", { name: "Main", exact: true })).toBeVisible();
  const recovered: Identity = await (await page.request.get("/api/v1/auth/me")).json();
  expect(recovered.account_id).toBe(account.id);
  expect(recovered.profile_id).toBe(account.profile);
  await signOut(page);
  await page.goto(link);
  await expect(page.getByRole("alert")).toBeVisible();
  expect((await page.request.get("/api/v1/auth/me")).status()).toBe(401);
});
