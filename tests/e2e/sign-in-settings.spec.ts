import { adminEmail, expect, openScreen, openSettingsPage, signInAsAdmin, test } from "./fixtures";
import type { Browser, Page } from "@playwright/test";
import { startSmtpSink } from "./smtp-sink";

async function requestCode(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/");
  await page.getByLabel("Email address or username", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Send email code", exact: true }).click();
  await expect(page.getByLabel("Email code", { exact: true })).toBeVisible();
  return page;
}

async function nameOperator(page: Page) {
  await page.getByLabel("Other people too", { exact: true }).check();
  const operator = page.getByRole("group", { name: "Operator", exact: true });
  await operator.getByLabel("Name or company", { exact: true }).fill("Example Household");
  await operator
    .getByLabel("Postal address", { exact: true })
    .fill("Example Street 1, 12345 Example");
  await operator.getByLabel("Email address", { exact: true }).fill("operator@example.test");
  for (const name of ["Terms", "Privacy Policy"]) {
    const document = operator.getByRole("group", { name, exact: true });
    await document.getByLabel("Link", { exact: true }).check();
    await document.getByRole("textbox", { name, exact: true }).fill("https://example.test/legal");
  }
}

async function chooseRegistration(page: Page, option: string) {
  await page.getByLabel(option, { exact: true }).check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByLabel(option, { exact: true })).toBeChecked();
}

test("sign-in settings deliver email and decide who can sign up", async ({ page, browser }) => {
  const smtp = await startSmtpSink();
  try {
    await signInAsAdmin(page);
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Sign-in");
    await expect(
      page.getByRole("heading", { name: "Sign-in", exact: true, level: 2 }),
    ).toBeVisible();
    await page.getByLabel("Mail server", { exact: true }).fill("127.0.0.1");
    await page.getByLabel("Port", { exact: true }).fill(String(smtp.port));
    await page.getByLabel("Sender address", { exact: true }).fill("foxytail@example.test");
    await page.getByRole("button", { name: "Send test email", exact: true }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Test email sent to your address." }),
    ).toBeVisible();
    expect(smtp.to(adminEmail)).toHaveLength(1);

    await nameOperator(page);
    await chooseRegistration(page, "Anyone can create an account");
    await expect(page.getByLabel("Email code", { exact: true })).toBeChecked();
    const newcomer = await requestCode(browser, "newcomer@example.test");
    const code = smtp.to("newcomer@example.test")[0]?.data.match(/^Subject: (\d{6}) /m)?.[1];
    expect(code).toBeTruthy();
    await newcomer.getByLabel("Email code", { exact: true }).fill(code!);
    await newcomer.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(newcomer.getByRole("navigation", { name: "Main", exact: true })).toBeVisible();
    await newcomer.context().close();

    await chooseRegistration(page, "Invited people only");
    const stranger = await requestCode(browser, "stranger@example.test");
    expect(smtp.to("stranger@example.test")).toHaveLength(0);
    await stranger.context().close();

    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.getByLabel("Email code", { exact: true })).toHaveCount(0);
  } finally {
    await smtp.close();
  }
});
