import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { withCacheContainers } from "./cache-fixture.mjs";

await withCacheContainers(async ({ image, schema, output, db, api, request }) => {
  assert.match(schema, /^[a-z][a-z0-9_]{1,62}$/);
  const cases = [
    { kind: "series", scope: { type: "episode", season: 2, episode: 3 } },
    { kind: "series", scope: { type: "episode", season: 0, episode: 1 } },
    { kind: "anime", scope: { type: "absolute_episode", episode: 17 } },
    { kind: "anime", scope: { type: "episode", season: 1, episode: 4 } },
  ];
  for (const [index, value] of cases.entries()) {
    const created = await api("/api/v1/requests", "POST", {
      ...value,
      title: `Container scoped request ${index}`,
    });
    const detail = await api(`/api/v1/requests/${created.id}`);
    assert.deepEqual(detail.request.scope, value.scope);
    const rows = await db.query(
      `SELECT e.season,e.episode,e.provider_id,r.source_metadata IS NULL AS manual FROM "${schema}".request_episodes e JOIN "${schema}".requests r ON r.id=e.request_id WHERE e.request_id=$1`,
      [created.id],
    );
    assert.deepEqual(rows.rows, [
      {
        season: value.scope.season ?? 0,
        episode: value.scope.episode,
        provider_id: null,
        manual: true,
      },
    ]);
  }
  for (const scope of [
    { type: "episode", season: 1001, episode: 3 },
    { type: "episode", season: 1, episode: 0 },
    { type: "absolute_episode", episode: 10001 },
  ]) {
    const response = await request("/api/v1/requests", "POST", {
      kind: "anime",
      title: "Invalid container scope",
      scope,
    });
    assert.equal(response.status, 400);
  }
  const movie = await api("/api/v1/requests", "POST", {
    kind: "movie",
    title: "Container whole movie",
  });
  const rows = await db.query(
    `SELECT count(*)::integer total FROM "${schema}".request_episodes WHERE request_id=$1`,
    [movie.id],
  );
  assert.equal(rows.rows[0].total, 0);
  await writeFile(
    path.join(output, "container-manual-request-scopes-verification.json"),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        image,
        schema,
        trustedHttps: true,
        explicitRequestCases: cases.length,
        invalidScopesRejected: true,
        manualExpectedEpisodesPersisted: true,
        movieScopeUnaffected: true,
        importQualifiedByThisCheck: false,
      },
      null,
      2,
    ) + "\n",
  );
  console.log("Production manual episode scopes persist with explicit numbering.");
});
