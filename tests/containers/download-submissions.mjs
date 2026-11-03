import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

export async function verifyDownloadSubmissions({ api, request, db, schema, until }) {
  const scope = `foxytail:${schema}:Background`;
  const nzb = await readFile(
    new URL("../../crates/server/tests/fixtures/valid.nzb", import.meta.url),
    "utf8",
  );
  let integration;
  let expired;
  await db.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [scope]);
  try {
    integration = await api("/api/v1/integrations", "POST", {
      name: "Container queued submissions",
      kind: "sabnzbd",
      base_url: "https://127.0.0.1:9",
      secret: randomUUID(),
    });
    const submit = async () => {
      const mediaRequest = await api("/api/v1/requests", "POST", {
        kind: "music",
        title: `Container submission ${randomUUID()}`,
      });
      const response = await request(`/api/v1/integrations/${integration.id}/action`, "POST", {
        action: "submit",
        request_id: mediaRequest.id,
        nzb,
      });
      assert.equal(response.status, 202);
      const started = JSON.parse(response.body);
      assert.match(started.acquisition_id, /^[a-f0-9-]{36}$/);
      assert.equal(started.nzo_id, undefined);
      const saved = await db.query(
        `SELECT s.encrypted_nzb,j.payload FROM "${schema}".download_submissions s JOIN "${schema}".jobs j ON j.idempotency_key='download_submit:'||s.acquisition_id::text WHERE s.acquisition_id=$1`,
        [started.acquisition_id],
      );
      assert.equal(saved.rowCount, 1);
      assert(!saved.rows[0].encrypted_nzb.includes("<nzb"));
      assert.deepEqual(saved.rows[0].payload, { acquisition_id: started.acquisition_id });
      const detail = await api(`/api/v1/requests/${mediaRequest.id}`);
      assert.equal(detail.request.status, "selected");
      return { acquisition: started.acquisition_id, request: mediaRequest.id };
    };
    const cancelled = await submit();
    const queue = await api(`/api/v1/integrations/${integration.id}/queue`);
    assert(queue.submissions.some((row) => row.acquisition_id === cancelled.acquisition));
    assert.equal(
      (await request(`/api/v1/acquisitions/${cancelled.acquisition}/submission`, "DELETE")).status,
      204,
    );
    assert.equal(
      (await api(`/api/v1/acquisitions/${cancelled.acquisition}/submission`)).status,
      "cancelled",
    );
    assert.equal((await api(`/api/v1/requests/${cancelled.request}`)).request.status, "monitoring");
    expired = await submit();
    await db.query(
      `UPDATE "${schema}".download_submissions SET expires_at=now()-interval '1 second' WHERE acquisition_id=$1`,
      [expired.acquisition],
    );
  } finally {
    try {
      if (integration)
        await db.query(`UPDATE "${schema}".integrations SET enabled=false WHERE id=$1`, [
          integration.id,
        ]);
    } finally {
      await db.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [scope]);
    }
  }
  await until(async () => {
    const status = await api(`/api/v1/acquisitions/${expired.acquisition}/submission`);
    return status.status === "needs_attention" && status.error_code === "submission_expired";
  });
  const remaining = await db.query(
    `SELECT count(*)::int total FROM "${schema}".download_submissions`,
  );
  assert.equal(remaining.rows[0].total, 0);
  return {
    encryptedDownloadQueue: true,
    offlineDownloadQueue: true,
    queuedDownloadCancellation: true,
    queuedDownloadExpiry: true,
  };
}
