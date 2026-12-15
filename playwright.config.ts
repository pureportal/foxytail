import { defineConfig } from "@playwright/test";
import { config } from "dotenv";
import { randomBytes } from "node:crypto";
import path from "node:path";
config({ quiet: true });
process.env.MEDIA_DB_SCHEMA ??= `e2e_${randomBytes(8).toString("hex")}`;
process.env.MEDIA_LIBRARY_ROOTS = path.resolve("data", process.env.MEDIA_DB_SCHEMA);
process.env.MEDIA_ARTWORK_ROOT = "artwork";
process.env.E2E_ADMIN_EMAIL ??= "e2e-admin@example.test";
process.env.E2E_ADMIN_PASSWORD ??= randomBytes(24).toString("hex");
process.env.E2E_PORT ??= "43994";
export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results/playwright",
  fullyParallel: false,
  workers: 1,
  timeout: 120000,
  expect: { timeout: 15000 },
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://127.0.0.1:${process.env.E2E_PORT}`,
    channel: process.env.PLAYWRIGHT_CHANNEL,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node tests/start.mjs",
    url: `http://127.0.0.1:${process.env.E2E_PORT}/health/ready`,
    timeout: 180000,
    reuseExistingServer: false,
  },
  projects: [
    { name: "first-run", testMatch: /first-run\.setup\.ts/ },
    { name: "app", dependencies: ["first-run"] },
  ],
  globalTeardown: "./tests/teardown.mjs",
});
