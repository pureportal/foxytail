import { request, expect } from "@playwright/test";
import { config } from "dotenv";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import demoCatalog from "./demo/catalog.json" with { type: "json" };

async function allItems(client, route) {
  const items = [];
  let cursor = "";
  do {
    const separator = route.includes("?") ? "&" : "?";
    const response = await client.get(
      `${route}${separator}limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    if (!response.ok()) throw new Error(`Could not read ${route} (${response.status()}).`);
    const page = await response.json();
    items.push(...page.items);
    cursor = page.nextCursor ?? "";
  } while (cursor);
  return items;
}

export async function seedDemo(client, origin, root = path.resolve("data", "tmdb-catalog")) {
  const me = await client.get("/api/v1/me");
  if (!me.ok()) throw new Error("Sign in with a local administrator before adding sample titles.");
  const identity = await me.json();
  if (!identity.admin) throw new Error("An administrator is required to add sample titles.");
  const integrations = await allItems(client, "/api/v1/integrations");
  const configured = integrations.filter((entry) => entry.kind === "tmdb" && entry.enabled);
  const integration = process.env.DEMO_TMDB_INTEGRATION
    ? configured.find((entry) => entry.id === process.env.DEMO_TMDB_INTEGRATION)
    : configured.length === 1
      ? configured[0]
      : null;
  if (!integration)
    throw new Error(
      configured.length > 1
        ? "Select a configured TMDB integration with DEMO_TMDB_INTEGRATION."
        : "Enable TMDB in Settings → Server before adding sample titles.",
    );
  const headers = { "X-CSRF-Token": identity.csrf, Origin: origin };
  const discovery = await (await client.get("/.well-known/media-platform")).json();
  const manifestPath = path.join(root, "manifest.json");
  let manifest = { serverId: discovery.server_id, libraries: [] };
  try {
    manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    if (manifest.serverId !== discovery.server_id || !Array.isArray(manifest.libraries))
      throw new Error(
        "This sample directory belongs to another server. Choose a separate directory.",
      );
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const libraries = await allItems(client, "/api/v1/libraries");
  const entries = [];
  for (const kind of ["movie", "series"]) {
    const folder = path.join(root, kind);
    await mkdir(folder, { recursive: true });
    const saved = manifest.libraries.find((entry) => entry.kind === kind);
    let library = saved
      ? libraries.find((entry) => entry.id === saved.id && entry.kind === kind)
      : null;
    if (!library) {
      const response = await client.post("/api/v1/libraries", {
        headers,
        data: { name: kind === "movie" ? "TMDB movies" : "TMDB series", kind, roots: [{ folder }] },
      });
      if (!response.ok())
        throw new Error(`Could not create ${kind} library (${response.status()}).`);
      library = { id: (await response.json()).id, kind };
      manifest.libraries = [...manifest.libraries.filter((entry) => entry.kind !== kind), library];
      await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
    }
    const route = kind === "movie" ? "/api/v1/movies" : "/api/v1/series";
    const existing = await allItems(client, `${route}?libraryId=${library.id}`);
    const completed = new Set(
      existing
        .filter((item) => item.artwork?.fingerprint)
        .map((item) => item.externalIds[`tmdb:${kind === "movie" ? "movie" : "tv"}`]?.id),
    );
    for (const entry of demoCatalog.filter((entry) => entry.kind === kind)) {
      if (completed.has(entry.reference.id)) continue;
      let response;
      await expect
        .poll(
          async () => {
            response = await client.post(`/api/v1/libraries/${library.id}/import`, {
              headers,
              data: { integrationId: integration.id, kind, reference: entry.reference },
            });
            if (response.status() !== 429) return true;
            const problem = await response.json();
            return problem.reason !== "provider_rate_limited";
          },
          { timeout: 30000, intervals: [500, 1000] },
        )
        .toBe(true);
      if (!response.ok())
        throw new Error(
          `Could not import ${entry.title} (${response.status()}): ${await response.text()}`,
        );
      const imported = await response.json();
      await expect
        .poll(
          async () => {
            const response = await client.get(`/api/v1/jobs/${imported.artworkOperationId}`);
            if (!response.ok())
              throw new Error(
                `Could not check artwork for ${entry.title} (${response.status()}). Rerun to resume.`,
              );
            const job = await response.json();
            if (job.status === "failed" || job.status === "cancelled")
              throw new Error(
                `Artwork for ${entry.title} failed: ${job.error?.reason ?? job.status}`,
              );
            return job.status;
          },
          { timeout: 120000, intervals: [500, 1000, 2000] },
        )
        .toBe("completed");
      entries.push({ title: entry.title, kind, ...imported });
    }
  }
  return {
    titles: demoCatalog.length,
    imported: entries.length,
    reused: demoCatalog.length - entries.length,
    libraries: manifest.libraries,
    entries,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  config({ quiet: true });
  const origin = process.env.DEMO_SERVER ?? "http://127.0.0.1:43991";
  if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname))
    throw new Error("Sample seeding requires a local development server.");
  const client = await request.newContext({
    baseURL: origin,
    storageState: process.env.DEMO_STORAGE_STATE,
  });
  try {
    if (process.env.DEMO_EMAIL && process.env.DEMO_PASSWORD) {
      const response = await client.post("/auth/password/sign-in", {
        headers: { Origin: origin },
        data: { login: process.env.DEMO_EMAIL, password: process.env.DEMO_PASSWORD },
      });
      if (!response.ok()) throw new Error(`Sign-in failed (${response.status()}).`);
    }
    console.log(
      JSON.stringify(
        await seedDemo(
          client,
          new URL(origin).origin,
          path.resolve(process.env.DEMO_ROOT ?? "data/tmdb-catalog"),
        ),
        null,
        2,
      ),
    );
  } finally {
    await client.dispose();
  }
}
