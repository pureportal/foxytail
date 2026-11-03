import { test, expect } from "./fixtures";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { automaticDownloadFixture } from "../fixtures/automatic-download";

if (process.env.CI && (!process.env.SAB_TEST_URL || !process.env.SAB_TEST_API_KEY))
  throw Error("CI requires an isolated real SABnzbd service");

test("automatic selection dispatches once to real SABnzbd and disabling preserves the accepted job", async ({
  page,
}) => {
  test.skip(
    !process.env.SAB_TEST_URL || !process.env.SAB_TEST_API_KEY,
    "Requires an isolated SABnzbd test service",
  );
  const service = new URL("api", process.env.SAB_TEST_URL!.replace(/\/$/, "") + "/");
  const sab = async (fields: Record<string, string>) => {
    const response = await fetch(service, {
      method: "POST",
      body: new URLSearchParams({
        apikey: process.env.SAB_TEST_API_KEY!,
        output: "json",
        ...fields,
      }),
      signal: AbortSignal.timeout(15000),
    });
    expect(response.status).toBe(200);
    return response.json();
  };
  expect((await sab({ mode: "version" })).version).toBe("5.1.3");
  const queue = (await sab({ mode: "queue" })).queue;
  expect(queue.slots).toHaveLength(0);
  const paused = queue.paused === true;
  const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
  const incoming = path.join(data, `real-auto-incoming-${randomUUID()}`),
    root = path.join(data, `real-auto-library-${randomUUID()}`);
  await mkdir(incoming);
  await mkdir(root);
  const fixture = await automaticDownloadFixture(
    "Real automatic movie",
    incoming,
    path.join(data, "movies", "Synthetic Movie.mp4"),
  );
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  let nzo: string | undefined, indexer: string | undefined, downloader: string | undefined;
  try {
    await db.connect();
    await db.query(`SET search_path TO "${process.env.MEDIA_DB_SCHEMA!}",public`);
    expect((await sab({ mode: "pause" })).status).toBe(true);
    await page.goto("/");
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    const identity = await (await page.request.get("/api/v1/auth/me")).json();
    const headers = { "X-CSRF-Token": identity.csrf };
    const create = async (route: string, data: unknown) => {
      const response = await page.request.post(`/api/v1/${route}`, { headers, data });
      expect(response.status()).toBe(200);
      return response.json();
    };
    indexer = (
      await create("integrations", {
        kind: "newznab",
        name: "Real automatic indexer",
        base_url: fixture.indexer,
        secret: fixture.secret,
      })
    ).id;
    downloader = (
      await create("integrations", {
        kind: "sabnzbd",
        name: "Real automatic SABnzbd",
        base_url: process.env.SAB_TEST_URL,
        secret: process.env.SAB_TEST_API_KEY,
        options: { download_path: { remote_root: "/downloads", local_root: incoming } },
      })
    ).id;
    const library = (
      await create("libraries", {
        name: "Real automatic destination",
        managed: true,
        folders: [{ kind: "movie", path: root }],
      })
    ).id;
    const request = (
      await create("requests", { kind: "movie", title: `Real automatic movie ${randomUUID()}` })
    ).id;
    const source = {
      provider: "tmdb",
      reference: { entity: "movie", id: fixture.identity.tmdb, locale: "en-US" },
      fields: { title: "Real automatic movie" },
      external_ids: { "imdb:movie": { entity: "movie", id: fixture.identity.imdb } },
      fetched_at: new Date().toISOString(),
      attribution: "TMDB fixture",
    };
    await db.query("UPDATE requests SET source_metadata=$2 WHERE id=$1", [request, source]);
    const saved = await page.request.put(`/api/v1/requests/${request}/search-monitor`, {
      headers,
      data: {
        generation: null,
        indexer_id: indexer,
        policy: { format: "video1080p" },
        enabled: true,
        interval_seconds: 300,
        automatic: { downloader_id: downloader, library_id: library, category: "" },
      },
    });
    expect(saved.status()).toBe(200);
    const acquisition = async () =>
      (
        await db.query(
          "SELECT a.id,a.nzo_id,s.state FROM acquisitions a JOIN automatic_acquisitions s ON s.acquisition_id=a.id WHERE a.request_id=$1",
          [request],
        )
      ).rows[0];
    await expect
      .poll(
        async () => {
          const saved = await acquisition();
          nzo = saved?.nzo_id;
          return nzo;
        },
        { timeout: 20000 },
      )
      .toMatch(/^[A-Za-z0-9_-]+$/);
    const accepted = await acquisition();
    expect(accepted.state).toBe("dispatched");
    const active = (await sab({ mode: "queue" })).queue.slots;
    expect(active).toHaveLength(1);
    expect(active[0].nzo_id).toBe(nzo);
    expect(active[0].filename).toBe(`foxytail-${accepted.id}`);
    expect(
      (
        await page.request.delete(`/api/v1/requests/${request}/automatic-acquisition`, { headers })
      ).status(),
    ).toBe(204);
    expect(
      (await sab({ mode: "queue" })).queue.slots.map((slot: { nzo_id: string }) => slot.nzo_id),
    ).toEqual([nzo]);
    expect(
      (
        await db.query(
          "SELECT count(*)::integer AS count FROM automatic_acquisitions WHERE request_id=$1",
          [request],
        )
      ).rows[0].count,
    ).toBe(1);
    expect(fixture.stats()).toEqual({ searches: 1, grabs: 1, submissions: 0, errors: [] });
  } finally {
    try {
      if (nzo)
        expect(
          (await sab({ mode: "queue", name: "delete", value: nzo, del_files: "1" })).status,
        ).toBe(true);
      if (!paused) expect((await sab({ mode: "resume" })).status).toBe(true);
    } finally {
      try {
        for (const id of [indexer, downloader])
          if (id) await db.query("UPDATE integrations SET enabled=false WHERE id=$1", [id]);
      } finally {
        await db.end();
        await fixture.close();
      }
    }
  }
});
