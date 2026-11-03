import { test, expect, type Page, openScreen, openRequestForm } from "./fixtures";
import type { Identity, RequestPolicy, RequestQuotaUsage } from "@foxytail/contracts";
import pg from "pg";
import { randomUUID } from "node:crypto";

test("an unlocked administrator sets another profile's protected limit without viewing its usage", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const identity = await signIn(page);
  const pin = "728491";
  expect(
    (
      await page.request.put("/api/v1/protected/pin", {
        headers: { "X-CSRF-Token": identity.csrf },
        data: { password: process.env.E2E_ADMIN_PASSWORD!, pin },
      })
    ).status(),
  ).toBe(204);
  const created = await page.request.post("/api/v1/profiles", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "Protected quota profile", adult: true },
  });
  expect(created.status()).toBe(200);
  const target = ((await created.json()) as { id: string }).id;
  await page.getByRole("button", { name: "Unlock protected libraries", exact: true }).click();
  await page.getByLabel("PIN", { exact: true }).fill(pin);
  const unlocked = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/protected/unlock" &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Unlock", exact: true }).click();
  expect((await unlocked).status()).toBe(200);
  await expect(
    page.getByRole("button", { name: "Hide protected libraries", exact: true }),
  ).toBeVisible();
  await openScreen(page, "Settings");
  await page.getByRole("tab", { name: "Requests", exact: true }).click();
  const panel = page.getByRole("region", { name: "Request policy", exact: true });
  const picker = panel.getByRole("combobox", { name: "Request profile", exact: true });
  await picker.selectOption(target);
  await panel.getByRole("checkbox", { name: "Protected requests", exact: true }).check();
  await expect(picker).toBeEnabled();
  await expect(picker).toHaveValue(target);
  await expect(panel.getByRole("checkbox", { name: "Unlimited", exact: true })).toBeChecked();
  await panel.getByRole("checkbox", { name: "Unlimited", exact: true }).uncheck();
  await panel.getByRole("spinbutton", { name: "Requests per 24 hours", exact: true }).fill("1");
  const route = `/api/v1/profiles/${target}/request-policy`;
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === route && response.request().method() === "PUT",
  );
  await panel.getByRole("button", { name: "Save policy", exact: true }).click();
  expect((await saved).status()).toBe(200);
  const policy: RequestPolicy = await (await page.request.get(`${route}?protected=true`)).json();
  expect(policy).toEqual({
    profile_id: target,
    protected: true,
    auto_approve: false,
    daily_limit: 1,
    revision: 2,
  });
  expect(((await (await page.request.get(route)).json()) as RequestPolicy).daily_limit).toBeNull();
  await panel.getByRole("checkbox", { name: "Protected requests", exact: true }).uncheck();
  await expect(picker).toHaveValue(target);
  await expect(panel.getByRole("checkbox", { name: "Unlimited", exact: true })).toBeChecked();
  await panel.getByRole("checkbox", { name: "Protected requests", exact: true }).check();
  await expect(
    panel.getByRole("spinbutton", { name: "Requests per 24 hours", exact: true }),
  ).toHaveValue("1");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await panel.screenshot({ path: "test-results/protected-request-quotas-mobile.png" });
  await page.getByRole("button", { name: "Hide protected libraries", exact: true }).click();
  await openScreen(page, "Settings");
  await page.getByRole("tab", { name: "Requests", exact: true }).click();
  await expect(
    panel.getByRole("checkbox", { name: "Protected requests", exact: true }),
  ).toHaveCount(0);
  await expect(panel.getByRole("checkbox", { name: "Unlimited", exact: true })).toBeChecked();
  expect((await page.request.get(`${route}?protected=true`)).status()).toBe(404);
});

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  const signedIn = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/auth/login" &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await signedIn).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  return (await (await page.request.get("/api/v1/auth/me")).json()) as Identity;
}

