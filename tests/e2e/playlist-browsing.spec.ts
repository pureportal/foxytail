import { test, expect, type Page, openScreen } from "./fixtures";
import type { Identity, PlaylistPage } from "@foxytail/contracts";
import pg from "pg";

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  return (await (await page.request.get("/api/v1/auth/me")).json()) as Identity;
}

async function withPlaylists(identity: Identity, count: number, work: () => Promise<void>) {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid playlist fixture schema");
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await db.connect();
  let ids: string[] = [];
  try {
    const rows = await db.query<{ id: string }>(
      `INSERT INTO "${schema}".playlists(id,profile_id,name) SELECT gen_random_uuid(),$1,'Browse '||lpad(n::text,4,'0') FROM generate_series(0,$2::integer-1) n RETURNING id`,
      [identity.profile_id, count],
    );
    ids = rows.rows.map((row) => row.id);
    const literal = await db.query<{ id: string }>(
      `INSERT INTO "${schema}".playlists(id,profile_id,name) VALUES(gen_random_uuid(),$1,$2) RETURNING id`,
      [identity.profile_id, "Literal %_\\ α"],
    );
    ids.push(literal.rows[0].id);
    await work();
  } finally {
    try {
      if (ids.length)
        await db.query(`DELETE FROM "${schema}".playlists WHERE id=ANY($1::uuid[])`, [ids]);
    } finally {
      await db.end();
    }
  }
}

test("playlist browsing bounds options, preserves selection and searches literal names on mobile", async ({
  page,
}) => {
  const identity = await signIn(page);
  await withPlaylists(identity, 1001, async () => {
    await openScreen(page, "Music");
    await page
      .getByRole("navigation", { name: "Music views", exact: true })
      .getByRole("button", { name: "Playlists", exact: true })
      .click();
    const panel = page.getByRole("region", { name: "Playlists", exact: true });
    const search = panel.getByLabel("Playlist search", { exact: true });
    const entries = panel.locator(".playlist-list").getByRole("button");
    await expect(search).toBeVisible();
    await search.fill("Browse");
    await panel.getByRole("button", { name: "Search playlists", exact: true }).click();
    await expect(entries).toHaveCount(50);
    await panel.getByRole("button", { name: "Browse 0000", exact: true }).click();
    await expect(panel.getByRole("heading", { name: "Browse 0000", exact: true })).toBeVisible();
    await panel.getByRole("button", { name: "Next playlists", exact: true }).click();
    await expect(
      panel.getByRole("button", { name: "Previous playlists", exact: true }),
    ).toBeEnabled();
    await expect(panel.getByRole("heading", { name: "Browse 0000", exact: true })).toBeVisible();
    await panel.getByRole("button", { name: "Back to playlists", exact: true }).click();
    await expect(panel.getByRole("button", { name: "Browse 0050", exact: true })).toBeVisible();
    await expect(entries).toHaveCount(50);
    await panel.getByRole("button", { name: "Previous playlists", exact: true }).click();
    await expect(entries).toHaveCount(50);
    await expect(panel.getByRole("button", { name: "Browse 0050", exact: true })).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await search.fill("%_\\");
    await panel.getByRole("button", { name: "Search playlists", exact: true }).click();
    await expect(entries).toHaveCount(1);
    await expect(panel.getByRole("button", { name: "Literal %_\\ α", exact: true })).toHaveCount(1);
    await expect(panel.getByRole("button", { name: "Next playlists", exact: true })).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: "test-results/playlist-browsing-mobile.png", fullPage: true });
    await search.fill("No matching playlist");
    await panel.getByRole("button", { name: "Search playlists", exact: true }).click();
    await expect(panel.getByRole("status")).toHaveText("No playlists");
    await expect(entries).toHaveCount(0);
    await panel.getByRole("button", { name: "Create playlist", exact: true }).click();
    const form = page.getByRole("form", { name: "Create playlist", exact: true });
    await form.getByLabel("Playlist name", { exact: true }).fill("Created outside the filter");
    const saved = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/music/playlists" &&
        response.request().method() === "POST",
    );
    await form.getByRole("button", { name: "Create playlist", exact: true }).click();
    const createdId = ((await (await saved).json()) as { id: string }).id;
    await expect(
      panel.getByRole("heading", { name: "Created outside the filter", exact: true }),
    ).toBeVisible();
    try {
      expect(
        (await (await page.request.get(`/api/v1/music/playlists/${createdId}`)).json()).kind,
      ).toBe("manual");
    } finally {
      expect(
        (
          await page.request.delete(`/api/v1/music/playlists/${createdId}?revision=1`, {
            headers: { "X-CSRF-Token": identity.csrf },
          })
        ).status(),
      ).toBe(204);
    }
  });
});

test("a delayed playlist page cannot restore names after a profile switch", async ({ page }) => {
  const identity = await signIn(page);
  await withPlaylists(identity, 101, async () => {
    const created = await page.request.post("/api/v1/profiles", {
      headers: { "X-CSRF-Token": identity.csrf },
      data: { name: "Playlist browsing child", adult: false },
    });
    expect(created.status()).toBe(200);
    const child: { id: string } = await created.json();
    await openScreen(page, "Music");
    await page
      .getByRole("navigation", { name: "Music views", exact: true })
      .getByRole("button", { name: "Playlists", exact: true })
      .click();
    const panel = page.getByRole("region", { name: "Playlists", exact: true });
    await expect(panel.getByRole("button", { name: "Next playlists", exact: true })).toBeEnabled();
    let release!: () => void;
    let received!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pending = new Promise<void>((resolve) => {
      received = resolve;
    });
    await page.route("**/api/v1/music/playlists?**", async (route) => {
      if (!new URL(route.request().url()).searchParams.has("cursor")) return route.continue();
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      const value: PlaylistPage = await response.json();
      expect(value.items).toHaveLength(50);
      received();
      await held;
      await route.fulfill({ response });
    });
    try {
      await panel.getByRole("button", { name: "Next playlists", exact: true }).click();
      await pending;
      await openScreen(page, "Settings");
      const chooser = page
        .locator("section")
        .filter({ has: page.getByRole("heading", { name: "Profiles", exact: true }) })
        .getByRole("combobox", { name: "Profile", exact: true });
      await chooser.selectOption(child.id);
      await expect(chooser).toHaveValue(child.id);
      expect(
        ((await (await page.request.get("/api/v1/auth/me")).json()) as Identity).profile_id,
      ).toBe(child.id);
    } finally {
      release();
      await page.unrouteAll({ behavior: "wait" });
    }
    await openScreen(page, "Music");
    await page
      .getByRole("navigation", { name: "Music views", exact: true })
      .getByRole("button", { name: "Playlists", exact: true })
      .click();
    await expect(
      panel.getByRole("heading", { name: "No playlists yet", exact: true }),
    ).toBeVisible();
    await expect(panel.locator(".playlist-list").getByRole("button")).toHaveCount(0);
    await expect(panel.getByLabel("Playlist search", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
});
