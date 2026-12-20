import assert from "node:assert/strict";
import { test } from "node:test";
import { Api } from "../packages/sdk/src/index.ts";
import { ReleaseSubmission } from "../packages/features/src/release-submission.ts";

const reply = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});
const ready = {
  status: "completed",
  result: { type: "download_queued", requestId: "request", acquisitionId: "acquisition" },
};

test("returning to a release review follows accepted work without repeating submission", async () => {
  const paths: string[] = [];
  const api = new Api("", null, async (url, options) => {
    paths.push(url);
    assert.equal(options.method, "GET");
    return reply(ready);
  });
  const submission = new ReleaseSubmission(api, "request");
  assert.equal(await submission.follow("existing-operation"), "acquisition");
  assert.deepEqual(paths, ["/api/v1/jobs/existing-operation"]);
});

test("reviewed release submission follows its queued operation and validates the request", async () => {
  for (const request of ["request", "other"]) {
    let polls = 0;
    const api = new Api("", null, async (url, options) => {
      if (url.endsWith("/download-release")) {
        assert.equal(url, `/api/v1/requests/${request}/download-release`);
        assert.equal(options.method, "POST");
        assert.deepEqual(JSON.parse(options.body as string), { releaseId: "release" });
        return reply({ id: "operation" }, 202);
      }
      assert.equal(url, "/api/v1/jobs/operation");
      return reply(++polls === 1 ? { status: "working" } : ready);
    });
    const submission = new ReleaseSubmission(api, request, async () => {});
    if (request === "request") assert.equal(await submission.submit("release"), "acquisition");
    else
      await assert.rejects(submission.submit("release"), {
        code: "invalid_provider_response",
      });
    assert.equal(submission.getSnapshot().running, false);
  }
});

test("closing or cancelling pending release retrieval cannot publish a delayed acquisition", async () => {
  for (const action of ["cancel", "close"]) {
    let finish!: (value: ReturnType<typeof reply>) => void;
    let deletions = 0;
    const api = new Api("", null, async (url, options) => {
      if (url.endsWith("/download-release")) return reply({ id: "operation" }, 202);
      if (options.method === "DELETE") {
        deletions++;
        return reply(null, 204);
      }
      return new Promise<ReturnType<typeof reply>>((resolve) => {
        finish = resolve;
      });
    });
    const submission = new ReleaseSubmission(api, "request");
    const pending = submission.submit("release");
    while (!finish) await new Promise((resolve) => setTimeout(resolve, 0));
    if (action === "cancel") assert.equal(await submission.cancel(), null);
    else submission.clear();
    finish(reply(ready));
    assert.equal(await pending, null);
    assert.equal(deletions, action === "cancel" ? 1 : 0);
  }
});

test("a cancellation racing a committed submission reports the queued acquisition once", async () => {
  let finish!: (value: ReturnType<typeof reply>) => void;
  let polls = 0;
  let submissions = 0;
  const api = new Api("", null, async (url, options) => {
    if (url.endsWith("/download-release")) {
      submissions++;
      return reply({ id: "operation" }, 202);
    }
    if (options.method === "DELETE") return reply({ code: "operation_finished" }, 409);
    if (++polls === 1)
      return new Promise<ReturnType<typeof reply>>((resolve) => {
        finish = resolve;
      });
    return reply(ready);
  });
  const submission = new ReleaseSubmission(api, "request");
  const pending = submission.submit("release");
  while (!finish) await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(await submission.submit("another-release"), null);
  assert.equal(await submission.cancel(), "acquisition");
  finish(reply(ready));
  assert.equal(await pending, null);
  assert.equal(submissions, 1);
});

test("rejected retrieval releases the review for a fresh submission", async () => {
  let failed = true;
  const api = new Api("", null, async (url) =>
    reply(
      url.endsWith("/download-release")
        ? { id: "operation" }
        : failed
          ? { status: "failed", error: { code: "unavailable", reason: "release_search_stale" } }
          : ready,
    ),
  );
  const submission = new ReleaseSubmission(api, "request");
  await assert.rejects(submission.submit("release"), { code: "release_search_stale" });
  assert.equal(submission.getSnapshot().running, false);
  failed = false;
  assert.equal(await submission.submit("replacement"), "acquisition");
});