test("a child profile enforces its saved request limit and cannot create a bypass profile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const identity = await signIn(page);
  const created = await page.request.post("/api/v1/profiles", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "Limited requests", adult: false },
  });
  expect(created.status()).toBe(200);
  const child: { id: string } = await created.json();
  await openScreen(page, "Settings");
  await page.getByRole("tab", { name: "Requests", exact: true }).click();
  const panel = page.getByRole("region", { name: "Request policy", exact: true });
  await panel
    .getByRole("combobox", { name: "Request profile", exact: true })
    .selectOption(child.id);
  await expect(panel.getByRole("checkbox", { name: "Unlimited", exact: true })).toBeChecked();
  await panel.getByRole("checkbox", { name: "Unlimited", exact: true }).uncheck();
  await panel.getByRole("spinbutton", { name: "Requests per 24 hours", exact: true }).fill("2");
  const saved = page.waitForResponse(
    (response) =>
      response.url().includes(`/profiles/${child.id}/request-policy`) &&
      response.request().method() === "PUT",
  );
  await panel.getByRole("button", { name: "Save policy", exact: true }).click();
  expect((await saved).status()).toBe(200);
  await page.getByRole("tab", { name: "Profiles", exact: true }).click();
  const profiles = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Profiles", exact: true }) });
  await profiles.getByRole("combobox", { name: "Profile", exact: true }).selectOption(child.id);
  await expect(profiles.getByRole("combobox", { name: "Profile", exact: true })).toHaveValue(
    child.id,
  );
  await expect(profiles.getByRole("button", { name: "Create profile", exact: true })).toHaveCount(
    0,
  );
  await expect(panel).toHaveCount(0);
  await openScreen(page, "Requests");
  await expect(page.getByText("2 of 2 new requests remaining", { exact: true })).toBeVisible();
  const form = page.getByRole("form", { name: "Request a title", exact: true });
  for (const index of [1, 2]) {
    await openRequestForm(page);
    await form.getByLabel("Title", { exact: true }).fill(`Quota request ${index}`);
    const response = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/requests" &&
        response.request().method() === "POST",
    );
    await form.getByRole("button", { name: "Request", exact: true }).click();
    expect((await response).status()).toBe(200);
    await expect(
      page.getByRole("heading", { name: `Quota request ${index}`, exact: true }),
    ).toBeVisible();
  }
  await openRequestForm(page);
  await form.getByLabel("Title", { exact: true }).fill("Third quota request");
  const denied = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/requests" &&
      response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Request", exact: true }).click();
  expect((await denied).status()).toBe(429);
  await expect(page.getByRole("alert")).toContainText("The request limit has been reached");
  await expect(form.getByLabel("Title", { exact: true })).toHaveValue("Third quota request");
  await expect(page.getByRole("heading", { name: "Third quota request", exact: true })).toHaveCount(
    0,
  );
  const usage: RequestQuotaUsage = await (await page.request.get("/api/v1/requests/quota")).json();
  expect(usage.used).toBe(2);
  expect(usage.remaining).toBe(0);
  expect(usage.next_available_at).toBeTruthy();
  expect(
    (
      await page.request.post("/api/v1/profiles", {
        headers: { "X-CSRF-Token": identity.csrf },
        data: { name: "Bypass", adult: false },
      })
    ).status(),
  ).toBe(403);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/request-quotas-child-mobile.png", fullPage: true });
});

