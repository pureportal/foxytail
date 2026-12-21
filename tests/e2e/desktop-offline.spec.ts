import { test, expect, openScreen, changeServer, type Page, enterCredentials } from "./fixtures";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { Identity, Library } from "../../packages/contracts/src/index";
import { renderer } from "./support/device-renderer";
import { sectionFolder } from "../support/library-sections";

test.use({ viewport: { width: 1280, height: 860 } });

const pin = "654321";

async function administrator(page: Page) {
  await page.goto("/");
  await enterCredentials(page);
  const signedIn = page.waitForResponse(
    (response) =>
      response.url().endsWith("/auth/password/sign-in") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await signedIn).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = (await (await page.request.get("/api/v1/me")).json()) as Identity;
  const pinSaved = await page.request.put("/api/v1/settings/protected-pin", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { pin },
  });
  expect(pinSaved.status()).toBe(200);
  return identity;
}

async function movieLibrary(page: Page, identity: Identity) {
  const headers = { "X-CSRF-Token": identity.csrf };
  const libraries: Library[] = (
    await (await page.request.get("/api/v1/libraries?limit=100")).json()
  ).items;
  let library = libraries.find((candidate) => candidate.name === "Offline movies");
  if (!library) {
    const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
    const root = path.join(data, "offline-movies");
    const movies = sectionFolder(root, "movie");
    await mkdir(movies, { recursive: true });
    await copyFile(
      path.join(data, "movies", "Synthetic Movie.mp4"),
      path.join(movies, "Synthetic Movie.mp4"),
    );
    const created = await page.request.post("/api/v1/libraries", {
      headers,
      data: { name: "Offline movies", roots: [{ folder: root }] },
    });
    expect(created.ok()).toBeTruthy();
    library = (await created.json()) as Library;
  }
  await expect
    .poll(
      async () =>
        (
          await (await page.request.get(`/api/v1/items?libraryId=${library!.id}`)).json()
        ).items.some((item: { title: string }) => item.title.startsWith("Synthetic Movie")),
      { timeout: 30000 },
    )
    .toBe(true);
}

