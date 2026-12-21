import { defineConfig } from "@playwright/test";
import type { ParityOptions } from "@pureportal/parity/playwright";
import base from "./playwright.config";

export default defineConfig<ParityOptions>({
  ...base,
  testDir: "tests",
  reporter: [["list"]],
  use: {
    ...base.use,
    parityDocument: "openapi/foxytail.openapi.json",
    parityOutput: "test-results/parity",
    parityAllow: ["/auth/", "/oauth/", "/api/v1/ai", "/api/v1/events", "/api/v1/server/"],
  },
  projects: [
    { name: "first-run", testMatch: /e2e\/first-run\.setup\.ts/ },
    { name: "parity", testMatch: /parity\/.+\.spec\.ts/, dependencies: ["first-run"] },
  ],
});
