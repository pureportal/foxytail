import { test, expect } from "@playwright/test";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { enterCredentials } from "./fixtures";

test("the consent form posts from Foxytail's origin and returns to the app", async ({
  page,
  request,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  const app = createServer((_, response) => response.end("Connected"));
  await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
  const callback = `http://127.0.0.1:${(app.address() as AddressInfo).port}/callback`;
  try {
    const registered = await request.post("/oauth/register", {
      data: {
        client_name: "Consent Agent",
        application_type: "native",
        redirect_uris: [callback],
        token_endpoint_auth_method: "none",
      },
    });
    expect(registered.status()).toBe(201);
    const { client_id: clientId } = await registered.json();
    const verifier = randomBytes(32).toString("base64url");
    const authorize = new URL("/oauth/authorize", origin);
    authorize.search = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: callback,
      state: "consent",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      resource: `${origin}/mcp`,
      scope: "mcp:read mcp:write",
    }).toString();
    await page.goto(authorize.href);
    await enterCredentials(page);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Allow Consent Agent?", exact: true }),
    ).toBeVisible();
    const submitted = page.waitForRequest(
      (sent) => sent.method() === "POST" && new URL(sent.url()).pathname === "/oauth/consent",
    );
    const returned = page.waitForURL(`${callback}?**`);
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    expect(await (await submitted).headerValue("origin")).toBe(origin);
    await returned;
    const result = new URL(page.url()).searchParams;
    expect(result.get("state")).toBe("consent");
    const token = await request.post("/oauth/token", {
      form: {
        grant_type: "authorization_code",
        client_id: clientId,
        redirect_uri: callback,
        code: result.get("code")!,
        code_verifier: verifier,
      },
    });
    expect(token.status()).toBe(200);
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});
