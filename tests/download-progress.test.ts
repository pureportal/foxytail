import assert from "node:assert/strict";
import test from "node:test";
import type { Download } from "@foxytail/contracts";
import {
  downloadDetails,
  downloadSpeed,
  formatRemaining,
  formatSpeed,
} from "../packages/features/src/acquisition-status.ts";

const download = (values: Partial<Download>): Download => ({
  acquisition_id: "acquisition",
  download_id: "download",
  request_id: "request",
  title: "Title",
  status: "Downloading",
  stale: false,
  ...values,
});

test("active downloads show transferred size, speed and time left", () => {
  assert.deepEqual(
    downloadDetails(
      download({ size: 7_400_000_000, downloaded: 3_150_000_000, speed: 31_200_000 }),
    ),
    ["3.1 GB of 7.4 GB", "31.2 MB/s", "2 min left"],
  );
  assert.deepEqual(downloadDetails(download({ status: "Completed", size: 18_000_000_000 })), [
    "18 GB",
  ]);
  assert.deepEqual(downloadDetails(download({ stale: true, size: 1_000_000_000 })), []);
});

test("speeds and remaining times are rounded for display", () => {
  assert.equal(formatSpeed(null), null);
  assert.equal(formatSpeed(500), null);
  assert.equal(formatSpeed(850_000), "850 KB/s");
  assert.equal(formatSpeed(112_400_000), "112 MB/s");
  assert.equal(formatRemaining(30), "under a minute");
  assert.equal(formatRemaining(4_800), "1 h 20 min");
  assert.equal(formatRemaining(Number.POSITIVE_INFINITY), null);
  assert.equal(
    downloadSpeed([download({ speed: 10_000_000 }), download({ speed: 2_500_000 })]),
    "12.5 MB/s",
  );
});
