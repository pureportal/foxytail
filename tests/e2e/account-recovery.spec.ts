import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { removeMusicCatalog } from "../fixtures/music-catalog";
import { test, expect, signOut } from "./fixtures";

test("local password recovery stops playback and permits sign-in with the new password", async ({
  page,
  baseURL,
}) => {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid recovery test schema");
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  const administrator = await (await page.request.get("/api/v1/auth/me")).json();
  const username = `recovery-${randomUUID()}`;
  const original = randomBytes(24).toString("hex");
  const replacement = randomBytes(24).toString("hex");
  const account = await page.request.post("/api/v1/accounts", {
    headers: { "X-CSRF-Token": administrator.csrf },
    data: { username, password: original, admin: true, adult: true },
  });
  expect(account.status()).toBe(200);
  await signOut(page);
  await page.getByLabel("Username", { exact: true }).fill(username);
  await page.getByLabel("Password", { exact: true }).fill(original);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  const root = path.resolve("data", schema, username);
  await mkdir(root);
  await copyFile(
    path.resolve("data", schema, "movies", "Synthetic Movie.mp4"),
    path.join(root, "Recovery.mp4"),
  );
  const libraryResponse = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: username, folders: [{ kind: "movie", path: root }] },
  });
  expect(libraryResponse.status()).toBe(200);
  const library = await libraryResponse.json();
  try {
    await expect
      .poll(
        async () => {
          const response = await page.request.get(`/api/v1/items?library_id=${library.id}`);
          return (await response.json()).items.length;
        },
        { timeout: 30000 },
      )
      .toBe(1);
    await page.getByLabel("Search", { exact: true }).fill("Recovery");
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    const item = page.locator("article").filter({
      has: page.getByRole("heading", { name: "Recovery", exact: true }),
    });
    const playback = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/playback/sessions" &&
        response.request().method() === "POST",
    );
    await item.getByRole("button", { name: "Play", exact: true }).click();
    const planned = await playback;
    expect(planned.status()).toBe(200);
    const session = await planned.json();
    const video = page.getByRole("main", { name: "Video player" }).locator("video");
    const playbackState = () =>
      video.evaluate((element: HTMLVideoElement) => ({
        playing: !element.paused && element.currentTime > 0,
        position: element.currentTime,
        duration: element.duration,
        paused: element.paused,
        readyState: element.readyState,
        networkState: element.networkState,
        error: element.error?.code ?? null,
      }));
    try {
      await expect.poll(playbackState).toMatchObject({ playing: true });
    } catch (error) {
      await test.info().attach("playback-state", {
        body: JSON.stringify(await playbackState()),
        contentType: "application/json",
      });
      throw error;
    }
    expect(
      (await page.request.get(session.media_url, { headers: { Range: "bytes=0-15" } })).status(),
    ).toBe(206);
    const environment: NodeJS.ProcessEnv = {
      ...process.env,
      MEDIA_DATA_ROOT: path.resolve("data", schema),
      MEDIA_PUBLIC_BASE_URL: baseURL!,
      MEDIA_ALLOW_LOCAL_HTTP: "true",
      MEDIA_AUTO_MIGRATE: "false",
      MEDIA_RECOVERY_PASSWORD: replacement,
    };
    delete environment.MEDIA_RECOVERY_PASSWORD_FILE;
    const output = await promisify(execFile)(
      path.resolve(
        "data",
        schema,
        process.platform === "win32" ? "media-server.exe" : "media-server",
      ),
      ["admin", "reset-password", "--username", username],
      { env: environment, windowsHide: true, timeout: 20000 },
    );
    expect(output.stdout.includes(replacement) || output.stderr.includes(replacement)).toBe(false);
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible({
      timeout: 25000,
    });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("audio,video")).toHaveCount(0);
    expect((await page.request.get(session.media_url)).status()).toBe(404);
    await page.getByLabel("Username", { exact: true }).fill(username);
    await page.getByLabel("Password", { exact: true }).fill(original);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Username or password is incorrect");
    await page.getByLabel("Password", { exact: true }).fill(replacement);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    const recovered = await (await page.request.get("/api/v1/auth/me")).json();
    expect(recovered.account_id).toBe(identity.account_id);
    expect(recovered.profile_id).toBe(identity.profile_id);
    expect(recovered.unlocked).toBe(false);
    expect(recovered.session_id).not.toBe(identity.session_id);
  } finally {
    await removeMusicCatalog(schema, library.id);
    const database = new pg.Client({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT),
      database: process.env.DB_NAME,
      user: process.env.DB_USERNAME,
      password: process.env.DB_PASSWORD,
    });
    await database.connect();
    try {
      await database.query(`DELETE FROM "${schema}".accounts WHERE username=$1`, [username]);
    } finally {
      await database.end();
    }
  }
});
