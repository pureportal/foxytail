import { test, expect, openScreen } from "./fixtures";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";

test("storage balancing shows disks, saves its schedule and rejects stale edits", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  const headers = { "X-CSRF-Token": identity.csrf };
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid schema");
  const first = path.resolve("data", schema, "balance-one");
  const second = path.resolve("data", schema, "balance-two");
  await mkdir(path.join(first, "Balanced Film (2020)"), { recursive: true });
  await mkdir(second, { recursive: true });
  await copyFile(
    path.resolve("data", schema, "movies", "Synthetic Movie.mp4"),
    path.join(first, "Balanced Film (2020)", "Balanced Film (2020).mp4"),
  );
  const created = await page.request.post("/api/v1/libraries", {
    headers,
    data: {
      name: "Balanced films",
      folders: [
        { kind: "movie", path: first },
        { kind: "movie", path: second },
      ],
    },
  });
  expect(created.status()).toBe(200);

  await openScreen(page, "Settings");
  await page.getByRole("tab", { name: "Storage", exact: true }).click();
  const panel = page.getByRole("tabpanel", { name: "Storage", exact: true });
  const disk = panel
    .locator(".storage-disk")
    .filter({ has: page.getByText(first, { exact: true }) });
  await expect(disk).toHaveCount(1);
  await expect(disk.getByText(second, { exact: true })).toBeVisible();
  await expect(disk.getByRole("meter")).toBeVisible();
  await expect(
    panel.getByText("Add a folder on another disk to a library to balance it."),
  ).toBeVisible();
  await expect(panel.getByRole("button", { name: "Run now", exact: true })).toBeDisabled();

  const form = panel.getByRole("form", { name: "Balancing", exact: true });
  await expect(form.getByLabel("Start")).toHaveCount(0);
  await form.getByLabel("Automatic balancing").check();
  await form.getByRole("radio", { name: "Same free space", exact: true }).check();
  await form.getByLabel("Allowed difference (GiB)").fill("50");
  await form.getByLabel("Limit per run (GiB)").fill("500");
  await form.getByRole("checkbox", { name: "Sun", exact: true }).uncheck();
  await form.getByLabel("Start").fill("03:30");
  await form.getByLabel("Duration (hours)").fill("2");
  const saving = () =>
    page.waitForResponse(
      (reply) =>
        reply.url().endsWith("/api/v1/storage-balance") && reply.request().method() === "PUT",
    );
  let saved = saving();
  await form.getByRole("button", { name: "Save balancing", exact: true }).click();
  expect((await saved).status()).toBe(200);
  await expect(form.getByRole("status")).toHaveText("Saved");
  await expect(panel.getByText(/^Next run /)).toBeVisible();
  const settings = (await (await page.request.get("/api/v1/storage-balance")).json()).settings;
  expect(settings).toMatchObject({
    enabled: true,
    strategy: "free_space",
    tolerance_gib: 50,
    run_limit_gib: 500,
    days: [1, 2, 3, 4, 5, 6],
    start_minute: 210,
    duration_minutes: 120,
  });

  await page.reload();
  await page.getByRole("tab", { name: "Storage", exact: true }).click();
  await expect(form.getByLabel("Start")).toHaveValue("03:30");
  await expect(form.getByRole("radio", { name: "Same free space" })).toBeChecked();
  await expect(panel.getByText("Nothing to move.", { exact: true })).toBeVisible();

  const changed = await page.request.put("/api/v1/storage-balance", {
    headers,
    data: { ...settings, duration_minutes: 180 },
  });
  expect(changed.status()).toBe(200);
  await form.getByLabel("Automatic balancing").uncheck();
  saved = saving();
  await form.getByRole("button", { name: "Save balancing", exact: true }).click();
  expect((await saved).status()).toBe(409);
  await expect(
    page.getByText("Balancing settings changed. Reload them before saving."),
  ).toBeVisible();
  await form.getByRole("button", { name: "Discard changes", exact: true }).click();

  await page.reload();
  await page.getByRole("tab", { name: "Storage", exact: true }).click();
  await expect(form.getByLabel("Duration (hours)")).toHaveValue("3");
  await form.getByLabel("Automatic balancing").uncheck();
  saved = saving();
  await form.getByRole("button", { name: "Save balancing", exact: true }).click();
  expect((await saved).status()).toBe(200);
  await expect(panel.getByText(/^Next run /)).toHaveCount(0);
  await expect(form.getByLabel("Start")).toHaveCount(0);
});
