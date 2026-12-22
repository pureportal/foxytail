import { expect, signInAsAdmin, test } from "./fixtures";

const PROTOCOL = "2026-07-28";

test("a connected access token shows its details and its recorded tool calls", async ({ page }) => {
  await signInAsAdmin(page);
  await page.goto("/settings/access-tokens");
  await page.getByLabel("Name", { exact: true }).fill("Library sync");
  const created = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === "/api/v1/access-tokens",
  );
  await page.getByRole("button", { name: "Create token", exact: true }).click();
  const { token } = (await (await created).json()) as { token: string };
  await page.getByRole("button", { name: "Done", exact: true }).click();

  const called = await page.request.post("/mcp", {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": PROTOCOL,
      "MCP-Method": "tools/call",
      "MCP-Name": "list_requests",
    },
    data: {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "list_requests",
        arguments: {},
        _meta: {
          "io.modelcontextprotocol/protocolVersion": PROTOCOL,
          "io.modelcontextprotocol/clientInfo": { name: "connected-apps-e2e", version: "1.0.0" },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    },
  });
  expect(called.status(), await called.text()).toBe(200);

  await page.goto("/settings/connected-apps");
  const app = page.getByRole("listitem").filter({ hasText: "Library sync" });
  await expect(app.getByText("Access token", { exact: true })).toBeVisible();
  await expect(
    app.getByText(/^Connected .+ · Last active .+ · 1 tool call in the last 30 days$/),
  ).toBeVisible();
  await expect(app.getByRole("button", { name: "Disconnect", exact: true })).toBeVisible();

  await app.getByRole("button", { name: "Activity", exact: true }).click();
  const call = app.getByRole("listitem").filter({ hasText: "list_requests" });
  await expect(call.getByText(/^Read · /)).toBeVisible();
});
