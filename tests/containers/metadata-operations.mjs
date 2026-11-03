import { providerCacheSignature } from "../fixtures/provider-cache.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function verifyMetadataOperations({ api, request, db, schema, until }, item) {
  const integration = await api("/api/v1/integrations", "POST", {
    name: "Container metadata",
    kind: "tmdb",
    base_url: "https://api.themoviedb.org",
    secret: randomUUID(),
    options: { cache_ttl_seconds: 3600 },
  });
  const signature = await providerCacheSignature(db, schema, integration.id);
  const reference = { entity: "movie", id: "42", locale: "en" };
  const patch = {
    provider: "tmdb",
    reference,
    fields: { title: "Container metadata", overview: "Worker metadata" },
    external_ids: { "tmdb:movie": { entity: "movie", id: "42" } },
    fetched_at: new Date().toISOString(),
    attribution: "This product uses the TMDB API but is not endorsed or certified by TMDB.",
  };
  await db.query(
    `INSERT INTO "${schema}".provider_cache(integration_id,entity,external_id,locale,patch,expires_at,configuration_signature) VALUES($1,'movie','42','en',$2,now()+interval '1 hour',$3)`,
    [integration.id, patch, signature],
  );
  const start = async (route, body) => {
    const response = await request(route, "POST", body);
    assert.equal(response.status, 202, "Metadata work must be accepted as a background operation");
    const started = JSON.parse(response.body);
    assert.match(started.id, /^[a-f0-9-]{36}$/);
    return started.id;
  };
  const ready = async (id) => {
    let operation;
    await until(async () => {
      operation = await api(`/api/v1/provider-operations/${id}`);
      assert(
        !["failed", "cancelled"].includes(operation.state),
        `Metadata operation failed: ${operation.error_code ?? operation.state}`,
      );
      return operation.state === "ready";
    });
    assert.equal(operation.id, id);
    return operation.result;
  };
  const fetched = await start(`/api/v1/integrations/${integration.id}/metadata`, reference);
  const preview = await ready(fetched);
  assert.equal(preview.type, "metadata");
  assert.deepEqual(preview.patch.reference, reference);
  assert.equal(preview.patch.fields.overview, "Worker metadata");
  assert.equal((await request(`/api/v1/integrations/${integration.id}/metadata`)).status, 405);
  const scope = `foxytail:${schema}:Background`;
  await db.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [scope]);
  try {
    const cancelled = await start(`/api/v1/items/${item}/metadata/refresh`, {
      integration_id: integration.id,
      reference,
    });
    assert.equal((await api(`/api/v1/provider-operations/${cancelled}`)).state, "queued");
    assert.equal((await request(`/api/v1/provider-operations/${cancelled}`, "DELETE")).status, 204);
    assert.equal((await api(`/api/v1/provider-operations/${cancelled}`)).state, "cancelled");
  } finally {
    await db.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [scope]);
  }
  const refreshed = await start(`/api/v1/items/${item}/metadata/refresh`, {
    integration_id: integration.id,
    reference,
  });
  assert.deepEqual(await ready(refreshed), { type: "metadata_refreshed", item_id: item });
  const record = await api(`/api/v1/items/${item}/metadata`);
  assert.equal(record.metadata.overview, "Worker metadata");
  assert.equal(record.provenance.overview.provider, "tmdb");
  assert.equal(record.provenance.overview.locale, "en");
  const checks = {
    backgroundMetadataPreview: true,
    backgroundMetadataRefresh: true,
    metadataCancellation: true,
  };
  if (process.env.FOXYTAIL_TEST_LIVE_ANILIST === "true") {
    const live = await api("/api/v1/integrations", "POST", {
      name: "Live AniList qualification",
      kind: "anilist",
      base_url: "https://graphql.anilist.co",
      secret: "",
      options: { cache_ttl_seconds: 0 },
    });
    const id = await start(`/api/v1/integrations/${live.id}/metadata`, {
      entity: "media",
      id: "1",
      locale: "en",
    });
    const result = await ready(id);
    assert.equal(result.type, "metadata");
    assert.equal(result.patch.provider, "anilist");
    assert.deepEqual(result.patch.reference, { entity: "media", id: "1", locale: "en" });
    assert.equal(typeof result.patch.fields.title, "string");
    assert(result.patch.fields.title.length > 0);
    checks.liveAnilistMetadata = {
      reference: result.patch.reference,
      title: result.patch.fields.title,
      fetchedAt: result.patch.fetched_at,
    };
    const check = await start(`/api/v1/integrations/${live.id}/test`);
    assert.deepEqual(await ready(check), {
      type: "diagnostic",
      diagnostic: { provider: "anilist" },
    });
    checks.liveAnilistDiagnostic = true;
    let held = false;
    let stale;
    try {
      await db.query("BEGIN");
      await db.query(`LOCK TABLE "${schema}".provider_cache IN SHARE MODE`);
      held = true;
      stale = await start(`/api/v1/integrations/${live.id}/metadata`, {
        entity: "media",
        id: "1",
        locale: "en",
      });
      await until(async () => {
        const result = await db.query(
          "SELECT EXISTS(SELECT 1 FROM pg_locks k JOIN pg_class c ON c.oid=k.relation JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relname='provider_cache' AND k.mode='RowExclusiveLock' AND NOT k.granted) AS blocked",
          [schema],
        );
        return result.rows[0].blocked;
      });
      await db.query(
        `UPDATE "${schema}".integrations SET options=options||'{"revision":1}'::jsonb WHERE id=$1`,
        [live.id],
      );
      await db.query("COMMIT");
      held = false;
    } finally {
      if (held) await db.query("ROLLBACK");
    }
    let rejected;
    await until(async () => {
      rejected = await api(`/api/v1/provider-operations/${stale}`);
      return rejected.state === "failed";
    });
    assert.equal(rejected.error_code, "provider_configuration_changed");
    assert.equal(rejected.result, null);
    const cached = await db.query(
      `SELECT count(*)::integer AS count FROM "${schema}".provider_cache WHERE integration_id=$1`,
      [live.id],
    );
    assert.equal(cached.rows[0].count, 0);
    const current = await start(`/api/v1/integrations/${live.id}/metadata`, {
      entity: "media",
      id: "1",
      locale: "en",
    });
    assert.equal((await ready(current)).type, "metadata");
    checks.liveProviderResponseConfigurationRaceRejected = true;
  }
  return checks;
}
