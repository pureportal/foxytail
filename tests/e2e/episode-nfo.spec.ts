import { test, expect, openDownloads, chooseLibrary } from "./fixtures";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { completedDownload } from "../fixtures/completed-download";

test("mixed season NFO review reinspects changed files and imports individual episode metadata", async ({
  page,
}, testInfo) => {
  test.setTimeout(240000);
  await page.setViewportSize({ width: 390, height: 844 });
  const id = randomUUID();
  const request = randomUUID();
  const title = `NFO review ${id}`;
  const service = await completedDownload(id);
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
  const incoming = path.join(data, `nfo-incoming-${id}`);
  const root = path.join(data, `nfo-library-${id}`);
  const folder = `foxytail-${id}`;
  const source = path.join(incoming, folder);
  await mkdir(source, { recursive: true });
  await mkdir(root);
  await copyFile(
    path.join(data, "movies", "Synthetic Movie.mp4"),
    path.join(source, "Combined.mp4"),
  );
  await writeFile(path.join(source, "tvshow.nfo"), `<tvshow><title>${title}</title></tvshow>`);
  for (const [season, number, name] of [
    [1, 12, "Last orbit"],
    [2, 1, "First sunrise"],
  ] as const)
    await writeFile(
      path.join(source, `Combined-S0${season}E${String(number).padStart(2, "0")}.nfo`),
      `<episodedetails><title>${name}</title><aired>2026-10-01</aired></episodedetails>`,
    );
  let integration: string | undefined;
  let connected = false;
  try {
    await page.goto("/");
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    const identity = await (await page.request.get("/api/v1/auth/me")).json();
    const headers = { "X-CSRF-Token": identity.csrf };
    const created = await page.request.post("/api/v1/libraries", {
      headers,
      data: { name: title, managed: true, folders: [{ kind: "series", path: root }] },
    });
    expect(created.status()).toBe(200);
    const library = (await created.json()).id;
    const createdIntegration = await page.request.post("/api/v1/integrations", {
      headers,
      data: {
        name: title,
        kind: "sabnzbd",
        base_url: service.url,
        secret: service.secret,
        options: { download_path: { remote_root: "/downloads", local_root: incoming } },
      },
    });
    expect(createdIntegration.status()).toBe(200);
    integration = (await createdIntegration.json()).id;
    await db.connect();
    connected = true;
    expect(process.env.MEDIA_DB_SCHEMA).toMatch(/^e2e_[a-f0-9]{16}$/);
    await db.query(`SET search_path TO "${process.env.MEDIA_DB_SCHEMA}"`);
    const snapshot = {
      provider: "tmdb",
      reference: { entity: "tv", id: "7002", locale: "en-US" },
      fields: { title },
      external_ids: { "tmdb:tv": { entity: "tv", id: "7002" } },
      fetched_at: new Date().toISOString(),
      attribution: "Fixture provider",
    };
    await db.query(
      "INSERT INTO requests(id,profile_id,kind,title,status,scope,source_metadata) VALUES($1,$2,'series',$3,'validating',$4,$5)",
      [request, identity.profile_id, title, { type: "title" }, snapshot],
    );
    await db.query("INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)", [
      request,
      identity.profile_id,
    ]);
    for (const [season, number] of [
      [1, 12],
      [2, 1],
    ])
      await db.query("INSERT INTO request_episodes(request_id,season,episode) VALUES($1,$2,$3)", [
        request,
        season,
        number,
      ]);
    await db.query(
      "INSERT INTO acquisitions(id,request_id,integration_id,library_id,fingerprint,nzo_id,status,source_directory) VALUES($1,$2,$3,$4,$5,$5,'validating',$6)",
      [id, request, integration, library, id, `/downloads/${folder}`],
    );
    const action = `/api/v1/integrations/${integration}/action`;
    expect(
      (
        await page.request.post(action, {
          headers,
          data: { action: "import", nzo_id: id, library_id: library },
        })
      ).status(),
    ).toBe(200);
    const status = async () =>
      (await (await page.request.get(`/api/v1/requests/${request}`)).json()).request.status;
    await expect.poll(status, { timeout: 60000 }).toBe("needs_attention");
    await openDownloads(page, integration!);
    await page.getByRole("button", { name: "History", exact: true }).click();
    const row = page
      .locator("li")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    await row.getByRole("button", { name: "Review import", exact: true }).click();
    const review = page.getByRole("dialog", { name: "Review import", exact: true });
    await expect(review.locator(".import-review-destination")).toContainText(title);
    await expect(
      review.getByRole("checkbox", { name: "Season 1, Episode 12", exact: true }),
    ).toBeChecked();
    await expect(
      review.getByRole("checkbox", { name: "Season 2, Episode 1", exact: true }),
    ).toBeChecked();
    await review.getByText("Metadata files", { exact: true }).click();
    await expect(review.getByText("Combined-S02E01.nfo", { exact: true })).toBeVisible();
    const reviewRoute = `/api/v1/integrations/${integration}/downloads/${id}/import-review`;
    const previous = await (await page.request.get(reviewRoute)).json();
    const changed = path.join(source, "Combined-S02E01.nfo");
    await writeFile(
      changed,
      (await readFile(changed, "utf8")).replace("First sunrise", "Reviewed sunrise"),
    );
    await review.locator("summary").filter({ hasText: "Reinspect files" }).click();
    const reinspected = page.waitForResponse(
      (response) => response.url().endsWith(action) && response.request().method() === "POST",
    );
    await review.getByRole("button", { name: "Reinspect files", exact: true }).click();
    expect((await reinspected).status()).toBe(200);
    await expect.poll(status, { timeout: 60000 }).toBe("needs_attention");
    const fresh = await (await page.request.get(reviewRoute)).json();
    expect(fresh.manifest_hash).not.toBe(previous.manifest_hash);
    expect(
      (
        await page.request.post(action, {
          headers,
          data: {
            action: "import",
            nzo_id: id,
            library_id: library,
            confirmation: {
              manifest_hash: previous.manifest_hash,
              identity_confirmed: true,
              files: [{ file_index: 0, members: previous.files[0].episode_members }],
            },
          },
        })
      ).status(),
    ).toBe(409);
    const confirmation = review.getByRole("checkbox", {
      name: "These files match the requested episodes",
      exact: true,
    });
    await expect(async () => {
      if (await review.count())
        await review
          .getByRole("button", { name: "Refresh import review", exact: true })
          .click({ timeout: 2000 });
      else
        await row
          .getByRole("button", { name: "Review import", exact: true })
          .click({ timeout: 2000 });
      await expect(confirmation).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20000 });
    await expect(confirmation).not.toBeChecked();
    await confirmation.check();
    await review.getByRole("checkbox", { name: "Season 2, Episode 1", exact: true }).uncheck();
    await expect(confirmation).not.toBeChecked();
    await review.getByRole("checkbox", { name: "Season 2, Episode 1", exact: true }).check();
    await expect
      .poll(() =>
        review.locator(".import-review").evaluate((node) => node.scrollWidth <= node.clientWidth),
      )
      .toBe(true);
    await review.screenshot({ path: testInfo.outputPath("mixed-season-review.png") });
    await expect(stat(path.join(root, folder, "Combined.mp4"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    await confirmation.check();
    await review.getByRole("button", { name: "Import files", exact: true }).click();
    await expect.poll(status, { timeout: 60000 }).toBe("available");
    const [imported] = await readdir(root);
    const names = await readdir(path.join(root, imported!));
    for (const [filename, suffix] of [
      ["Combined.mp4", ".mp4"],
      ["Combined-S01E12.nfo", "-S01E12.nfo"],
      ["Combined-S02E01.nfo", "-S02E01.nfo"],
      ["tvshow.nfo", "tvshow.nfo"],
    ] as const) {
      const name = names.find((candidate) => candidate.endsWith(suffix));
      expect(name, filename).toBeTruthy();
      expect(await readFile(path.join(root, imported!, name!))).toEqual(
        await readFile(path.join(source, filename)),
      );
    }
    const series = await (
      await page.request.get(`/api/v1/television/series?library_id=${library}`)
    ).json();
    const episodes = await (
      await page.request.get(`/api/v1/television/series/${series.items[0].id}/episodes`)
    ).json();
    expect(episodes.items.map((episode: { title: string }) => episode.title)).toEqual([
      "Last orbit",
      "Reviewed sunrise",
    ]);
    expect(episodes.items[0].versions[0].id).toBe(episodes.items[1].versions[0].id);
    await page.getByRole("button", { name: "Library", exact: true }).click();
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await chooseLibrary(page, library);
    await expect(page.locator("article")).toHaveCount(1);
    await page.getByRole("button", { name: "Episodes", exact: true }).click();
    await page.getByRole("button", { name: "Play next", exact: true }).click();
    await expect
      .poll(() => page.locator("video").evaluate((node) => (node as HTMLVideoElement).currentTime))
      .toBeGreaterThan(0.1);
    await page.getByRole("button", { name: "Close player", exact: true }).click();
  } finally {
    try {
      if (integration && connected)
        await db.query("UPDATE integrations SET enabled=false WHERE id=$1", [integration]);
    } finally {
      await Promise.all([db.end(), service.close()]);
    }
  }
});
