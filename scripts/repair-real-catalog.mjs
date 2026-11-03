import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { withLiveSession } from "../tests/live/session.mjs";

await mkdir("test-results/catalog-repair", { recursive: true });
await withLiveSession(async ({ db, api }) => {
  const sources = (
    await db.query(
      "SELECT s.item_id,s.source,s.payload,i.library_id,i.title,i.metadata FROM metadata_sources s JOIN items i ON i.id=s.item_id WHERE i.kind IN ('series','anime','movie') AND s.source IN ('file','tags')",
    )
  ).rows;
  await writeFile(
    `test-results/catalog-repair/sources-${Date.now()}.json`,
    JSON.stringify(sources, null, 2),
  );
  const libraries = new Set();
  let repaired = 0;
  for (const source of sources) {
    const original = JSON.stringify(source.payload);
    const fields = source.payload.fields;
    if (source.source === "file" && typeof fields.series_title === "string") {
      const numbers = fields.episode_numbers ?? source.metadata.episode_numbers;
      const season = fields.season ?? source.metadata.season;
      if (Number.isInteger(season) && numbers?.length) {
        fields.title = `${fields.series_title} — S${String(season).padStart(2, "0")}${numbers.map((number) => `E${String(number).padStart(2, "0")}`).join("")}`;
      }
    }
    if (
      source.source === "tags" &&
      /(?:^|[^a-z0-9])(?:720p|1080p|2160p|bluray|webrip|webdl|x264|x265|h264|h265)(?:$|[^a-z0-9])/i.test(
        fields.title ?? "",
      )
    ) {
      delete fields.title;
    }
    const payload = JSON.stringify(source.payload);
    if (payload === original) continue;
    await db.query(
      "UPDATE metadata_sources SET payload=$3,fingerprint=$4,updated_at=now() WHERE item_id=$1 AND source=$2",
      [
        source.item_id,
        source.source,
        source.payload,
        createHash("sha256").update(payload).digest("hex"),
      ],
    );
    libraries.add(source.library_id);
    repaired++;
  }
  const stale = (
    await db.query(
      "SELECT id,title FROM items i WHERE kind IN ('series','anime','movie') AND NOT ('title'=ANY(locked_fields)) AND NOT EXISTS(SELECT 1 FROM metadata_sources s WHERE s.item_id=i.id AND source='user' AND payload->'fields' ? 'title')",
    )
  ).rows;
  let merged = 0;
  for (const item of stale) {
    if (
      !/(?:^|[^a-z0-9])(?:720p|1080p|2160p|bluray|webrip|webdl|x264|x265|h264|h265)(?:$|[^a-z0-9])/i.test(
        item.title,
      )
    )
      continue;
    await api(`/api/v1/items/${item.id}/metadata/fields/title/override`, undefined, "DELETE");
    merged++;
  }
  console.log(
    `Repaired ${repaired} metadata sources across ${libraries.size} libraries; merged ${merged} episode titles`,
  );
  const targets = (
    await db.query(
      "SELECT 'series' kind,id,title FROM tv_series UNION ALL SELECT 'movie',id,title FROM movie_works ORDER BY kind,title",
    )
  ).rows;
  const results = [];
  for (const target of targets) {
    const route = `/api/v1/artwork/${target.kind}/${target.id}/selection`;
    const selection = await api(route);
    if (selection.artwork || selection.mode === "none") continue;
    const provider = selection.providers.find((provider) => provider.references.length > 0);
    if (!provider) {
      results.push({ title: target.title, error: "No configured provider for identified title" });
      continue;
    }
    const { operation_id } = await api(
      route,
      {
        mode: "provider",
        integration_id: provider.integration_id,
        reference: provider.references[0],
      },
      "PUT",
    );
    let operation;
    await expect
      .poll(
        async () => {
          operation = await api(`/api/v1/provider-operations/${operation_id}`);
          return !["queued", "running"].includes(operation.state);
        },
        { timeout: 60000, intervals: [300, 700, 1500] },
      )
      .toBe(true);
    const current = await api(route);
    const result = {
      title: target.title,
      kind: target.kind,
      state: operation.state,
      artwork: Boolean(current.artwork),
      error: operation.error_code,
    };
    results.push(result);
    console.log(JSON.stringify(result));
  }
  if (results.length)
    await writeFile("test-results/catalog-repair/results.json", JSON.stringify(results, null, 2));
});
