import assert from "node:assert/strict";
import test from "node:test";
import { deviceClient } from "../packages/features/src/device-details.ts";

test("device labels distinguish common browsers and operating systems", () => {
  for (const [agent, browser, os] of [
    ["Mozilla/5.0 (Windows NT 10.0) Chrome/142.0.0.0 Safari/537.36 Edg/142.0", "Edge", "Windows"],
    [
      "Mozilla/5.0 (Linux; Android 15) Chrome/142.0 SamsungBrowser/28.0",
      "Samsung Internet",
      "Android",
    ],
    [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1",
      "Safari",
      "iOS",
    ],
    ["Mozilla/5.0 (Macintosh) Firefox/140.0", "Firefox", "macOS"],
    ["Mozilla/5.0 (X11; CrOS x86_64) Chrome/140.0", "Chrome", "ChromeOS"],
  ]) {
    assert.equal(deviceClient(agent!).browser, browser);
    assert.equal(deviceClient(agent!).os, os);
    assert(deviceClient(agent!).version);
  }
  assert.deepEqual(deviceClient(null), { browser: undefined, version: undefined, os: undefined });
  assert.equal(deviceClient("Custom client/1.0").browser, undefined);
});
