import { test, expect, openScreen, openSettingsPage } from "./fixtures";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

test("native downloader settings and submission access work on desktop and mobile", async ({
  page,
}) => {
  const key = randomUUID().replaceAll("-", "");
  let saved: Record<string, unknown> | undefined;
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const fields = new URLSearchParams(body);
    const mode = fields.get("mode");
    let result: unknown = { status: true };
    if (mode === "version") result = { version: "0.7.0", implementation: "foxytail" };
    if (mode === "get_cats") result = { categories: ["*"] };
    if (mode === "foxytail_keys") result = { submission_key: key };
    if (mode === "foxytail_settings") {
      if (fields.get("name") === "save") saved = JSON.parse(fields.get("settings")!);
      else
        result = {
          host: "news.example.test",
          port: 563,
          username: "fixture",
          has_password: true,
          connections: 8,
          tls: true,
          indexer_hosts: ["indexer.example.test"],
          editable: true,
          vpn_required: true,
          vpn_connected: false,
        };
    }
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(result));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  let integrationId: string | undefined;
  let headers: Record<string, string> = {};
  try {
    await page.goto("/");
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    headers = { "X-CSRF-Token": (await (await page.request.get("/api/v1/auth/me")).json()).csrf };
    const created = await page.request.post("/api/v1/integrations", {
      headers,
      data: {
        kind: "foxytail",
        name: "Native verification",
        base_url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        secret: key,
        options: {},
      },
    });
    expect(created.status()).toBe(200);
    integrationId = (await created.json()).id;
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Downloaders");
    const card = page
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: "Native verification", exact: true }) });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await card.getByRole("button", { name: "Usenet server", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Usenet server", exact: true });
      await expect(dialog.getByLabel("Hostname", { exact: true })).toHaveValue("news.example.test");
      await expect(dialog.getByText("Disconnected", { exact: true })).toBeVisible();
      await expect(dialog.getByLabel("Password", { exact: true })).toHaveValue("");
      await dialog.getByLabel("Connections", { exact: true }).fill("12");
      expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
      await dialog
        .getByRole("button", { name: "Save and restart downloader", exact: true })
        .click();
      await expect(dialog).toHaveCount(0);
      expect(saved?.connections).toBe(12);
      expect(saved?.password).toBeNull();
      await card.getByRole("button", { name: "Indexer access", exact: true }).click();
      const access = page.getByRole("dialog", { name: "Indexer access", exact: true });
      await expect(access.getByLabel("Submission key", { exact: true })).toHaveAttribute(
        "type",
        "password",
      );
      await expect(access.getByLabel("Address", { exact: true })).toHaveValue(
        new RegExp(`/sabnzbd/${integrationId}$`),
      );
      await access.getByRole("button", { name: "Show key", exact: true }).click();
      await expect(access.getByLabel("Submission key", { exact: true })).toHaveValue(key);
      await access.getByRole("button", { name: "Close", exact: true }).click();
    }
  } finally {
    if (integrationId)
      await page.request.delete(`/api/v1/integrations/${integrationId}`, { headers });
    server.close();
  }
});
