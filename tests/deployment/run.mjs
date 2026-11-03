import { spawn } from "node:child_process";

async function run(files) {
  const child = spawn(process.execPath, ["--test", "--test-concurrency=1", ...files], {
    env: process.env,
    stdio: "inherit",
    windowsHide: true,
  });
  const code = await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code) => resolve(code ?? 1));
  });
  if (code !== 0) process.exit(code);
}

await run([
  "tests/deployment/television.test.mjs",
  "tests/deployment/subtitles.test.mjs",
  "tests/deployment/compose.test.mjs",
  "tests/deployment/collections.test.mjs",
  "tests/deployment/scan-schedules.test.mjs",
  "tests/deployment/movies.test.mjs",
]);
console.log("Waiting for the account login window before the catalog workflow.");
await new Promise((resolve) => setTimeout(resolve, 61000));
await run(["tests/deployment/catalog.test.mjs", "tests/deployment/lyrics.test.mjs"]);
console.log("All eight HTTPS deployment workflows passed.");
