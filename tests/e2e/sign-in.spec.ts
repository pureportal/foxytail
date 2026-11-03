import pg from "pg";
import { test, expect } from "./fixtures";

for (const correctPassword of [true, false]) {
  test(`pending sign-in refuses duplicate submission and ${correctPassword ? "opens the library" : "allows a retry after rejection"}`, async ({
    page,
  }) => {
    const schema = process.env.MEDIA_DB_SCHEMA!;
    if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid sign-in test schema");
    const database = new pg.Client({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT),
      database: process.env.DB_NAME,
      user: process.env.DB_USERNAME,
      password: process.env.DB_PASSWORD,
    });
    await database.connect();
    let release!: () => void;
    let received!: (status: number) => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const responseReady = new Promise<number>((resolve) => {
      received = resolve;
    });
    let requests = 0;
    const sessionCount = async () =>
      Number(
        (
          await database.query(
            `SELECT count(*) FROM "${schema}".sessions s JOIN "${schema}".accounts a ON a.id=s.account_id WHERE a.username='e2e-admin'`,
          )
        ).rows[0].count,
      );
    try {
      const before = await sessionCount();
      await page.route("**/api/v1/auth/login", async (route) => {
        requests++;
        if (requests > 1) {
          await route.continue();
          return;
        }
        const response = await route.fetch();
        received(response.status());
        await held;
        await route.fulfill({ response });
      });
      await page.goto("/");
      const username = page.getByLabel("Username", { exact: true });
      const password = page.getByLabel("Password", { exact: true });
      const submit = page.getByRole("button", { name: "Sign in", exact: true });
      await username.fill("e2e-admin");
      await password.fill(
        correctPassword ? process.env.E2E_ADMIN_PASSWORD! : "incorrect-test-password",
      );
      await submit.click();
      expect(await responseReady).toBe(correctPassword ? 200 : 401);
      await expect(submit).toBeDisabled();
      await expect(username).toBeDisabled();
      await expect(password).toBeDisabled();
      await page.locator("form").evaluate((form: HTMLFormElement) => {
        form.requestSubmit();
        form.requestSubmit();
      });
      release();
      if (!correctPassword) {
        await expect(page.getByRole("alert")).toContainText("Username or password is incorrect");
        await expect(submit).toBeEnabled();
        await expect(username).toBeEnabled();
        await expect(password).toBeEnabled();
        expect(requests).toBe(1);
        await password.fill(process.env.E2E_ADMIN_PASSWORD!);
        const retried = page.waitForResponse((response) => response.url().endsWith("/auth/login"));
        await submit.click();
        expect((await retried).status()).toBe(200);
      }
      await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
      expect(requests).toBe(correctPassword ? 1 : 2);
      expect(await sessionCount()).toBe(before + 1);
      const identity = await page.request.get("/api/v1/auth/me");
      expect(identity.status()).toBe(200);
      expect((await identity.json()).username).toBe("e2e-admin");
    } finally {
      release();
      await page.unrouteAll({ behavior: "wait" });
      await database.end();
    }
  });
}
