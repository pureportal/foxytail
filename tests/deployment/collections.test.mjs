import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { deploymentClient } from "./client.mjs";

test("deployed collections and watchlist retain order and reject stale edits", async () => {
  for (const name of [
    "COMPOSE_TEST_URL",
    "COMPOSE_TEST_CA",
    "COMPOSE_TEST_USERNAME",
    "COMPOSE_TEST_PASSWORD",
  ])
    assert.ok(process.env[name], `${name} is required`);
  const { request, json, login } = await deploymentClient(
    process.env.COMPOSE_TEST_URL,
    process.env.COMPOSE_TEST_CA,
  );
  await login(process.env.COMPOSE_TEST_USERNAME, process.env.COMPOSE_TEST_PASSWORD);
  const libraries = await json("/api/v1/libraries");
  const library = libraries.find((entry) => entry.name === "Compose verification series");
  assert.ok(library);
  const choices = await json(`/api/v1/collections/choices?libraryId=${library.id}&kind=series`);
  const items = (await json(`/api/v1/items?libraryId=${library.id}`)).items.map((item) => ({
    target: { type: "item", id: item.id },
  }));
  const series = choices.items[0];
  assert.ok(items.length >= 2);
  assert.ok(series);
  const originalWatchlist = await json(`/api/v1/watchlist-items?libraryId=${library.id}`);
  const alreadySaved = originalWatchlist.items.some(
    (entry) => entry.choice.target.id === series.target.id,
  );
  let collection = await json("/api/v1/collections", {
    method: "POST",
    data: { library_id: library.id, name: `Deployment ${randomUUID()}` },
  });
  const route = `/api/v1/collections/${collection.id}`;
  try {
    const edit = async (action) => {
      collection = await json(`${route}/entries`, {
        method: "POST",
        data: { revision: collection.revision, action },
      });
    };
    await edit({ type: "add", target: items[0].target });
    const stale = collection.revision;
    await edit({ type: "add", target: items[1].target });
    assert.equal(
      (
        await request(`${route}/entries`, {
          method: "POST",
          data: { revision: stale, action: { type: "add", target: series.target } },
        })
      ).status,
      409,
    );
    let page = await json(`${route}/entries?revision=${collection.revision}`);
    await edit({ type: "move", entry_id: page.items[1].id, before_id: page.items[0].id });
    collection = await json(route, {
      method: "PUT",
      data: { revision: collection.revision, name: `${collection.name} renamed` },
    });
    await login(process.env.COMPOSE_TEST_USERNAME, process.env.COMPOSE_TEST_PASSWORD);
    page = await json(`${route}/entries?revision=${collection.revision}&limit=1`);
    assert.equal(page.items[0].choice.target.id, items[1].target.id);
    assert.ok(page.next_cursor);
    const remaining = await json(
      `${route}/entries?revision=${collection.revision}&limit=1&cursor=${page.next_cursor}`,
    );
    assert.equal(remaining.items[0].choice.target.id, items[0].target.id);
    assert.equal(remaining.next_cursor, null);
    for (let attempt = 0; attempt < 2; attempt++)
      assert.equal(
        (
          await request("/api/v1/watchlist-items", {
            method: "PUT",
            data: { target: series.target, saved: true },
          })
        ).status,
        204,
      );
    const watchlist = await json(`/api/v1/watchlist-items?libraryId=${library.id}`);
    assert.equal(
      watchlist.items.filter((entry) => entry.choice.target.id === series.target.id).length,
      1,
    );
    await edit({ type: "remove", entry_id: page.items[0].id });
    assert.equal((await json(`${route}/entries?revision=${collection.revision}`)).items.length, 1);
  } finally {
    if (!alreadySaved)
      assert.equal(
        (
          await request("/api/v1/watchlist-items", {
            method: "PUT",
            data: { target: series.target, saved: false },
          })
        ).status,
        204,
      );
    const current = await json(`${route}/entries`);
    assert.equal(
      (await request(route, { method: "DELETE", data: { revision: current.collection.revision } }))
        .status,
      204,
    );
  }
  assert.equal((await request(`${route}/entries`)).status, 404);
});
