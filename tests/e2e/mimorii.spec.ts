import { test, expect, openScreen, openSettingsPage, respondToConfirmation } from "./fixtures";
import { layoutFixture } from "./support/layout-fixture";

test("Mimorii enrollment defaults to hosted service and supports disconnect", async ({ page }) => {
  await layoutFixture(page);
  let connected = false;
  let enrollment: unknown;
  let policy = { enabled: false, report_problems: false, metrics: [] as string[] };
  const available_metrics = [
    { key: "movies", label: "Movies", group: "Library" },
    { key: "series", label: "Series", group: "Library" },
    { key: "serverId", label: "Server ID", group: "Identity" },
  ];
  await page.route("**/api/v1/server/mimorii", async (route) => {
    if (route.request().method() === "PUT") {
      enrollment = route.request().postDataJSON();
      connected = true;
    }
    if (route.request().method() === "PATCH") policy = route.request().postDataJSON();
    if (route.request().method() === "DELETE") {
      connected = false;
      await route.fulfill({ status: 204 });
      return;
    }
    await route.fulfill({
      json: {
        connected,
        ...policy,
        available_metrics,
        base_url: "https://mimorii.app",
        last_attempt_at: null,
        last_sent_at: connected ? "2026-11-05T12:00:00Z" : null,
        last_error: null,
      },
    });
  });
  await page.goto("/");
  await openScreen(page, "Settings");
  await openSettingsPage(page, "Monitoring");
  await expect(page.getByRole("link", { name: "Get enrollment code" })).toHaveAttribute(
    "href",
    "https://mimorii.app/app/monitoring/heartbeats?connect=foxytail",
  );
  await page.getByLabel("Enrollment code", { exact: true }).fill(`mim_hb_${"a".repeat(43)}`);
  await page.getByRole("button", { name: "Connect Mimorii", exact: true }).click();
  await expect(page.getByText("Reporting paused", { exact: true })).toBeVisible();
  expect(enrollment).toEqual({
    base_url: "https://mimorii.app",
    enrollment_code: `mim_hb_${"a".repeat(43)}`,
    policy: { enabled: false, report_problems: false, metrics: [] },
  });
  await page.getByText("Library", { exact: true }).last().click();
  await page.getByLabel("Movies", { exact: true }).check();
  await page.getByLabel("Series", { exact: true }).check();
  await page.getByLabel("Send reports", { exact: true }).check();
  await page.getByRole("button", { name: "Save reporting settings" }).click();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  expect(policy).toEqual({ enabled: true, report_problems: false, metrics: ["movies", "series"] });
  await page.getByLabel("Send reports", { exact: true }).uncheck();
  await page.getByRole("button", { name: "Save reporting settings" }).click();
  await expect(page.getByText("Reporting paused", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Enrollment code", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Disconnect Mimorii", exact: true }).click();
  await respondToConfirmation(page, false);
  await expect(page.getByText("Reporting paused", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Disconnect Mimorii", exact: true }).click();
  await respondToConfirmation(page, true);
  await expect(page.getByLabel("Enrollment code", { exact: true })).toHaveValue("");
});
