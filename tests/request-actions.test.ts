import type { MediaRequest } from "@foxytail/contracts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { requestActions } from "../packages/features/src/request-actions.ts";

const request = (change: Partial<MediaRequest> = {}) =>
  ({
    id: "request",
    kind: "movie",
    status: "needs_attention",
    reason: "import_identity_review",
    submission_pending: false,
    download: { download_id: "download" },
    activity: null,
    ...change,
  }) as unknown as MediaRequest;

test("downloads waiting for review can be checked again or replaced by another release", () => {
  assert.deepEqual(requestActions(request()), {
    reviewFiles: true,
    checkAgain: true,
    retryImport: false,
    searchAgain: true,
    discardsDownload: true,
  });
  const mismatch = requestActions(request({ reason: "import_identity_mismatch" }));
  assert.equal(mismatch.reviewFiles, false);
  assert.equal(mismatch.checkAgain, true);
  assert.equal(mismatch.searchAgain, true);
});

test("failed imports retry the import and failed downloads search again", () => {
  const failed = requestActions(request({ reason: "import_failed" }));
  assert.equal(failed.retryImport, true);
  assert.equal(failed.searchAgain, false);
  assert.equal(failed.discardsDownload, false);
  const download = requestActions(request({ reason: "download_failed", download: null }));
  assert.equal(download.checkAgain, false);
  assert.equal(download.searchAgain, true);
  assert.equal(download.discardsDownload, false);
});

test("searched requests can search again unless a search is running", () => {
  const searched = (searching: boolean) =>
    requestActions(
      request({
        status: "monitoring",
        reason: null,
        download: null,
        activity: { searching, last_search_at: "2026-12-01T12:00:00Z" },
      } as unknown as Partial<MediaRequest>),
    );
  assert.equal(searched(false).searchAgain, true);
  assert.equal(searched(false).discardsDownload, false);
  assert.equal(searched(true).searchAgain, false);
  assert.equal(
    requestActions(request({ status: "monitoring", reason: null, download: null })).searchAgain,
    false,
  );
});