async function offlineShell(client: Page) {
  await client.addInitScript(() => {
    type Entry = Record<string, unknown> & { item_id: string; state: string; media?: string };
    const shell = window as unknown as {
      __TAURI_INTERNALS__: Record<string, unknown> & {
        invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
      __TAURI_EVENT_PLUGIN_INTERNALS__: unknown;
      testOffline: { entries: Entry[] };
    };
    const native = shell.__TAURI_INTERNALS__.invoke;
    const callbacks = new Map<number, (event: unknown) => void>();
    const handlers = new Set<number>();
    const state = { entries: [] as Entry[], settings: null as unknown };
    let nextCallback = 1;
    const emit = () =>
      handlers.forEach((id) =>
        callbacks.get(id)?.({ event: "offline://changed", id, payload: null }),
      );
    const save = (owner: string, download: Record<string, unknown>) => {
      const existing = state.entries.find((entry) => entry.item_id === download.itemId);
      const entry: Entry = {
        item_id: download.itemId as string,
        download_id: download.id,
        owner,
        file_id: download.fileId,
        source_fingerprint: download.sourceFingerprint,
        delivery: download.delivery,
        state: download.state === "ready" ? "downloading" : (download.state as string),
        received: 0,
        size: download.size ?? null,
        preparation: download.progress ?? null,
        error: null,
        outdated: false,
        reported: false,
        added_at: new Date().toISOString(),
        metadata: download.metadata,
        progress: existing?.progress ?? null,
        artwork: null,
      };
      state.entries = [...state.entries.filter((other) => other !== existing), entry];
      emit();
      if (download.state !== "ready") return;
      void fetch(download.mediaUrl as string)
        .then((response) => response.blob())
        .then((blob) => {
          Object.assign(entry, {
            state: "ready",
            received: blob.size,
            size: blob.size,
            media: URL.createObjectURL(blob),
          });
          emit();
        });
    };
    shell.testOffline = state;
    shell.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
    Object.assign(shell.__TAURI_INTERNALS__, {
      transformCallback: (callback: (event: unknown) => void) => {
        const id = nextCallback++;
        callbacks.set(id, callback);
        return id;
      },
      convertFileSrc: (value: string) => value,
      invoke: async (command: string, args: Record<string, unknown> = {}) => {
        switch (command) {
          case "offline_entries":
            return state.entries.map((entry) => ({ ...entry }));
          case "offline_settings":
            return state.settings;
          case "offline_update_settings":
            state.settings = args.settings;
            emit();
            return null;
          case "offline_storage":
            return {
              used: state.entries.reduce((sum, entry) => sum + Number(entry.received), 0),
              free: 50_000_000_000,
            };
          case "offline_save":
            save(args.owner as string, args.download as Record<string, unknown>);
            return null;
          case "offline_remove":
            state.entries = state.entries.filter(
              (entry) => !(args.itemIds as string[]).includes(entry.item_id),
            );
            emit();
            return null;
          case "offline_update": {
            const entry = state.entries.find((candidate) => candidate.item_id === args.itemId);
            if (entry) Object.assign(entry, args.change);
            emit();
            return null;
          }
          case "offline_source": {
            const entry = state.entries.find((candidate) => candidate.item_id === args.itemId)!;
            return { media: entry.media, kind: "file", subtitles: [], artwork: null };
          }
          case "plugin:event|listen":
            handlers.add(args.handler as number);
            return args.handler;
          case "plugin:event|unlisten":
            return null;
        }
        return native(command, args);
      },
    });
  });
}

test("desktop downloads a movie, manages it and plays it while the server is unreachable", async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  test.setTimeout(240_000);
  const identity = await administrator(page);
  await movieLibrary(page, identity);
  const connection = await renderer(
    browser,
    playwright,
    baseURL!,
    page,
    async () => undefined,
    undefined,
    offlineShell,
  );
  const client = connection.client;
  try {
    const approved = await page.request.post("/api/v1/device-pairings/approve", {
      headers: { "X-CSRF-Token": identity.csrf },
      data: { userCode: connection.challenge().userCode },
    });
    expect(approved.ok()).toBeTruthy();
    await openScreen(client, "Movies");
    await client
      .getByRole("button", { name: /^Synthetic Movie/ })
      .first()
      .click();
    const download = client.getByRole("button", { name: /^Download: Synthetic Movie/ });
    await download.click();
    await expect(client.getByRole("button", { name: /^Downloaded: Synthetic Movie/ })).toBeVisible({
      timeout: 30000,
    });

    await client.getByRole("button", { name: /^Downloaded: Synthetic Movie/ }).click();
    await expect(client.getByRole("heading", { name: "Offline", exact: true })).toBeVisible();
    const offline = client.locator(".offline-page");
    await expect(offline.getByText("Synthetic Movie", { exact: true })).toBeVisible();
    await expect(offline.locator(".offline-entry-status")).toHaveText(/MB$/);
    await offline.getByRole("button", { name: "Play Synthetic Movie", exact: true }).click();
    const player = client.getByRole("main", { name: "Video player" });
    await expect(player).toBeVisible();
    await expect
      .poll(
        () => player.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime),
        {
          timeout: 20000,
        },
      )
      .toBeGreaterThan(1);
    await player.getByRole("button", { name: "Close player" }).click();
    await expect(player).toHaveCount(0);
    await expect
      .poll(() =>
        client.evaluate(
          () =>
            (
              window as unknown as {
                testOffline: { entries: { progress: { position: number } | null }[] };
              }
            ).testOffline.entries[0]?.progress?.position ?? 0,
        ),
      )
      .toBeGreaterThan(0);

    await openScreen(client, "Settings");
    const approval = client.getByRole("button", { name: "Continue", exact: true });
    const settings = client
      .getByRole("tab", { name: "Account", exact: true })
      .or(client.getByRole("button", { name: "All settings", exact: true }));
    await expect(approval.or(settings).first()).toBeVisible();
    if (await approval.isVisible()) {
      await client.getByLabel("PIN", { exact: true }).fill(pin);
      await approval.click();
    }
    await changeServer(client);
    await client.route(`${connection.origin}/**`, (route) => route.abort("internetdisconnected"));
    await client.getByRole("button", { name: "Play offline", exact: true }).click();
    const standalone = client.locator(".offline-standalone");
    await expect(standalone.getByRole("heading", { name: "Offline", exact: true })).toBeVisible();
    await standalone.getByRole("button", { name: "Play Synthetic Movie", exact: true }).click();
    await expect
      .poll(
        () =>
          client
            .getByRole("main", { name: "Video player" })
            .locator("video")
            .evaluate((video: HTMLVideoElement) => video.currentTime),
        { timeout: 20000 },
      )
      .toBeGreaterThan(0);
    await client.keyboard.press("Escape");
    await standalone.getByRole("button", { name: "Delete Synthetic Movie", exact: true }).click();
    await expect(standalone.getByRole("heading", { name: "No downloads" })).toBeVisible();
  } finally {
    await connection.close();
  }
});
