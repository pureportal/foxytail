import { test, expect, openScreen, openRequestForm } from "./fixtures";
import type { RequestCreated } from "@foxytail/contracts";

test("manual episode requests require explicit numbers and preserve their displayed scope", async ({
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
  await openScreen(page, "Requests");
  await expect(page.getByRole("region", { name: "Provider requests", exact: true })).toHaveCount(0);
  const form = await openRequestForm(page);
  await form.getByLabel("Title", { exact: true }).fill("Manual browser series");
  await form.getByRole("combobox", { name: "Type", exact: true }).selectOption("series");
  await expect(form.getByRole("button", { name: "Request", exact: true })).toBeDisabled();
  await form.getByLabel("Season", { exact: true }).fill("02");
  await form.getByLabel("Episode", { exact: true }).fill("003");
  const created = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/requests" &&
      response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Request", exact: true }).click();
  const response = await created;
  expect(response.status()).toBe(200);
  const series: RequestCreated = await response.json();
  await expect(form).toHaveCount(0);
  const card = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: "Manual browser series", exact: true }) });
  await expect(card.getByText("Season 2, episode 3", { exact: true })).toBeVisible();
  const detail = await (await page.request.get(`/api/v1/requests/${series.id}`)).json();
  expect(detail.request.scope).toEqual({ type: "episode", season: 2, episode: 3 });
  await openRequestForm(page);
  await form.getByRole("combobox", { name: "Type", exact: true }).selectOption("anime");
  await form.getByLabel("Title", { exact: true }).fill("Manual browser anime");
  await expect(form.getByLabel("Season", { exact: true })).toHaveCount(0);
  await form.getByLabel("Episode", { exact: true }).fill("17");
  const absolute = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/requests" &&
      response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Request", exact: true }).click();
  expect((await absolute).status()).toBe(200);
  const anime = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: "Manual browser anime", exact: true }) });
  await expect(anime.getByText("Absolute episode 17", { exact: true })).toBeVisible();
  await openRequestForm(page);
  await form.getByRole("combobox", { name: "Type", exact: true }).selectOption("anime");
  await form.getByRole("combobox", { name: "Numbering", exact: true }).selectOption("season");
  await expect(form.getByLabel("Season", { exact: true })).toBeVisible();
  await form.getByRole("combobox", { name: "Type", exact: true }).selectOption("movie");
  await expect(form.getByLabel("Season", { exact: true })).toHaveCount(0);
  await expect(form.getByLabel("Episode", { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/manual-request-scopes-mobile.png", fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/manual-request-scopes-desktop.png", fullPage: true });
});
