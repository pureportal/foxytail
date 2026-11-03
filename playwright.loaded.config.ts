import base from "./playwright.config";

export default {
  ...base,
  outputDir: process.env.E2E_OUTPUT!,
  timeout: 240000,
  expect: { timeout: 45000 },
  reporter: [["list"], ["json"]],
};
