import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { withLiveSession } from "./session.mjs";

await withLiveSession(async ({ db, api, request, token, origin, session }) => {
  const route = "/api/v1/settings/playback-cache";
  const original = await api(route);
  const existed = original.policy.revision > 0;
  let revision = original.policy.revision;
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL ?? "msedge",
    headless: true,
  });
  try {
    assert.equal((await fetch(origin + route)).status, 401);
    await db.query("UPDATE sessions SET administration=false WHERE id=$1", [session]);
    assert.equal((await request(route)).status, 403);
    await db.query("UPDATE sessions SET administration=true WHERE id=$1", [session]);
    assert.equal((await request(route, { ...original.policy, max_bytes: 0 }, "PUT")).status, 400);
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await context.addCookies([
      {
        name: "media_session",
        value: token,
        domain: "127.0.0.1",
        path: "/",
        httpOnly: true,
        sameSite: "Strict",
      },
    ]);
    const page = await context.newPage();
    await page.goto(process.env.LIVE_WEB_ORIGIN ?? "http://127.0.0.1:43991/");
    await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("switch", { name: "Advanced settings", exact: true }).check();
    await page.getByRole("tab", { name: "Server", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Playback cache", exact: true })).toBeVisible();
    const nextHours = original.policy.retention_seconds === 172800 ? 24 : 48;
    await page.getByLabel("Retention (hours)", { exact: true }).fill(String(nextHours));
    const saved = page.waitForResponse(
      (response) => response.url().endsWith(route) && response.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "Save cache settings", exact: true }).click();
    assert.equal((await saved).status(), 200);
    const current = await api(route);
    revision = current.policy.revision;
    assert.equal(current.policy.retention_seconds, nextHours * 3600);
    assert.equal((await request(route, original.policy, "PUT")).status, 409);
    await expect(
      page.getByRole("button", { name: "Save cache settings", exact: true }),
    ).toBeDisabled();
    await page.screenshot({
      path: "test-results/real-playback/cache-settings.png",
      fullPage: true,
    });
    console.log(
      JSON.stringify({
        cacheSettings: "saved through UI and read back",
        unauthorized: 401,
        nonAdmin: 403,
        invalid: 400,
        stale: 409,
        usage: current.used_bytes,
        reserved: current.reserved_bytes,
      }),
    );
  } finally {
    await browser.close();
    const current = await api(route);
    if (current.policy.revision === revision && revision !== original.policy.revision) {
      if (existed) await api(route, { ...original.policy, revision }, "PUT");
      else await db.query("DELETE FROM playback_cache_policy WHERE id AND revision=$1", [revision]);
    }
  }
});
