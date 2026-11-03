import assert from "node:assert/strict";
import test from "node:test";
import { deploymentClient } from "./client.mjs";

test("deployed catalog uses scoped cursors and indexed multilingual aliases with runtime roles", async () => {
  const client = await deploymentClient(process.env.COMPOSE_TEST_URL, process.env.COMPOSE_TEST_CA);
  await client.login(process.env.COMPOSE_TEST_USERNAME, process.env.COMPOSE_TEST_PASSWORD);
  const library = (await client.json("/api/v1/libraries")).find(
    (entry) => entry.name === "Compose verification movies",
  );
  assert.ok(library);
  const parameters = new URLSearchParams({ library_id: library.id, limit: "1" });
  const first = await client.json(`/api/v1/items?${parameters}`);
  assert.equal(first.items.length, 1);
  assert.equal(typeof first.next_cursor, "string");
  assert.equal(Object.hasOwn(first, "next_offset"), false);
  parameters.set("cursor", first.next_cursor);
  parameters.set("limit", "200");
  const rest = await client.json(`/api/v1/items?${parameters}`);
  assert.ok(rest.items.length > 0);
  assert.equal(rest.next_cursor, null);
  const ids = [first.items[0].id, ...rest.items.map((item) => item.id)];
  assert.equal(new Set(ids).size, ids.length);
  parameters.set("query", "Changed search");
  assert.equal((await client.request(`/api/v1/items?${parameters}`)).status, 400);
  const item = first.items[0];
  const record = await client.json(`/api/v1/items/${item.id}/metadata`);
  try {
    assert.equal(
      (
        await client.request(`/api/v1/items/${item.id}`, {
          method: "PATCH",
          data: {
            title: item.title,
            metadata: { ...record.metadata, aliases: ["Étoile Astrale", "星界旅行"] },
            locked_fields: record.locked_fields,
          },
        })
      ).status,
      204,
    );
    for (const query of ["astrale ÉTOILE", "星界"]) {
      const search = new URLSearchParams({ library_id: library.id, query });
      const page = await client.json(`/api/v1/items?${search}`);
      assert.deepEqual(
        page.items.map((entry) => entry.id),
        [item.id],
      );
      assert.equal(page.next_cursor, null);
    }
  } finally {
    assert.equal(
      (
        await client.request(`/api/v1/items/${item.id}`, {
          method: "PATCH",
          data: {
            title: record.title,
            metadata: record.metadata,
            locked_fields: record.locked_fields,
          },
        })
      ).status,
      204,
    );
  }
});