test("quota conflicts preserve the draft and reload the accepted revision on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const identity = await signIn(page);
  await openScreen(page, "Settings");
  await page.getByRole("tab", { name: "Requests", exact: true }).click();
  const panel = page.getByRole("region", { name: "Request policy", exact: true });
  const unlimited = panel.getByRole("checkbox", { name: "Unlimited", exact: true });
  await expect(unlimited).toBeChecked();
  await unlimited.uncheck();
  const limit = panel.getByRole("spinbutton", { name: "Requests per 24 hours", exact: true });
  await limit.fill("3");
  const autoApprove = panel.getByRole("checkbox", { name: "Auto-approve requests", exact: true });
  await autoApprove.check();
  const route = `/api/v1/profiles/${identity.profile_id}/request-policy`;
  const current: RequestPolicy = await (await page.request.get(route)).json();
  const changed = await page.request.put(route, {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { revision: current.revision, auto_approve: false, daily_limit: 4 },
  });
  expect(changed.status()).toBe(200);
  await panel.getByRole("button", { name: "Save policy", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("The request policy changed");
  await expect(limit).toHaveValue("3");
  await expect(autoApprove).toBeChecked();
  await panel.getByRole("button", { name: "Reload policy", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Discard changes", exact: true })
    .getByRole("button", { name: "Discard changes", exact: true })
    .click();
  await expect(limit).toHaveValue("4");
  await expect(autoApprove).not.toBeChecked();
  await expect(panel.getByRole("button", { name: "Save policy", exact: true })).toBeDisabled();
  expect(
    await panel
      .getByRole("button", { name: "Save policy", exact: true })
      .evaluate((button) => Number(getComputedStyle(button).opacity)),
  ).toBeLessThan(1);
  await unlimited.check();
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === route && response.request().method() === "PUT",
  );
  await panel.getByRole("button", { name: "Save policy", exact: true }).click();
  expect((await saved).status()).toBe(200);
  expect(((await (await page.request.get(route)).json()) as RequestPolicy).daily_limit).toBeNull();
  await expect(limit).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await panel.screenshot({ path: "test-results/request-quotas-settings-mobile.png" });
});

test("quota profile pages find another account and keep the selected limit outside its page", async ({
  page,
}) => {
  const identity = await signIn(page);
  const created = await page.request.post("/api/v1/accounts", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { username: "quota-directory-user", password: randomUUID(), adult: false, admin: false },
  });
  expect(created.status()).toBe(200);
  const account: { id: string } = await created.json();
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid quota directory fixture schema");
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await db.connect();
  try {
    await db.query(
      `INSERT INTO "${schema}".profiles(id,account_id,name,adult) SELECT gen_random_uuid(),$1,'Directory '||lpad(n::text,4,'0'),false FROM generate_series(0,100) n`,
      [account.id],
    );
    await db.query(
      `INSERT INTO "${schema}".profiles(id,account_id,name,adult) VALUES(gen_random_uuid(),$1,$2,false)`,
      [account.id, "Literal %_\\ α"],
    );
    await openScreen(page, "Settings");
    await page.getByRole("tab", { name: "Requests", exact: true }).click();
    const panel = page.getByRole("region", { name: "Request policy", exact: true });
    const search = panel.getByRole("searchbox", { name: "Profile search", exact: true });
    const chooser = panel.getByRole("combobox", { name: "Request profile", exact: true });
    await search.fill("quota-directory-user");
    await panel.getByRole("button", { name: "Search profiles", exact: true }).click();
    await expect(
      chooser.getByRole("option", { name: "quota-directory-user / Directory 0000", exact: true }),
    ).toHaveCount(1);
    expect(await chooser.getByRole("option").count()).toBeLessThanOrEqual(51);
    await panel.getByRole("button", { name: "Next profiles", exact: true }).click();
    await chooser.selectOption({ label: "quota-directory-user / Directory 0050" });
    const selected = await chooser.inputValue();
    await expect(panel.getByRole("checkbox", { name: "Unlimited", exact: true })).toBeChecked();
    await panel.getByRole("checkbox", { name: "Unlimited", exact: true }).uncheck();
    await panel.getByRole("spinbutton", { name: "Requests per 24 hours", exact: true }).fill("3");
    const saved = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/v1/profiles/${selected}/request-policy` &&
        response.request().method() === "PUT",
    );
    await panel.getByRole("button", { name: "Save policy", exact: true }).click();
    expect((await saved).status()).toBe(200);
    const policy: RequestPolicy = await (
      await page.request.get(`/api/v1/profiles/${selected}/request-policy`)
    ).json();
    expect(policy.profile_id).toBe(selected);
    expect(policy.daily_limit).toBe(3);
    await panel.getByRole("button", { name: "Previous profiles", exact: true }).click();
    await expect(
      chooser.getByRole("option", { name: "quota-directory-user / Directory 0000", exact: true }),
    ).toHaveCount(1);
    await expect(chooser).toHaveValue(selected);
    expect(await chooser.getByRole("option").count()).toBeLessThanOrEqual(51);
    await search.fill("%_\\");
    await panel.getByRole("button", { name: "Search profiles", exact: true }).click();
    await expect(chooser.getByRole("option")).toHaveCount(2);
    await expect(
      chooser.getByRole("option", { name: "quota-directory-user / Literal %_\\ α", exact: true }),
    ).toHaveCount(1);
    await expect(chooser).toHaveValue(selected);
    await search.fill("No quota profile matches");
    await panel.getByRole("button", { name: "Search profiles", exact: true }).click();
    await expect(panel.getByRole("status").filter({ hasText: /^No profiles$/ })).toBeVisible();
    await expect(chooser.getByRole("option")).toHaveCount(1);
    await expect(chooser).toHaveValue(selected);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await panel.screenshot({ path: "test-results/request-quotas-directory-mobile.png" });
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    try {
      await db.query(`DELETE FROM "${schema}".accounts WHERE id=$1`, [account.id]);
    } finally {
      await db.end();
    }
  }
});
